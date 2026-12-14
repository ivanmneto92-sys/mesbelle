-- CRM de atendimento com 12 etapas (substitui o Kanban da Agenda e o antigo Funil de Captação).
--
-- O cartão é a CLIENTE (leads.status_funil) e anda por:
--   novo_lead → primeiro_contato → segundo_contato → em_atendimento → nao_respondido
--   → chamada_finalizada → agendado → compareceu_alugou → compareceu_nao_alugou
--   → reagendada → cancelada → contrato_assinado
--
-- Sincronização:
--   * agendamento de visita/prova criado ou com status mudado (Agenda) → leva a cliente para a mesma etapa;
--   * cliente arrastada no CRM para uma etapa de agenda → atualiza o agendamento de visita/prova mais recente;
--   * contrato assinado (fechar_venda) → contrato_assinado;
--   * primeira mensagem de número novo no WhatsApp → lead em novo_lead (edge function whatsapp-sync).

-- 1. Etapas que deixaram de existir.
update public.leads set status_funil = 'agendado'       where status_funil = 'prova_agendada';
update public.leads set status_funil = 'nao_respondido' where status_funil = 'no_show';

-- Quem já tem contrato assinado vai direto para a última etapa.
update public.leads l set status_funil = 'contrato_assinado'
 where l.status_funil = 'compareceu_alugou'
   and exists (select 1 from public.contratos c where c.lead_id = l.id and c.status_assinatura = 'assinado');

-- 2. Agenda → CRM.
create or replace function public.fn_agendamento_move_lead()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Retirada, ajuste e devolução são pós-venda: não mexem no funil.
  if new.lead_id is null or new.tipo not in ('visita', 'prova') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  update public.leads
     set status_funil = new.status
   where id = new.lead_id
     and status_funil is distinct from new.status
     and status_funil <> 'contrato_assinado'; -- contrato assinado não volta atrás
  return new;
end;
$$;
revoke all on function public.fn_agendamento_move_lead() from public, anon, authenticated;

drop trigger if exists trg_agendamento_move_lead on public.agendamentos;
create trigger trg_agendamento_move_lead
  after insert or update of status on public.agendamentos
  for each row execute function public.fn_agendamento_move_lead();

-- 3. CRM → Agenda. Só reage a quem mexeu no lead direto (pg_trigger_depth() = 1):
--    a mudança que veio do trigger acima ou de fechar_venda não volta para a Agenda.
create or replace function public.fn_lead_move_agendamento()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1
     or new.status_funil is not distinct from old.status_funil
     or new.status_funil not in ('agendado', 'compareceu_alugou', 'compareceu_nao_alugou', 'reagendada', 'cancelada') then
    return new;
  end if;
  update public.agendamentos a
     set status = new.status_funil
   where a.id = (
           select x.id from public.agendamentos x
            where x.lead_id = new.id and x.tipo in ('visita', 'prova')
            order by x.data_hora desc
            limit 1
         )
     and a.status is distinct from new.status_funil;
  return new;
end;
$$;
revoke all on function public.fn_lead_move_agendamento() from public, anon, authenticated;

drop trigger if exists trg_lead_move_agendamento on public.leads;
create trigger trg_lead_move_agendamento
  after update of status_funil on public.leads
  for each row execute function public.fn_lead_move_agendamento();

