-- Robô de atendimento do WhatsApp: menu de opções (sem IA), configurado pelo admin em Comercial › Robô de Atendimento.
--
-- Como funciona: a mensagem da cliente entra em whatsapp_mensagens (via whatsapp-sync); um gatilho decide a resposta
-- e a coloca na mesma fila de envio do CRM (whatsapp_saida, origem 'robo'). A campainha avisa o conector, que envia na hora.
--
-- Regras de segurança:
--   • nasce DESLIGADO e em MODO TESTE (só responde aos números de teste);
--   • só conversa individual: o conector já descarta grupos, listas de transmissão e canais;
--   • só usa a própria conversa: o texto recebido só escolhe uma opção do menu; nada do banco entra na resposta;
--   • para quando alguém da equipe responde (pelo CRM ou pelo celular) e só volta depois de "reinicio_horas" sem resposta humana;
--   • limite por número e limite geral por hora, além do limite diário e da pausa geral do WhatsApp;
--   • qualquer erro do robô é engolido: nunca impede a mensagem da cliente de ser gravada.

-- ── Marcação das mensagens do robô ──────────────────────────────────────────
alter table public.whatsapp_saida
  add column if not exists origem text not null default 'crm' check (origem in ('crm', 'robo'));
alter table public.whatsapp_mensagens
  add column if not exists do_robo boolean not null default false;
create index if not exists idx_whatsapp_saida_robo on public.whatsapp_saida (criada_em) where origem = 'robo';

-- ── Configuração (1 linha) ──────────────────────────────────────────────────
create table if not exists public.whatsapp_robo_config (
  id smallint primary key default 1 check (id = 1),
  ativo boolean not null default false,
  modo_teste boolean not null default true,
  telefones_teste text[] not null default '{}',          -- só dígitos, com 55
  publico text not null default 'novos' check (publico in ('novos', 'todos')),  -- novos = conversa sem lead
  horario text not null default 'sempre' check (horario in ('sempre', 'fora_expediente')),
  expediente_inicio time not null default '09:00',
  expediente_fim time not null default '18:00',
  expediente_dias smallint[] not null default '{1,2,3,4,5,6}',  -- 1 = segunda … 7 = domingo
  boas_vindas text not null default
    'Olá! 💛 Aqui é a Més Belle, obrigada pela mensagem! Para agilizar seu atendimento, responda com o número da opção:',
  opcoes jsonb not null default '[
    {"tecla": "1", "titulo": "Agendar uma prova", "atendente": true,
     "resposta": "Que alegria! ✨ Me conta a data do seu evento e o dia e horário que prefere para a prova. Uma pessoa da nossa equipe confirma com você por aqui."},
    {"tecla": "2", "titulo": "Valores e disponibilidade de vestidos", "atendente": true,
     "resposta": "Claro! Me conta a data do evento e o estilo de vestido que você procura. Uma pessoa da nossa equipe já te responde com as opções."},
    {"tecla": "3", "titulo": "Já sou cliente (contrato, retirada ou devolução)", "atendente": true,
     "resposta": "Certo! Me conta seu nome completo e a sua dúvida. Uma pessoa da nossa equipe vai te ajudar por aqui."},
    {"tecla": "4", "titulo": "Outro assunto", "atendente": true,
     "resposta": "Tudo bem! Pode escrever sua mensagem que uma pessoa da nossa equipe te responde por aqui."}
  ]'::jsonb,
  nao_entendi text not null default 'Desculpe, não entendi 🙈 Responda só com o número de uma das opções:',
  transferencia text not null default
    'Sem problemas! Uma pessoa da nossa equipe vai continuar seu atendimento por aqui. 💛',
  fora_expediente text not null default
    'Estamos fora do horário de atendimento agora, mas sua mensagem ficou registrada e respondemos assim que voltarmos. 🌙',
  limite_por_numero_hora integer not null default 5 check (limite_por_numero_hora between 1 and 20),
  limite_global_hora integer not null default 40 check (limite_global_hora between 1 and 200),
  reinicio_horas integer not null default 24 check (reinicio_horas between 1 and 720),
  atualizado_em timestamptz,
  atualizado_por uuid
);
insert into public.whatsapp_robo_config (id) values (1) on conflict do nothing;

