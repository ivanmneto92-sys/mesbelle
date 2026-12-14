-- Robô de Atendimento em nós (fluxo visual, estilo n8n), além do menu simples que já existia.
--
-- O admin desenha o fluxo em Comercial › Robô de Atendimento: blocos (nós) ligados por setas.
-- O desenho fica em whatsapp_robo_config.fluxo e o modo em whatsapp_robo_config.modo ('menu' ou 'fluxo').
-- Tudo continua no banco, no mesmo gatilho do robô: as regras de segurança de antes valem igual
-- (modo teste, só conversa individual, silêncio quando a equipe responde, limites por hora, pausa geral).
--
-- Blocos:
--   inicio     — começo do fluxo (primeira mensagem da cliente, ou depois de "reinicio_horas" parado)
--   mensagem   — envia um texto e segue
--   menu       — envia texto + opções numeradas e espera; cada opção tem sua saída, mais "Não entendeu"
--   pergunta   — envia a pergunta, espera, guarda a resposta numa variável (e, se pedido, no cadastro da cliente)
--   condicao   — Sim/Não: expediente, palavras na mensagem, etapa do CRM, tem horário marcado
--   etapa      — muda a etapa da cliente no CRM
--   atendente  — (texto opcional) passa para a equipe; o robô fica quieto nessa conversa
--   fim        — (texto opcional) encerra; o robô fica quieto até "reinicio_horas"
-- Textos aceitam {nome}, {nome_completo}, {telefone} e {variavel} das perguntas.
--
-- Também corrige: com o lead automático do WhatsApp (PR #175), toda conversa nova já nasce com lead,
-- e o público "só quem ainda não é lead" deixava o robô mudo. Agora "novos" = sem lead OU lead em "Novo Lead".
-- E os limites por hora passam a contar respostas (uma resposta pode ter várias mensagens), não mensagens.

-- ── Colunas novas ───────────────────────────────────────────────────────────
alter table public.whatsapp_robo_config
  add column if not exists modo text not null default 'menu' check (modo in ('menu', 'fluxo')),
  add column if not exists fluxo jsonb not null default '{"nos": [], "ligacoes": []}'::jsonb;

alter table public.whatsapp_robo_estado
  add column if not exists no_atual text,
  add column if not exists variaveis jsonb not null default '{}'::jsonb;
alter table public.whatsapp_robo_estado drop constraint if exists whatsapp_robo_estado_etapa_check;
alter table public.whatsapp_robo_estado add constraint whatsapp_robo_estado_etapa_check
  check (etapa in ('menu', 'atendente', 'fluxo', 'fim'));

-- ── Auxiliares ──────────────────────────────────────────────────────────────
create or replace function public.whatsapp_robo_sem_acento(_t text)
returns text language sql immutable set search_path = public as $$
  select btrim(lower(translate(coalesce(_t, ''),
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')))
$$;

create or replace function public.whatsapp_robo_fluxo_no(_fluxo jsonb, _id text)
returns jsonb language sql immutable set search_path = public as $$
  select n from jsonb_array_elements(coalesce(_fluxo->'nos', '[]'::jsonb)) n where n->>'id' = _id limit 1
$$;

create or replace function public.whatsapp_robo_fluxo_proximo(_fluxo jsonb, _de text, _saida text)
returns text language sql immutable set search_path = public as $$
  select l->>'para' from jsonb_array_elements(coalesce(_fluxo->'ligacoes', '[]'::jsonb)) l
   where l->>'de' = _de and l->>'saida' = _saida limit 1
$$;

create or replace function public.whatsapp_robo_lista_menu(_no jsonb)
returns text language sql immutable set search_path = public as $$
  select coalesce(string_agg(ord::text || ' - ' || btrim(o->>'titulo'), E'\n' order by ord), '')
  from jsonb_array_elements(coalesce(_no->'dados'->'opcoes', '[]'::jsonb)) with ordinality as x(o, ord)
$$;

create or replace function public.whatsapp_robo_render(_texto text, _nome text, _telefone text, _vars jsonb)
returns text language plpgsql immutable set search_path = public as $$
declare
  t text := coalesce(_texto, '');
  k text;
  v text;
begin
  t := replace(t, '{nome_completo}', btrim(coalesce(_nome, '')));
  t := replace(t, '{nome}', coalesce(split_part(btrim(coalesce(_nome, '')), ' ', 1), ''));
  t := replace(t, '{telefone}', coalesce(_telefone, ''));
  for k, v in select key, value from jsonb_each_text(coalesce(_vars, '{}'::jsonb)) loop
    t := replace(t, '{' || k || '}', coalesce(v, ''));
  end loop;
  return btrim(regexp_replace(t, '\{[a-z0-9_]+\}', '', 'g'));
end $$;

-- "20/03", "20/03/27", "20-03-2027" → '2027-03-20' (sem ano: a próxima vez que essa data chega).
create or replace function public.whatsapp_robo_data(_t text)
returns text language plpgsql stable set search_path = public as $$
declare
  m text[] := regexp_match(coalesce(_t, ''), '(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?');
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ano int;
  d date;
begin
  if m is null then return null; end if;
  ano := coalesce(m[3]::int, extract(year from hoje)::int);
  if ano < 100 then ano := ano + 2000; end if;
  d := make_date(ano, m[2]::int, m[1]::int);
  if m[3] is null and d < hoje then d := make_date(ano + 1, m[2]::int, m[1]::int); end if;
  return to_char(d, 'YYYY-MM-DD');
exception when others then
  return null;
end $$;

-- Grava a resposta de uma pergunta no cadastro da cliente (e nas notas, para a equipe ver).
create or replace function public.whatsapp_robo_guardar_no_lead(_lead_id uuid, _campo text, _variavel text, _valor text)
returns void language plpgsql security definer set search_path = public as $$
declare v text := left(btrim(coalesce(_valor, '')), 300);
begin
  if _lead_id is null or v = '' then return; end if;
  begin
    if _campo = 'nome' and length(v) between 2 and 120 then
      update public.leads set nome = v where id = _lead_id;
    elsif _campo = 'email' and v ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      update public.leads set email = lower(v) where id = _lead_id;
    elsif _campo = 'tipo_evento' then
      update public.leads set tipo_evento = left(v, 60) where id = _lead_id;
    elsif _campo = 'data_evento' and public.whatsapp_robo_data(v) is not null then
      update public.leads set data_evento = public.whatsapp_robo_data(v) where id = _lead_id;
    end if;
  exception when others then
    raise warning 'whatsapp_robo_guardar_no_lead: %', sqlerrm;  -- ex.: e-mail que já é de outra cliente
  end;
  begin
    update public.leads
       set notas_internas = left(case when btrim(coalesce(notas_internas, '')) = '' then '🤖 ' || _variavel || ': ' || v
                                      else notas_internas || E'\n🤖 ' || _variavel || ': ' || v end, 5000)
     where id = _lead_id;
  exception when others then
    raise warning 'whatsapp_robo_guardar_no_lead (notas): %', sqlerrm;
  end;
end $$;

-- Roda o fluxo a partir de um bloco até parar (pergunta/menu esperando, equipe, fim) e grava onde parou.
create or replace function public.whatsapp_robo_fluxo_executar(
  _c public.whatsapp_conversas, _cfg public.whatsapp_robo_config, _inicio text, _vars jsonb, _ultima text)
returns void language plpgsql security definer set search_path = public as $$
declare
  f jsonb := _cfg.fluxo;
  atual text := _inicio;
  n jsonb;
  d jsonb;
  passos int := 0;
  envios int := 0;
  nome text;
  ok boolean;
  etapa_lead text;
  situacao text := 'fim';
  parado_em text := null;
  t text;
begin
  select coalesce(l.nome, _c.nome, '') into nome from (select 1) z left join public.leads l on l.id = _c.lead_id;

  while atual is not null and passos < 25 loop
    passos := passos + 1;
    n := public.whatsapp_robo_fluxo_no(f, atual);
    exit when n is null;
    d := coalesce(n->'dados', '{}'::jsonb);

    case n->>'tipo'
      when 'inicio' then
        atual := public.whatsapp_robo_fluxo_proximo(f, n->>'id', 'proximo');

      when 'mensagem' then
        t := public.whatsapp_robo_render(d->>'texto', nome, _c.telefone, _vars);
        if t <> '' and envios < 5 then perform public.whatsapp_robo_enviar(_c, t); envios := envios + 1; end if;
        atual := public.whatsapp_robo_fluxo_proximo(f, n->>'id', 'proximo');

      when 'menu' then
        t := public.whatsapp_robo_render(d->>'texto', nome, _c.telefone, _vars) || E'\n\n' || public.whatsapp_robo_lista_menu(n);
        if envios < 5 then perform public.whatsapp_robo_enviar(_c, t); envios := envios + 1; end if;
        situacao := 'fluxo'; parado_em := n->>'id';
        exit;

      when 'pergunta' then
        t := public.whatsapp_robo_render(d->>'texto', nome, _c.telefone, _vars);
        if t <> '' and envios < 5 then perform public.whatsapp_robo_enviar(_c, t); envios := envios + 1; end if;
        situacao := 'fluxo'; parado_em := n->>'id';
        exit;

      when 'condicao' then
        select l.status_funil into etapa_lead from public.leads l where l.id = _c.lead_id;
        ok := case d->>'regra'
          when 'expediente' then public.whatsapp_robo_no_expediente(_cfg)
          when 'palavra' then exists (
            select 1 from unnest(string_to_array(coalesce(d->>'palavras', ''), ',')) p
             where public.whatsapp_robo_sem_acento(p) <> ''
               and position(public.whatsapp_robo_sem_acento(p) in public.whatsapp_robo_sem_acento(_ultima)) > 0)
          when 'etapa' then coalesce(etapa_lead = d->>'etapa', false)
          when 'tem_agendamento' then _c.lead_id is not null and exists (
            select 1 from public.agendamentos a
             where a.lead_id = _c.lead_id and a.data_hora > now() and a.status = 'agendado')
          else false end;
        atual := public.whatsapp_robo_fluxo_proximo(f, n->>'id', case when ok then 'sim' else 'nao' end);

      when 'etapa' then
        if _c.lead_id is not null and coalesce(d->>'etapa', '') <> '' then
          update public.leads set status_funil = d->>'etapa'
           where id = _c.lead_id and status_funil <> 'contrato_assinado' and status_funil is distinct from d->>'etapa';
        end if;
        atual := public.whatsapp_robo_fluxo_proximo(f, n->>'id', 'proximo');

      when 'atendente' then
        t := public.whatsapp_robo_render(d->>'texto', nome, _c.telefone, _vars);
        if t <> '' and envios < 5 then perform public.whatsapp_robo_enviar(_c, t); envios := envios + 1; end if;
        situacao := 'atendente';
        exit;

      when 'fim' then
        t := public.whatsapp_robo_render(d->>'texto', nome, _c.telefone, _vars);
        if t <> '' and envios < 5 then perform public.whatsapp_robo_enviar(_c, t); envios := envios + 1; end if;
        situacao := 'fim';
        exit;

      else
        exit;
    end case;
  end loop;

  insert into public.whatsapp_robo_estado (conversa_id, etapa, erros, no_atual, variaveis, atualizado_em)
  values (_c.id, situacao, 0, parado_em, coalesce(_vars, '{}'::jsonb), now())
  on conflict (conversa_id) do update
    set etapa = excluded.etapa, erros = 0, no_atual = excluded.no_atual,
        variaveis = excluded.variaveis, atualizado_em = excluded.atualizado_em;
end $$;

-- Resposta de uma mensagem no modo fluxo.
create or replace function public.whatsapp_robo_fluxo_responder(
  _c public.whatsapp_conversas, _cfg public.whatsapp_robo_config, _msg public.whatsapp_mensagens)
returns void language plpgsql security definer set search_path = public as $$
declare
  f jsonb := _cfg.fluxo;
  e public.whatsapp_robo_estado;
  inicio text;
  n jsonb;
  t text;
  tecla text;
  op jsonb;
  destino text;
  vars jsonb;
  valor text;
begin
  select n2->>'id' into inicio from jsonb_array_elements(coalesce(f->'nos', '[]'::jsonb)) n2 where n2->>'tipo' = 'inicio' limit 1;
  if inicio is null then return; end if;

  select * into e from public.whatsapp_robo_estado where conversa_id = _c.id;
  if e.conversa_id is not null and e.atualizado_em >= now() - make_interval(hours => _cfg.reinicio_horas) then
    if e.etapa in ('atendente', 'fim') then return; end if;  -- equipe assumiu ou o fluxo já terminou
  else
    e := null;  -- primeiro contato ou conversa parada há muito tempo: começa do início
  end if;

  n := case when e.conversa_id is not null and e.etapa = 'fluxo' then public.whatsapp_robo_fluxo_no(f, e.no_atual) end;
  if n is null then
    perform public.whatsapp_robo_fluxo_executar(_c, _cfg, inicio, '{}'::jsonb, _msg.texto);
    return;
  end if;

  vars := coalesce(e.variaveis, '{}'::jsonb);

  if n->>'tipo' = 'pergunta' then
    valor := left(btrim(coalesce(_msg.texto, '')), 300);
    if valor = '' then return; end if;  -- figurinha, foto sem legenda…: continua esperando
    vars := vars || jsonb_build_object(coalesce(n->'dados'->>'variavel', 'resposta'), valor);
    perform public.whatsapp_robo_guardar_no_lead(_c.lead_id, coalesce(n->'dados'->>'campo_lead', ''),
                                                 coalesce(n->'dados'->>'variavel', 'resposta'), valor);
    perform public.whatsapp_robo_fluxo_executar(_c, _cfg, public.whatsapp_robo_fluxo_proximo(f, n->>'id', 'proximo'), vars, _msg.texto);
    return;
  end if;

  if n->>'tipo' = 'menu' then
    t := public.whatsapp_robo_sem_acento(_msg.texto);
    if t in ('0', 'menu', 'voltar') then
      perform public.whatsapp_robo_fluxo_executar(_c, _cfg, n->>'id', vars, _msg.texto);
      return;
    end if;
    tecla := (regexp_match(t, '^(?:opcao\s*)?(\d{1,2})\s*[).-]?$'))[1];
    if tecla is not null then
      select o into op from jsonb_array_elements(coalesce(n->'dados'->'opcoes', '[]'::jsonb)) with ordinality x(o, ord)
       where ord = tecla::int;
    else
      select o into op from jsonb_array_elements(coalesce(n->'dados'->'opcoes', '[]'::jsonb)) o
       where public.whatsapp_robo_sem_acento(o->>'titulo') = t limit 1;
    end if;
    if op is not null then
      perform public.whatsapp_robo_fluxo_executar(_c, _cfg, public.whatsapp_robo_fluxo_proximo(f, n->>'id', op->>'id'), vars, _msg.texto);
      return;
    end if;
    destino := public.whatsapp_robo_fluxo_proximo(f, n->>'id', 'invalida');
    if destino is not null then
      perform public.whatsapp_robo_fluxo_executar(_c, _cfg, destino, vars, _msg.texto);
    elsif e.erros >= 1 then
      perform public.whatsapp_robo_enviar(_c, _cfg.transferencia);
      update public.whatsapp_robo_estado set etapa = 'atendente', no_atual = null, erros = 0, atualizado_em = now()
       where conversa_id = _c.id;
    else
      perform public.whatsapp_robo_enviar(_c, _cfg.nao_entendi || E'\n\n' || public.whatsapp_robo_lista_menu(n));
      update public.whatsapp_robo_estado set erros = e.erros + 1, atualizado_em = now() where conversa_id = _c.id;
    end if;
    return;
  end if;

  perform public.whatsapp_robo_fluxo_executar(_c, _cfg, inicio, '{}'::jsonb, _msg.texto);
end $$;

-- ── Processamento (mesmo de antes + modo fluxo + correções) ─────────────────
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
  -- "Novos": sem lead, ou lead que ainda está em "Novo Lead" (o lead automático do WhatsApp nasce assim).
  if cfg.publico = 'novos' and c.lead_id is not null
     and coalesce((select l.status_funil from public.leads l where l.id = c.lead_id), '') <> 'novo_lead' then
    return;
  end if;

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

  -- Limites contra abuso e contra bloqueio do número. Conta RESPOSTAS: as mensagens de uma
  -- mesma resposta entram na mesma transação e têm o mesmo criada_em.
  if (select count(distinct criada_em) from public.whatsapp_saida
        where origem = 'robo' and conversa_id = c.id and criada_em > now() - interval '1 hour') >= cfg.limite_por_numero_hora then
    return;
  end if;
  if (select count(distinct criada_em) from public.whatsapp_saida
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

  if cfg.modo = 'fluxo' then
    perform public.whatsapp_robo_fluxo_responder(c, cfg, _msg);
    return;
  end if;

  -- Modo menu (o de antes, sem mudança).
  menu := cfg.boas_vindas || E'\n\n' || public.whatsapp_robo_lista_opcoes(cfg.opcoes);
  select * into e from public.whatsapp_robo_estado where conversa_id = c.id;

  if e.conversa_id is null or e.atualizado_em < now() - make_interval(hours => cfg.reinicio_horas)
     or e.etapa in ('fluxo', 'fim') then
    resposta := case when fora and cfg.horario = 'sempre' then cfg.fora_expediente || E'\n\n' || menu else menu end;
    nova_etapa := 'menu';
  elsif e.etapa = 'atendente' then
    return;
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
        resposta := cfg.transferencia;
        nova_etapa := 'atendente';
      else
        resposta := cfg.nao_entendi || E'\n\n' || public.whatsapp_robo_lista_opcoes(cfg.opcoes);
        nova_etapa := 'menu';
        novos_erros := e.erros + 1;
      end if;
    end if;
  end if;

  insert into public.whatsapp_robo_estado (conversa_id, etapa, erros, no_atual, variaveis, atualizado_em)
  values (c.id, nova_etapa, novos_erros, null, '{}'::jsonb, now())
  on conflict (conversa_id) do update
    set etapa = excluded.etapa, erros = excluded.erros, no_atual = null, variaveis = '{}'::jsonb,
        atualizado_em = excluded.atualizado_em;

  perform public.whatsapp_robo_enviar(c, resposta);
end $$;

-- ── Salvar o fluxo (só admin), com a mesma validação do editor ──────────────
create or replace function public.whatsapp_robo_salvar_fluxo(_fluxo jsonb, _modo text)
returns void language plpgsql security definer set search_path = public as $$
declare
  n jsonb;
  l jsonb;
  o jsonb;
  ids text[] := '{}';
  saidas text[] := '{}';
  usadas text[] := '{}';
  tipo text;
  txt text;
  inicios int := 0;
  inicio_id text;
  nops int;
  etapas constant text[] := array['novo_lead', 'primeiro_contato', 'segundo_contato', 'em_atendimento', 'nao_respondido',
    'chamada_finalizada', 'agendado', 'compareceu_alugou', 'compareceu_nao_alugou', 'reagendada', 'cancelada', 'contrato_assinado'];
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if _modo not in ('menu', 'fluxo') then raise exception 'modo inválido'; end if;
  if jsonb_typeof(_fluxo) <> 'object' or jsonb_typeof(_fluxo->'nos') <> 'array' or jsonb_typeof(_fluxo->'ligacoes') <> 'array' then
    raise exception 'fluxo inválido';
  end if;
  if jsonb_array_length(_fluxo->'nos') > 80 then raise exception 'o fluxo pode ter no máximo 80 blocos'; end if;
  if jsonb_array_length(_fluxo->'ligacoes') > 300 then raise exception 'ligações demais no fluxo'; end if;

  for n in select * from jsonb_array_elements(_fluxo->'nos') loop
    tipo := n->>'tipo';
    if coalesce(n->>'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'bloco com identificador inválido'; end if;
    if n->>'id' = any (ids) then raise exception 'bloco repetido: %', n->>'id'; end if;
    ids := ids || (n->>'id');
    if tipo not in ('inicio', 'mensagem', 'menu', 'pergunta', 'condicao', 'etapa', 'atendente', 'fim') then
      raise exception 'tipo de bloco inválido: %', tipo;
    end if;
    txt := btrim(coalesce(n->'dados'->>'texto', ''));
    if length(txt) > 1000 then raise exception 'um bloco tem texto com mais de 1000 caracteres'; end if;
    if tipo in ('mensagem', 'menu', 'pergunta') and txt = '' then raise exception 'um bloco de % está sem texto', tipo; end if;

    if tipo = 'inicio' then
      inicios := inicios + 1; inicio_id := n->>'id';
      saidas := saidas || (n->>'id' || ':proximo');
    elsif tipo in ('mensagem', 'pergunta', 'etapa') then
      saidas := saidas || (n->>'id' || ':proximo');
    elsif tipo = 'condicao' then
      saidas := saidas || (n->>'id' || ':sim') || (n->>'id' || ':nao');
    elsif tipo = 'menu' then
      saidas := saidas || (n->>'id' || ':invalida');
      nops := 0;
      for o in select * from jsonb_array_elements(coalesce(n->'dados'->'opcoes', '[]'::jsonb)) loop
        nops := nops + 1;
        if coalesce(o->>'id', '') !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'opção de menu inválida'; end if;
        if length(btrim(coalesce(o->>'titulo', ''))) not between 1 and 60 then
          raise exception 'toda opção do menu precisa de um título de 1 a 60 caracteres';
        end if;
        saidas := saidas || (n->>'id' || ':' || (o->>'id'));
      end loop;
      if nops not between 1 and 9 then raise exception 'cada menu precisa ter de 1 a 9 opções'; end if;
      if length(txt || E'\n\n' || public.whatsapp_robo_lista_menu(n)) > 1000 then
        raise exception 'um menu ficou longo demais para uma mensagem (máx. 1000 caracteres)';
      end if;
    end if;

    if tipo = 'pergunta' then
      if coalesce(n->'dados'->>'variavel', '') !~ '^[a-z0-9_]{1,30}$' then raise exception 'toda pergunta precisa de um nome de variável'; end if;
      if coalesce(n->'dados'->>'campo_lead', '') not in ('', 'nome', 'email', 'tipo_evento', 'data_evento') then
        raise exception 'campo do cadastro inválido';
      end if;
    elsif tipo = 'condicao' then
      if coalesce(n->'dados'->>'regra', '') not in ('expediente', 'palavra', 'etapa', 'tem_agendamento') then
        raise exception 'condição sem regra';
      end if;
      if n->'dados'->>'regra' = 'palavra' and btrim(coalesce(n->'dados'->>'palavras', '')) = '' then
        raise exception 'condição de palavras sem palavras';
      end if;
      if length(coalesce(n->'dados'->>'palavras', '')) > 300 then raise exception 'palavras demais na condição'; end if;
      if n->'dados'->>'regra' = 'etapa' and not (coalesce(n->'dados'->>'etapa', '') = any (etapas)) then
        raise exception 'condição com etapa inválida';
      end if;
    elsif tipo = 'etapa' then
      if not (coalesce(n->'dados'->>'etapa', '') = any (etapas)) then raise exception 'bloco Mover no CRM com etapa inválida'; end if;
    end if;
  end loop;

  if inicios <> 1 then raise exception 'o fluxo precisa de exatamente um bloco Início'; end if;

  for l in select * from jsonb_array_elements(_fluxo->'ligacoes') loop
    if not ((l->>'de') || ':' || (l->>'saida')) = any (saidas) then raise exception 'ligação saindo de um ponto que não existe'; end if;
    if not (l->>'para' = any (ids)) then raise exception 'ligação para um bloco que não existe'; end if;
    if ((l->>'de') || ':' || (l->>'saida')) = any (usadas) then raise exception 'uma saída só pode ir para um bloco'; end if;
    usadas := usadas || ((l->>'de') || ':' || (l->>'saida'));
  end loop;
  if _modo = 'fluxo' and not ((inicio_id || ':proximo') = any (usadas)) then
    raise exception 'ligue o bloco Início ao primeiro passo do fluxo';
  end if;

  update public.whatsapp_robo_config
     set fluxo = _fluxo, modo = _modo, atualizado_em = now(), atualizado_por = auth.uid()
   where id = 1;
end $$;

revoke execute on function public.whatsapp_robo_sem_acento(text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_fluxo_no(jsonb, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_fluxo_proximo(jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_lista_menu(jsonb) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_render(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_data(text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_guardar_no_lead(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_fluxo_executar(public.whatsapp_conversas, public.whatsapp_robo_config, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_fluxo_responder(public.whatsapp_conversas, public.whatsapp_robo_config, public.whatsapp_mensagens) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_processar(public.whatsapp_mensagens) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_salvar_fluxo(jsonb, text) from public, anon;
grant execute on function public.whatsapp_robo_salvar_fluxo(jsonb, text) to authenticated;