-- 4. Contrato assinado → última etapa (antes ia para compareceu_alugou).
create or replace function public.fechar_venda(p_negocio_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n public.negocios;
begin
  select * into v_n from public.negocios where id = p_negocio_id for update;
  if not found then
    return;
  end if;
  if v_n.status_negociacao = 'aprovado' then
    return; -- já fechada (inclui vendas antigas, aprovadas antes desta regra)
  end if;
  if v_n.status_negociacao not in ('aguardando_assinatura', 'aberto') then
    raise exception 'Esta venda está "%" e não pode mais ser fechada. Gere uma nova venda.', v_n.status_negociacao;
  end if;

  -- 1. Aprova o negócio → triggers de financeiro/comissão e de Produção.
  update public.negocios
     set status_negociacao = 'aprovado', aprovado_em = now(), reserva_expira_em = null
   where id = p_negocio_id;

  -- 2. Pré-reserva vira reserva → triggers de retirada/devolução e jornada.
  update public.reservas_agenda
     set status_reserva = 'aluguel'
   where negocio_id = p_negocio_id and status_reserva = 'pre_reserva';

  -- 3. Peça do acervo marcada como alugada (no Primeiro Aluguel ela segue em
  --    produção até a Entrega Final).
  if coalesce(v_n.tipo_negocio, 'aluguel') <> 'primeiro_aluguel' then
    update public.vestidos set status = 'alugado'
     where id in (select vestido_id from public.reservas_agenda where negocio_id = p_negocio_id);
  end if;

  -- 4. Entrega na Logística, uma por peça.
  insert into public.alugueis_logistica (vestido_nome, cliente_nome, cliente_telefone, endereco_entrega, data_saida, data_retorno)
  select coalesce(v.nome, v_n.vestido_nome, 'Vestido'), v_n.cliente_nome,
         coalesce(nullif(v_n.cliente_telefone, ''), l.telefone, ''), coalesce(l.endereco, ''),
         r.data_inicio, r.data_fim
    from public.reservas_agenda r
    left join public.vestidos v on v.id = r.vestido_id
    left join public.leads l on l.id = v_n.cliente_id
   where r.negocio_id = p_negocio_id;

  -- 5. Cliente avança no funil: contrato assinado é a última etapa do CRM.
  update public.leads
     set enviado_comercial = true, status_funil = 'contrato_assinado'
   where id = v_n.cliente_id;
end;
$$;
revoke all on function public.fechar_venda(uuid) from public, anon, authenticated;

-- 5. Mesclar duplicados: ordem das etapas novas (fica a mais avançada).
create or replace function public.mesclar_leads(p_manter uuid, p_remover uuid, p_dados jsonb default '{}'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_m public.leads;
  v_r public.leads;
  v_rank_m int;
  v_rank_r int;
  v_status text;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Só um admin pode mesclar cadastros' using errcode = '42501';
  end if;
  if p_manter = p_remover then
    raise exception 'Escolha dois cadastros diferentes';
  end if;

  select * into v_m from public.leads where id = p_manter for update;
  if not found then raise exception 'Cadastro a manter não encontrado'; end if;
  select * into v_r from public.leads where id = p_remover for update;
  if not found then raise exception 'Cadastro a remover não encontrado'; end if;

  if p_dados ? 'nome' and coalesce(trim(p_dados->>'nome'), '') = '' then
    raise exception 'O nome não pode ficar vazio';
  end if;

  insert into backup.leads_mesclagem (lead_id, mantido_id, papel, dados) values
    (v_r.id, v_m.id, 'removido', to_jsonb(v_r)),
    (v_m.id, v_m.id, 'mantido_antes', to_jsonb(v_m));

  -- Vínculos passam para o cadastro mantido.
  update public.agendamentos set lead_id = p_manter where lead_id = p_remover;
  update public.negocios set cliente_id = p_manter where cliente_id = p_remover;
  update public.contratos set lead_id = p_manter where lead_id = p_remover;
  update public.transacoes_financeiras set lead_id = p_manter where lead_id = p_remover;

  insert into backup.medidas_mesclagem (lead_id, mantido_id, dados)
  select md.lead_id, p_manter, to_jsonb(md) from public.medidas md where md.lead_id = p_remover;
  if not exists (select 1 from public.medidas where lead_id = p_manter) then
    update public.medidas set lead_id = p_manter where lead_id = p_remover;
  end if;

  -- Status do funil: fica o mais avançado dos dois.
  select coalesce(max(o.rank) filter (where o.status = v_m.status_funil), 0),
         coalesce(max(o.rank) filter (where o.status = v_r.status_funil), 0)
    into v_rank_m, v_rank_r
    from (values ('cancelada', 0), ('nao_respondido', 0), ('chamada_finalizada', 0),
                 ('novo_lead', 1), ('primeiro_contato', 2), ('segundo_contato', 3), ('em_atendimento', 4),
                 ('agendado', 5), ('reagendada', 5), ('compareceu_nao_alugou', 6),
                 ('compareceu_alugou', 7), ('contrato_assinado', 8)) as o(status, rank);
  v_status := case when v_rank_r > v_rank_m then v_r.status_funil else v_m.status_funil end;

  -- Apaga o duplicado antes de atualizar o mantido, para que o telefone /
  -- e-mail / CPF dele possam ir para o mantido sem bater no índice único.
  delete from public.leads where id = p_remover;

  update public.leads set
    nome = case when p_dados ? 'nome' then trim(p_dados->>'nome') else v_m.nome end,
    telefone = case when p_dados ? 'telefone' then coalesce(trim(p_dados->>'telefone'), '') else v_m.telefone end,
    email = case when p_dados ? 'email' then coalesce(trim(p_dados->>'email'), '') else v_m.email end,
    cpf = case when p_dados ? 'cpf' then coalesce(trim(p_dados->>'cpf'), '') else v_m.cpf end,
    endereco = case when p_dados ? 'endereco' then coalesce(p_dados->>'endereco', '') else v_m.endereco end,
    tipo_evento = case when p_dados ? 'tipo_evento' then coalesce(p_dados->>'tipo_evento', '') else v_m.tipo_evento end,
    data_evento = case when p_dados ? 'data_evento' then coalesce(p_dados->>'data_evento', '') else v_m.data_evento end,
    vendedor_responsavel = case when p_dados ? 'vendedor_responsavel' then coalesce(p_dados->>'vendedor_responsavel', '') else v_m.vendedor_responsavel end,
    prova_data = coalesce(v_m.prova_data, v_r.prova_data),
    prova_hora = coalesce(v_m.prova_hora, v_r.prova_hora),
    enviado_comercial = v_m.enviado_comercial or v_r.enviado_comercial,
    status_funil = v_status,
    criado_por = coalesce(v_m.criado_por, v_r.criado_por),
    atendido_por = coalesce(v_m.atendido_por, v_r.atendido_por),
    notas_internas = trim(both E'\n' from concat_ws(E'\n',
      nullif(v_m.notas_internas, ''),
      nullif(v_r.notas_internas, ''),
      'Mesclado em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
        || ' com o cadastro "' || v_r.nome || '"'
        || case when v_r.telefone <> '' then ' (' || v_r.telefone || ')' else '' end || '.'))
  where id = p_manter;

  return p_manter;
end;
$$;
revoke all on function public.mesclar_leads(uuid, uuid, jsonb) from public, anon;
grant execute on function public.mesclar_leads(uuid, uuid, jsonb) to authenticated;

-- 6. Dono do lead = primeira atendente que responder a conversa pelo CRM.
--    Vale para lead ainda sem dono (sem criado_por e sem atendido_por), como os que
--    nascem sozinhos pelo WhatsApp. Robô (criada_por nulo) e "apagar mensagem" não contam.
create or replace function public.fn_whatsapp_resposta_define_dono()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.criada_por is null or new.apagar_mid is not null then
    return new;
  end if;
  update public.leads l
     set atendido_por = new.criada_por
    from public.whatsapp_conversas c
   where c.id = new.conversa_id
     and l.id = c.lead_id
     and l.atendido_por is null
     and l.criado_por is null;
  return new;
end;
$$;
revoke all on function public.fn_whatsapp_resposta_define_dono() from public, anon, authenticated;

drop trigger if exists trg_whatsapp_resposta_define_dono on public.whatsapp_saida;
create trigger trg_whatsapp_resposta_define_dono
  after insert on public.whatsapp_saida
  for each row execute function public.fn_whatsapp_resposta_define_dono();
