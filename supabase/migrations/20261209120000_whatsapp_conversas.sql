-- WhatsApp Web dentro do CRM (conector Baileys na VPS ↔ banco ↔ aba Conversas).
-- Site e conector nunca conversam direto: tudo passa por estas tabelas.
-- O conector fala com a edge function whatsapp-sync (segredo WHATSAPP_SYNC_SECRET),
-- que usa a service role. O site lê com RLS e envia por RPC (só entra na fila).

-- Mesma regra do conector (whatsapp-conector/src/telefone.ts): DDD + últimos 8 dígitos,
-- ignora o 55 e o 9º dígito. Serve para achar o lead de um número, não importa como foi digitado.
create or replace function public.whatsapp_chave_telefone(_t text)
returns text
language sql immutable
set search_path = public
as $$
  with d as (select regexp_replace(coalesce(_t, ''), '\D', '', 'g') as v)
  select case
    when length(v) between 12 and 13 and v like '55%' then substr(v, 3, 2) || right(v, 8)
    when length(v) in (10, 11) then substr(v, 1, 2) || right(v, 8)
    else null
  end from d
$$;

-- Estado da conexão (1 linha: a loja tem um WhatsApp só).
create table if not exists public.whatsapp_web_conexao (
  id smallint primary key default 1 check (id = 1),
  conexao text not null default 'desconectado'
    check (conexao in ('desconectado', 'aguardando_pareamento', 'conectado')),
  numero_mascarado text,
  ultimo_sinal timestamptz,
  qr text,
  qr_em timestamptz,
  codigo_pareamento text,
  codigo_em timestamptz,
  pareamento_telefone text,       -- pedido do site: o conector devolve o código para este número
  comando text check (comando in ('desconectar')),
  pausado boolean not null default false,
  limite_dia integer not null default 80,
  -- 'liberados' (padrão): só grava e envia para números da lista whatsapp_liberados; 'todos': qualquer conversa individual.
  modo_gravacao text not null default 'liberados' check (modo_gravacao in ('liberados', 'todos')),
  aceite_risco_em timestamptz,
  versao_conector text
);
insert into public.whatsapp_web_conexao (id) values (1) on conflict do nothing;

-- Números liberados para o CRM (usado no modo 'liberados'): todo o resto é descartado no conector.
create table if not exists public.whatsapp_liberados (
  chave text primary key,         -- whatsapp_chave_telefone(telefone)
  telefone text not null,         -- só dígitos, com 55
  nome text,
  created_at timestamptz not null default now()
);
alter table public.whatsapp_liberados enable row level security;

create table if not exists public.whatsapp_conversas (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete set null,
  chave text not null unique,     -- whatsapp_chave_telefone(telefone)
  telefone text not null,         -- só dígitos, com 55
  nome text,
  ultima_msg_em timestamptz,
  ultima_msg_resumo text,
  ultimo_autor text check (ultimo_autor in ('cliente', 'loja')),
  nao_lidas integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_whatsapp_conversas_lead on public.whatsapp_conversas(lead_id);
create index if not exists idx_whatsapp_conversas_ultima on public.whatsapp_conversas(ultima_msg_em desc);

create table if not exists public.whatsapp_mensagens (
  id bigint generated always as identity primary key,
  conversa_id uuid not null references public.whatsapp_conversas(id) on delete cascade,
  mid text not null,
  autor text not null check (autor in ('cliente', 'loja')),
  tipo text not null default 'texto' check (tipo in ('texto', 'midia')),
  texto text not null default '',
  enviada_em timestamptz not null default now(),
  enviada_por uuid,               -- quem clicou "enviar" no CRM (null = celular ou cliente)
  unique (conversa_id, mid)
);
create index if not exists idx_whatsapp_mensagens_conversa on public.whatsapp_mensagens(conversa_id, enviada_em);

create table if not exists public.whatsapp_saida (
  id bigint generated always as identity primary key,
  conversa_id uuid not null references public.whatsapp_conversas(id) on delete cascade,
  telefone text not null,
  texto text not null check (length(texto) between 1 and 1000),
  status text not null default 'pendente' check (status in ('pendente', 'enviando', 'enviada', 'falhou')),
  erro text,
  criada_por uuid,
  criada_em timestamptz not null default now(),
  reservada_em timestamptz,       -- quando o conector pegou o item (para recuperar reserva travada)
  enviada_em timestamptz
);
create index if not exists idx_whatsapp_saida_status on public.whatsapp_saida(status, criada_em);

alter table public.whatsapp_web_conexao enable row level security;
alter table public.whatsapp_conversas enable row level security;
alter table public.whatsapp_mensagens enable row level security;
alter table public.whatsapp_saida enable row level security;

-- Conversa visível = lead visível para quem consulta (herda o isolamento do vendedor).
-- Conversa sem lead: só admin.
create policy "Conversas leitura" on public.whatsapp_conversas
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or (lead_id is not null and exists (select 1 from public.leads l where l.id = lead_id))
  );