-- Em que ponto do menu cada conversa está.
create table if not exists public.whatsapp_robo_estado (
  conversa_id uuid primary key references public.whatsapp_conversas(id) on delete cascade,
  etapa text not null check (etapa in ('menu', 'atendente')),
  erros smallint not null default 0,
  atualizado_em timestamptz not null default now()
);

alter table public.whatsapp_robo_config enable row level security;
alter table public.whatsapp_robo_estado enable row level security;
-- Sem políticas: ninguém lê nem escreve direto; tudo por RPC (admin) ou pelos gatilhos.
revoke all on public.whatsapp_robo_config, public.whatsapp_robo_estado from anon, authenticated;

-- ── Funções auxiliares ──────────────────────────────────────────────────────
create or replace function public.whatsapp_robo_lista_opcoes(_opcoes jsonb)
returns text language sql immutable set search_path = public as $$
  select coalesce(string_agg((o->>'tecla') || ' - ' || (o->>'titulo'), E'\n' order by (o->>'tecla')::int), '')
  from jsonb_array_elements(_opcoes) o
$$;

create or replace function public.whatsapp_robo_no_expediente(_cfg public.whatsapp_robo_config)
returns boolean language sql stable set search_path = public as $$
  with agora as (select now() at time zone 'America/Sao_Paulo' as t)
  select extract(isodow from t)::smallint = any (_cfg.expediente_dias)
     and t::time >= _cfg.expediente_inicio and t::time < _cfg.expediente_fim
  from agora
$$;

-- Coloca a resposta na fila (mesmo caminho do envio pelo CRM) e mostra na conversa como "enviando…".
create or replace function public.whatsapp_robo_enviar(_c public.whatsapp_conversas, _texto text)
returns void language plpgsql security definer set search_path = public as $$
declare
  t text := left(btrim(_texto), 1000);
  id_saida bigint;
begin
  if t = '' then return; end if;
  insert into public.whatsapp_saida (conversa_id, telefone, texto, criada_por, origem)
  values (_c.id, _c.telefone, t, null, 'robo')
  returning id into id_saida;
  insert into public.whatsapp_mensagens (conversa_id, mid, autor, tipo, texto, enviada_em, status_envio, do_robo)
  values (_c.id, 'crm-' || id_saida, 'loja', 'texto', t, now(), 'enviando', true);
  -- não zera "não lidas": a equipe continua vendo que a cliente escreveu
  update public.whatsapp_conversas
     set ultima_msg_em = now(), ultima_msg_resumo = left('🤖 ' || t, 120), ultimo_autor = 'loja'
   where id = _c.id;
end $$;

-- Decide e envia a resposta para uma mensagem recebida.
create or replace function public.whatsapp_robo_processar(_msg public.whatsapp_mensagens)
returns void language plpgsql security definer set search_path = public as $$
declare
  cfg public.whatsapp_robo_config;
  x public.whatsapp_web_conexao;
  c public.whatsapp_conversas;
  e public.whatsapp_robo_estado;
  fora boolean;
  t text;
  tecla text;
  op jsonb;
  menu text;
  resposta text;
  nova_etapa text;
  novos_erros smallint := 0;
  volta constant text := E'\n\nPara ver as opções de novo, envie 0.';
