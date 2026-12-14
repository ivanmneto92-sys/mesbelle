-- Modelos de fluxo do Robô de Atendimento: o admin cria, edita, duplica e exclui fluxos
-- (Comercial › Robô de Atendimento › Fluxo em nós) e escolhe qual o robô usa.
--
-- O robô continua lendo o fluxo de whatsapp_robo_config.fluxo; "usar este modelo" copia o desenho
-- do modelo para lá (e salvar o modelo que está em uso atualiza a cópia). Assim o robô não depende
-- desta tabela para responder.
--
-- A validação do fluxo saiu de whatsapp_robo_salvar_fluxo para whatsapp_robo_validar_fluxo,
-- usada pelos dois. Depende da migration 20261215120000_whatsapp_robo_fluxo.sql.

create or replace function public.whatsapp_robo_validar_fluxo(_fluxo jsonb, _exigir_inicio_ligado boolean)
returns void language plpgsql stable set search_path = public as $$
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
  if _exigir_inicio_ligado and not ((inicio_id || ':proximo') = any (usadas)) then
    raise exception 'ligue o bloco Início ao primeiro passo do fluxo';
  end if;

end $$;

create or replace function public.whatsapp_robo_salvar_fluxo(_fluxo jsonb, _modo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if _modo not in ('menu', 'fluxo') then raise exception 'modo inválido'; end if;
  perform public.whatsapp_robo_validar_fluxo(_fluxo, _modo = 'fluxo');
  update public.whatsapp_robo_config
     set fluxo = _fluxo, modo = _modo, atualizado_em = now(), atualizado_por = auth.uid()
   where id = 1;
end $$;

-- ── Modelos ─────────────────────────────────────────────────────────────────
create table if not exists public.whatsapp_robo_modelos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 60),
  fluxo jsonb not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table public.whatsapp_robo_modelos enable row level security;
revoke all on public.whatsapp_robo_modelos from anon, authenticated;  -- só pelas RPCs abaixo (admin)

alter table public.whatsapp_robo_config
  add column if not exists modelo_ativo uuid references public.whatsapp_robo_modelos(id) on delete set null;

-- O fluxo que já estava salvo vira o primeiro modelo (e o que está em uso).
do $$
declare novo uuid;
begin
  if not exists (select 1 from public.whatsapp_robo_modelos)
     and jsonb_array_length(coalesce((select fluxo->'nos' from public.whatsapp_robo_config where id = 1), '[]'::jsonb)) > 0 then
    insert into public.whatsapp_robo_modelos (nome, fluxo)
    select 'Fluxo principal', fluxo from public.whatsapp_robo_config where id = 1
    returning id into novo;
    update public.whatsapp_robo_config set modelo_ativo = novo where id = 1;
  end if;
end $$;

create or replace function public.whatsapp_robo_modelos_listar()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'fluxo', m.fluxo, 'atualizado_em', m.atualizado_em)
                     order by m.criado_em)
      from public.whatsapp_robo_modelos m), '[]'::jsonb);
end $$;

-- Cria (_id nulo) ou atualiza um modelo. Se for o modelo em uso pelo robô, atualiza o fluxo do robô também.
create or replace function public.whatsapp_robo_modelo_salvar(_id uuid, _nome text, _fluxo jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  cfg public.whatsapp_robo_config;
  v_id uuid := _id;
  n text := btrim(coalesce(_nome, ''));
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if length(n) not between 1 and 60 then raise exception 'o nome do modelo deve ter de 1 a 60 caracteres'; end if;
  select * into cfg from public.whatsapp_robo_config where id = 1;
  perform public.whatsapp_robo_validar_fluxo(_fluxo, v_id is not null and v_id = cfg.modelo_ativo and cfg.modo = 'fluxo');
  if (select count(*) from public.whatsapp_robo_modelos) >= 30 and v_id is null then
    raise exception 'no máximo 30 modelos: exclua algum antes de criar outro';
  end if;

  if v_id is null then
    insert into public.whatsapp_robo_modelos (nome, fluxo, atualizado_por) values (n, _fluxo, auth.uid()) returning id into v_id;
  else
    update public.whatsapp_robo_modelos set nome = n, fluxo = _fluxo, atualizado_em = now(), atualizado_por = auth.uid()
     where id = v_id;
    if not found then raise exception 'modelo não encontrado'; end if;
    if v_id = cfg.modelo_ativo then
      update public.whatsapp_robo_config set fluxo = _fluxo, atualizado_em = now(), atualizado_por = auth.uid() where id = 1;
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.whatsapp_robo_modelo_excluir(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if exists (select 1 from public.whatsapp_robo_config where id = 1 and modelo_ativo = _id and modo = 'fluxo') then
    raise exception 'este é o modelo que o robô está usando: escolha outro (ou o menu simples) antes de excluir';
  end if;
  delete from public.whatsapp_robo_modelos where id = _id;
end $$;

-- Robô passa a usar este modelo (_id) ou volta para o menu simples (_id nulo).
create or replace function public.whatsapp_robo_modelo_usar(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.whatsapp_robo_modelos;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'só administrador'; end if;
  if _id is null then
    update public.whatsapp_robo_config set modo = 'menu', atualizado_em = now(), atualizado_por = auth.uid() where id = 1;
    return;
  end if;
  select * into m from public.whatsapp_robo_modelos where id = _id;
  if not found then raise exception 'modelo não encontrado'; end if;
  perform public.whatsapp_robo_validar_fluxo(m.fluxo, true);
  update public.whatsapp_robo_config
     set fluxo = m.fluxo, modo = 'fluxo', modelo_ativo = m.id, atualizado_em = now(), atualizado_por = auth.uid()
   where id = 1;
end $$;

revoke execute on function public.whatsapp_robo_validar_fluxo(jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.whatsapp_robo_modelos_listar() from public, anon;
revoke execute on function public.whatsapp_robo_modelo_salvar(uuid, text, jsonb) from public, anon;
revoke execute on function public.whatsapp_robo_modelo_excluir(uuid) from public, anon;
revoke execute on function public.whatsapp_robo_modelo_usar(uuid) from public, anon;
grant execute on function public.whatsapp_robo_modelos_listar(), public.whatsapp_robo_modelo_salvar(uuid, text, jsonb),
  public.whatsapp_robo_modelo_excluir(uuid), public.whatsapp_robo_modelo_usar(uuid) to authenticated;