create policy "Mensagens leitura" on public.whatsapp_mensagens
  for select to authenticated
  using (exists (select 1 from public.whatsapp_conversas c where c.id = conversa_id));

-- Admin/vendedor veem o estado (sem qr/código: a leitura de colunas sensíveis vai por RPC).
create policy "Conexao leitura" on public.whatsapp_web_conexao
  for select to authenticated
  using (public.can_write_crm(auth.uid()));

-- Fila de saída: ninguém lê nem escreve direto (só RPC e service role).
create policy "Liberados leitura admin" on public.whatsapp_liberados
  for select to authenticated using (public.has_role(auth.uid(), 'admin'));

revoke all on public.whatsapp_conversas, public.whatsapp_mensagens, public.whatsapp_web_conexao,
  public.whatsapp_saida, public.whatsapp_liberados from anon, authenticated;
grant select on public.whatsapp_liberados to authenticated;
grant select on public.whatsapp_conversas, public.whatsapp_mensagens to authenticated;
-- A conexão expõe só colunas seguras; qr/código saem por get_whatsapp_pareamento().
grant select (id, conexao, numero_mascarado, ultimo_sinal, pausado, limite_dia, aceite_risco_em, modo_gravacao)
  on public.whatsapp_web_conexao to authenticated;

-- ── RPCs ────────────────────────────────────────────────────────────────