begin
  select * into cfg from public.whatsapp_robo_config where id = 1;
  if not found or not cfg.ativo then return; end if;

  select * into x from public.whatsapp_web_conexao where id = 1;
  if not found or x.pausado or x.conexao <> 'conectado' then return; end if;

  select * into c from public.whatsapp_conversas where id = _msg.conversa_id;
  if not found then return; end if;
  if cfg.modo_teste and not exists (
       select 1 from unnest(cfg.telefones_teste) tt where public.whatsapp_chave_telefone(tt) = c.chave) then
    return;
  end if;
  if cfg.publico = 'novos' and c.lead_id is not null then return; end if;

  fora := not public.whatsapp_robo_no_expediente(cfg);
  if cfg.horario = 'fora_expediente' and not fora then return; end if;

  -- Uma resposta por vez em cada conversa.
  perform pg_advisory_xact_lock(hashtext('whatsapp_robo:' || c.id::text));

  -- Alguém da equipe respondeu nas últimas horas: o atendimento é humano, o robô fica quieto.
  if exists (select 1 from public.whatsapp_mensagens m
              where m.conversa_id = c.id and m.autor = 'loja' and not m.do_robo
                and m.enviada_em > now() - make_interval(hours => cfg.reinicio_horas)) then
    return;
  end if;

  -- Limites contra abuso e contra bloqueio do número.
  if (select count(*) from public.whatsapp_saida
        where origem = 'robo' and conversa_id = c.id and criada_em > now() - interval '1 hour') >= cfg.limite_por_numero_hora then
    return;
  end if;
  if (select count(*) from public.whatsapp_saida
        where origem = 'robo' and criada_em > now() - interval '1 hour') >= cfg.limite_global_hora then
    return;
  end if;
  if (select count(*) from public.whatsapp_saida where status in ('pendente', 'enviando')) >= 5 then return; end if;
  if (select count(*) from public.whatsapp_saida
        where status in ('pendente', 'enviando', 'enviada')
          and (criada_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
     ) >= x.limite_dia then
    return;
  end if;

  menu := cfg.boas_vindas || E'\n\n' || public.whatsapp_robo_lista_opcoes(cfg.opcoes);
  select * into e from public.whatsapp_robo_estado where conversa_id = c.id;

  if e.conversa_id is null or e.atualizado_em < now() - make_interval(hours => cfg.reinicio_horas) then
    -- Primeiro contato (ou conversa parada há muito tempo): boas-vindas e menu.
    resposta := case when fora and cfg.horario = 'sempre' then cfg.fora_expediente || E'\n\n' || menu else menu end;
    nova_etapa := 'menu';
  elsif e.etapa = 'atendente' then
    return;  -- já passou para a equipe
  else
    t := lower(btrim(coalesce(_msg.texto, '')));
    tecla := (regexp_match(t, '^(?:op[cç][aã]o\s*)?(\d{1,2})\s*[).-]?$'))[1];
    if t in ('menu', 'voltar') or tecla = '0' then
      resposta := menu;
      nova_etapa := 'menu';
    else
      select o into op from jsonb_array_elements(cfg.opcoes) o where o->>'tecla' = tecla limit 1;
      if op is not null then
        if coalesce((op->>'atendente')::boolean, false) then
          resposta := op->>'resposta';
          nova_etapa := 'atendente';
        else
          resposta := op->>'resposta' || volta;
          nova_etapa := 'menu';
        end if;
      elsif e.erros >= 1 then
        -- Segunda resposta que o robô não entende: passa para a equipe em vez de insistir.
        resposta := cfg.transferencia;
        nova_etapa := 'atendente';
      else
        resposta := cfg.nao_entendi || E'\n\n' || public.whatsapp_robo_lista_opcoes(cfg.opcoes);
        nova_etapa := 'menu';
        novos_erros := e.erros + 1;
      end if;
    end if;
  end if;

  insert into public.whatsapp_robo_estado (conversa_id, etapa, erros, atualizado_em)
  values (c.id, nova_etapa, novos_erros, now())
  on conflict (conversa_id) do update
    set etapa = excluded.etapa, erros = excluded.erros, atualizado_em = excluded.atualizado_em;

  perform public.whatsapp_robo_enviar(c, resposta);
end $$;

-- ── Gatilhos ────────────────────────────────────────────────────────────────
-- Eco: a resposta do robô volta do WhatsApp como mensagem "da loja". Marca como do robô para não parecer atendimento humano.
create or replace function public.whatsapp_robo_marcar_eco()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if exists (select 1 from public.whatsapp_saida s
                where s.conversa_id = new.conversa_id and s.origem = 'robo'
                  and s.texto = new.texto and s.criada_em > now() - interval '15 minutes') then
      new.do_robo := true;
    end if;
  exception when others then
    raise warning 'whatsapp_robo_marcar_eco: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_whatsapp_robo_eco on public.whatsapp_mensagens;
create trigger trg_whatsapp_robo_eco
  before insert on public.whatsapp_mensagens
  for each row when (new.autor = 'loja' and not new.do_robo and new.mid not like 'crm-%')
  execute function public.whatsapp_robo_marcar_eco();

create or replace function public.whatsapp_robo_ao_receber()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Mensagem antiga (histórico do pareamento, conector que ficou fora do ar): não responde.
  if new.enviada_em < now() - interval '5 minutes' then return null; end if;
  -- Várias mensagens no mesmo lote: responde só à última.
  if exists (select 1 from public.whatsapp_mensagens m
              where m.conversa_id = new.conversa_id and m.autor = 'cliente' and m.id > new.id) then
    return null;
  end if;
  begin
    perform public.whatsapp_robo_processar(new);
  exception when others then
    raise warning 'whatsapp_robo: %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists trg_whatsapp_robo_responder on public.whatsapp_mensagens;
create trigger trg_whatsapp_robo_responder
  after insert on public.whatsapp_mensagens
  for each row when (new.autor = 'cliente')
  execute function public.whatsapp_robo_ao_receber();

-- ── RPCs do painel (só admin) ───────────────────────────────────────────────
create or replace function public.whatsapp_robo_obter()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  return (select to_jsonb(r) - 'id' - 'atualizado_por' from public.whatsapp_robo_config r where id = 1);
end $$;

create or replace function public.whatsapp_robo_salvar(_cfg jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  opcoes jsonb := '[]'::jsonb;
  o jsonb;
  n integer := 0;
  titulo text;
  resp text;
  tels text[] := '{}';
  tel text;
  dias smallint[];
  b text := btrim(coalesce(_cfg->>'boas_vindas', ''));
  ne text := btrim(coalesce(_cfg->>'nao_entendi', ''));
  tr text := btrim(coalesce(_cfg->>'transferencia', ''));
  fe text := btrim(coalesce(_cfg->>'fora_expediente', ''));
  ini time;
  fim time;
  lista text;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if jsonb_typeof(_cfg) <> 'object' then raise exception 'configuração inválida'; end if;

  -- Opções: 1 a 9, numeradas na ordem recebida.
  if jsonb_typeof(_cfg->'opcoes') <> 'array' then raise exception 'opções inválidas'; end if;
  for o in select * from jsonb_array_elements(_cfg->'opcoes') loop
    n := n + 1;
    titulo := btrim(coalesce(o->>'titulo', ''));
    resp := btrim(coalesce(o->>'resposta', ''));
    if length(titulo) not between 1 and 60 then raise exception 'opção %: o título deve ter de 1 a 60 caracteres', n; end if;
    if length(resp) not between 1 and 700 then raise exception 'opção %: a resposta deve ter de 1 a 700 caracteres', n; end if;
    opcoes := opcoes || jsonb_build_array(jsonb_build_object(
      'tecla', n::text, 'titulo', titulo, 'resposta', resp,
      'atendente', coalesce((o->>'atendente')::boolean, false)));
  end loop;
  if n not between 1 and 9 then raise exception 'o menu deve ter de 1 a 9 opções'; end if;

  if length(b) not between 1 and 600 then raise exception 'a mensagem de boas-vindas deve ter de 1 a 600 caracteres'; end if;
  if length(ne) not between 1 and 300 then raise exception 'a mensagem de "não entendi" deve ter de 1 a 300 caracteres'; end if;
  if length(tr) not between 1 and 500 then raise exception 'a mensagem de transferência deve ter de 1 a 500 caracteres'; end if;
  if length(fe) not between 1 and 400 then raise exception 'o aviso de fora do expediente deve ter de 1 a 400 caracteres'; end if;
  lista := public.whatsapp_robo_lista_opcoes(opcoes);
  if length(fe || E'\n\n' || b || E'\n\n' || lista) > 1000 then
    raise exception 'o menu ficou longo demais para uma mensagem (máx. 1000 caracteres): encurte os textos';
  end if;
  if length(ne || E'\n\n' || lista) > 1000 then raise exception 'a mensagem de "não entendi" com o menu passa de 1000 caracteres'; end if;

  -- Números de teste: até 10, normalizados com 55.
  for tel in select jsonb_array_elements_text(coalesce(_cfg->'telefones_teste', '[]'::jsonb)) loop
    tel := regexp_replace(tel, '\D', '', 'g');
    if tel = '' then continue; end if;
    if length(tel) in (10, 11) then tel := '55' || tel; end if;
    if public.whatsapp_chave_telefone(tel) is null then raise exception 'número de teste inválido: %', tel; end if;
    if not tel = any (tels) then tels := tels || tel; end if;
  end loop;
  if array_length(tels, 1) > 10 then raise exception 'no máximo 10 números de teste'; end if;
  if coalesce((_cfg->>'ativo')::boolean, false) and coalesce((_cfg->>'modo_teste')::boolean, true)
     and coalesce(array_length(tels, 1), 0) = 0 then
    raise exception 'no modo teste, cadastre ao menos um número de teste';
  end if;

  ini := (_cfg->>'expediente_inicio')::time;
  fim := (_cfg->>'expediente_fim')::time;
  if ini is null or fim is null or ini >= fim then raise exception 'horário de expediente inválido'; end if;
  select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}')
    into dias from jsonb_array_elements_text(coalesce(_cfg->'expediente_dias', '[]'::jsonb)) d;
  if exists (select 1 from unnest(dias) d where d not between 1 and 7) then raise exception 'dias de expediente inválidos'; end if;

  update public.whatsapp_robo_config set
    ativo = coalesce((_cfg->>'ativo')::boolean, false),
    modo_teste = coalesce((_cfg->>'modo_teste')::boolean, true),
    telefones_teste = tels,
    publico = case when _cfg->>'publico' = 'todos' then 'todos' else 'novos' end,
    horario = case when _cfg->>'horario' = 'fora_expediente' then 'fora_expediente' else 'sempre' end,
    expediente_inicio = ini,
    expediente_fim = fim,
    expediente_dias = dias,
    boas_vindas = b,
    opcoes = opcoes,
    nao_entendi = ne,
    transferencia = tr,
    fora_expediente = fe,
    limite_por_numero_hora = (_cfg->>'limite_por_numero_hora')::integer,
    limite_global_hora = (_cfg->>'limite_global_hora')::integer,
    reinicio_horas = (_cfg->>'reinicio_horas')::integer,
    atualizado_em = now(),
    atualizado_por = auth.uid()
  where id = 1;
end $$;

-- Liga/desliga rápido (sem mexer no resto).
create or replace function public.whatsapp_robo_ligar(_ativo boolean)
returns void language plpgsql security definer set search_path = public as $$
declare cfg public.whatsapp_robo_config;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  select * into cfg from public.whatsapp_robo_config where id = 1;
  if _ativo and cfg.modo_teste and coalesce(array_length(cfg.telefones_teste, 1), 0) = 0 then
    raise exception 'no modo teste, cadastre ao menos um número de teste';
  end if;
  update public.whatsapp_robo_config set ativo = coalesce(_ativo, false), atualizado_em = now(), atualizado_por = auth.uid()
   where id = 1;
end $$;

-- Atividade para o painel: números do dia e últimas respostas.
create or replace function public.whatsapp_robo_atividade()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  return jsonb_build_object(
    'respostas_hoje', (select count(*) from public.whatsapp_saida
                        where origem = 'robo' and (criada_em at time zone 'America/Sao_Paulo')::date = hoje),
    'conversas_hoje', (select count(distinct conversa_id) from public.whatsapp_saida
                        where origem = 'robo' and (criada_em at time zone 'America/Sao_Paulo')::date = hoje),
    'transferidas_hoje', (select count(*) from public.whatsapp_robo_estado
                           where etapa = 'atendente' and (atualizado_em at time zone 'America/Sao_Paulo')::date = hoje),
    'falhas_hoje', (select count(*) from public.whatsapp_saida
                     where origem = 'robo' and status = 'falhou' and (criada_em at time zone 'America/Sao_Paulo')::date = hoje),
    'recentes', coalesce((
      select jsonb_agg(r order by r.criada_em desc) from (
        select s.conversa_id, coalesce(l.nome, c.nome, c.telefone) as nome, left(s.texto, 160) as texto,
               s.status, s.criada_em
          from public.whatsapp_saida s
          join public.whatsapp_conversas c on c.id = s.conversa_id
          left join public.leads l on l.id = c.lead_id
         where s.origem = 'robo'
         order by s.criada_em desc
         limit 20) r), '[]'::jsonb)
  );
end $$;

revoke execute on function public.whatsapp_robo_lista_opcoes(jsonb) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_no_expediente(public.whatsapp_robo_config) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_enviar(public.whatsapp_conversas, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_processar(public.whatsapp_mensagens) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_marcar_eco() from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_ao_receber() from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_obter() from public, anon;
revoke execute on function public.whatsapp_robo_salvar(jsonb) from public, anon;
revoke execute on function public.whatsapp_robo_ligar(boolean) from public, anon;
revoke execute on function public.whatsapp_robo_atividade() from public, anon;
grant execute on function public.whatsapp_robo_obter(), public.whatsapp_robo_salvar(jsonb),
  public.whatsapp_robo_ligar(boolean), public.whatsapp_robo_atividade() to authenticated;