-- Enviar: só insere na fila; o conector envia. Confere permissão, visibilidade da conversa,
-- conexão viva, limite diário e no máximo 3 pendentes (evita rajada pelo site).
create or replace function public.whatsapp_enviar(_conversa_id uuid, _texto text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  c public.whatsapp_conversas;
  x public.whatsapp_web_conexao;
  texto text := btrim(coalesce(_texto, ''));
  id_saida bigint;
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  if length(texto) < 1 or length(texto) > 1000 then raise exception 'texto deve ter de 1 a 1000 caracteres'; end if;

  select * into c from public.whatsapp_conversas where id = _conversa_id;
  if not found then raise exception 'conversa não encontrada'; end if;
  if not public.has_role(auth.uid(), 'admin') then
    if c.lead_id is null or not exists (select 1 from public.leads l where l.id = c.lead_id) then
      raise exception 'sem acesso a esta conversa';
    end if;
  end if;

  select * into x from public.whatsapp_web_conexao where id = 1;
  if x.pausado then raise exception 'WhatsApp pausado pelo administrador'; end if;
  if x.modo_gravacao = 'liberados'
     and not exists (select 1 from public.whatsapp_liberados where chave = c.chave) then
    raise exception 'este número não está liberado para o CRM';
  end if;
  if x.conexao <> 'conectado' or x.ultimo_sinal is null or x.ultimo_sinal < now() - interval '3 minutes' then
    raise exception 'WhatsApp desconectado';
  end if;
  if (select count(*) from public.whatsapp_saida
        where status in ('pendente', 'enviando')) >= 3 then
    raise exception 'aguarde: já há mensagens na fila';
  end if;
  if (select count(*) from public.whatsapp_saida
        where status in ('pendente', 'enviando', 'enviada')
          and (criada_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
     ) >= x.limite_dia then
    raise exception 'limite diário de envios atingido';
  end if;

  insert into public.whatsapp_saida (conversa_id, telefone, texto, criada_por)
  values (c.id, c.telefone, texto, auth.uid())
  returning id into id_saida;
  return id_saida;
end $$;

create or replace function public.whatsapp_marcar_lida(_conversa_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  -- só mexe em conversa que o usuário enxerga
  if exists (select 1 from public.whatsapp_conversas c where c.id = _conversa_id
              and (public.has_role(auth.uid(), 'admin')
                   or (c.lead_id is not null and exists (select 1 from public.leads l where l.id = c.lead_id)))) then
    update public.whatsapp_conversas set nao_lidas = 0 where id = _conversa_id;
  end if;
end $$;

-- Conversa para um lead existente (botão "Conversar" do card/painel): cria se não houver.
create or replace function public.whatsapp_conversa_do_lead(_lead_id uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  l public.leads;
  k text;
  tel text;
  cid uuid;
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  select * into l from public.leads where id = _lead_id;  -- security definer: confere acesso abaixo
  if not found then raise exception 'lead não encontrado'; end if;
  if not public.has_role(auth.uid(), 'admin') and not (
       l.criado_por = auth.uid() or l.atendido_por = auth.uid() or (l.criado_por is null and l.atendido_por is null)) then
    raise exception 'sem acesso a este lead';
  end if;
  k := public.whatsapp_chave_telefone(l.telefone);
  if k is null then raise exception 'telefone do lead inválido'; end if;
  tel := regexp_replace(l.telefone, '\D', '', 'g');
  if length(tel) in (10, 11) then tel := '55' || tel; end if;

  insert into public.whatsapp_conversas (lead_id, chave, telefone, nome)
  values (l.id, k, tel, l.nome)
  on conflict (chave) do update set lead_id = coalesce(public.whatsapp_conversas.lead_id, excluded.lead_id)
  returning id into cid;
  return cid;
end $$;

-- Pedidos do painel de conexão (só admin).
create or replace function public.whatsapp_aceitar_risco()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  update public.whatsapp_web_conexao set aceite_risco_em = now() where id = 1;
end $$;

create or replace function public.whatsapp_pedir_conexao(_telefone text)
returns void language plpgsql security definer set search_path = public as $$
declare tel text := regexp_replace(coalesce(_telefone, ''), '\D', '', 'g');
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if (select aceite_risco_em from public.whatsapp_web_conexao where id = 1) is null then
    raise exception 'aceite o aviso de risco antes de conectar';
  end if;
  if length(tel) in (10, 11) then tel := '55' || tel; end if;
  if length(tel) not in (12, 13) then raise exception 'telefone inválido'; end if;
  update public.whatsapp_web_conexao
     set pareamento_telefone = tel, codigo_pareamento = null, codigo_em = null
   where id = 1;
end $$;

create or replace function public.whatsapp_desconectar()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  update public.whatsapp_web_conexao set comando = 'desconectar' where id = 1;
end $$;

create or replace function public.whatsapp_pausar(_pausar boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  update public.whatsapp_web_conexao set pausado = _pausar where id = 1;
end $$;

create or replace function public.whatsapp_liberar(_telefone text, _nome text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  tel text := regexp_replace(coalesce(_telefone, ''), '\D', '', 'g');
  k text;
  nm text := nullif(btrim(coalesce(_nome, '')), '');
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if length(tel) in (10, 11) then tel := '55' || tel; end if;
  k := public.whatsapp_chave_telefone(tel);
  if k is null then raise exception 'telefone inválido'; end if;
  insert into public.whatsapp_liberados (chave, telefone, nome)
  values (k, tel, nm)
  on conflict (chave) do update set telefone = excluded.telefone, nome = coalesce(excluded.nome, public.whatsapp_liberados.nome);
  -- A conversa já nasce na lista (mesmo sem mensagens), ligada ao lead que tem este telefone.
  insert into public.whatsapp_conversas (lead_id, chave, telefone, nome)
  values (public.whatsapp_achar_lead(tel), k, tel, nm)
  on conflict (chave) do update set
    lead_id = coalesce(public.whatsapp_conversas.lead_id, excluded.lead_id),
    nome = coalesce(public.whatsapp_conversas.nome, excluded.nome);
end $$;

create or replace function public.whatsapp_remover_liberado(_chave text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  delete from public.whatsapp_liberados where chave = _chave;
end $$;

create or replace function public.whatsapp_definir_modo(_modo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if _modo not in ('liberados', 'todos') then raise exception 'modo inválido'; end if;
  update public.whatsapp_web_conexao set modo_gravacao = _modo where id = 1;
end $$;

-- QR e código de pareamento: só admin, e só enquanto estão frescos.
create or replace function public.get_whatsapp_pareamento()
returns table (qr text, codigo text)
language sql stable security definer set search_path = public as $$
  select
    case when qr_em > now() - interval '60 seconds' then qr end,
    case when codigo_em > now() - interval '3 minutes' then codigo_pareamento end
  from public.whatsapp_web_conexao
  where id = 1 and public.has_role(auth.uid(), 'admin')
$$;

-- Sinal leve para o polling do site ("<total de mensagens>|<maior id>|<estado>"): poucos bytes.
create or replace function public.get_whatsapp_sinal()
returns text
language sql stable security definer set search_path = public as $$
  select case when public.can_write_crm(auth.uid()) then
    (select count(*) || '|' || coalesce(max(id), 0) from public.whatsapp_mensagens)
    || '|' || (select coalesce(sum(nao_lidas), 0) from public.whatsapp_conversas)
    || '|' || (select conexao || coalesce(ultimo_sinal::text, '') from public.whatsapp_web_conexao where id = 1)
    || '|' || (select count(*) from public.whatsapp_saida where status in ('pendente', 'enviando'))
  end
$$;

-- Só service role (edge function): reserva a próxima mensagem da fila, uma por vez.
create or replace function public.whatsapp_saida_reservar()
returns setof public.whatsapp_saida
language plpgsql security definer set search_path = public as $$
begin
  -- Reserva travada há mais de 2 minutos volta para a fila (conector caiu no meio do envio).
  update public.whatsapp_saida set status = 'pendente', reservada_em = null
   where status = 'enviando' and reservada_em < now() - interval '2 minutes' and enviada_em is null;
  return query
    update public.whatsapp_saida s set status = 'enviando', reservada_em = now()
     where s.id = (select id from public.whatsapp_saida where status = 'pendente'
                    order by criada_em limit 1 for update skip locked)
    returning s.*;
end $$;

-- Funções internas: só service_role.
revoke execute on function public.whatsapp_saida_reservar() from public, anon, authenticated;
revoke execute on function public.whatsapp_enviar(uuid, text) from public, anon;
revoke execute on function public.whatsapp_marcar_lida(uuid) from public, anon;
revoke execute on function public.whatsapp_conversa_do_lead(uuid) from public, anon;
revoke execute on function public.whatsapp_aceitar_risco() from public, anon;
revoke execute on function public.whatsapp_pedir_conexao(text) from public, anon;
revoke execute on function public.whatsapp_desconectar() from public, anon;
revoke execute on function public.whatsapp_pausar(boolean) from public, anon;
revoke execute on function public.get_whatsapp_pareamento() from public, anon;
revoke execute on function public.get_whatsapp_sinal() from public, anon;
revoke execute on function public.whatsapp_liberar(text, text) from public, anon;
revoke execute on function public.whatsapp_remover_liberado(text) from public, anon;
revoke execute on function public.whatsapp_definir_modo(text) from public, anon;
grant execute on function public.whatsapp_enviar(uuid, text), public.whatsapp_marcar_lida(uuid),
  public.whatsapp_conversa_do_lead(uuid), public.whatsapp_aceitar_risco(),
  public.whatsapp_pedir_conexao(text), public.whatsapp_desconectar(), public.whatsapp_pausar(boolean),
  public.get_whatsapp_pareamento(), public.get_whatsapp_sinal(),
  public.whatsapp_liberar(text, text), public.whatsapp_remover_liberado(text), public.whatsapp_definir_modo(text) to authenticated;

-- Só service_role (edge function): acha o lead mais recente que tem este telefone.
create or replace function public.whatsapp_achar_lead(_telefone text)
returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.leads
   where public.whatsapp_chave_telefone(telefone) = public.whatsapp_chave_telefone(_telefone)
     and public.whatsapp_chave_telefone(_telefone) is not null
   order by created_at desc limit 1
$$;
revoke execute on function public.whatsapp_achar_lead(text) from public, anon, authenticated;
