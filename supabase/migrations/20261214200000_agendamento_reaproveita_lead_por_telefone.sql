-- Agendamento com cliente digitada à mão volta a reaproveitar o cadastro pelo
-- telefone (um telefone = um cadastro).
--
-- A migration 20261119180000 fez criar_agendamento_com_lead procurar o lead
-- pelo telefone antes de criar outro. A 20261201140000 (CPF, endereço e dados
-- do evento) reescreveu a função a partir da versão antiga e perdeu essa
-- busca: desde então, agendar sem escolher a cliente na lista criava um lead
-- novo (ou dava erro de telefone repetido). Esta versão junta as duas: mesma
-- assinatura de 16 argumentos, com a busca pelo telefone de volta. Quando o
-- cadastro já existe, só completa campos que estiverem vazios nele.

create or replace function public.criar_agendamento_com_lead(
  p_tipo text,
  p_data_hora timestamptz,
  p_duracao_minutos integer,
  p_cliente_nome text,
  p_cliente_email text,
  p_cliente_telefone text,
  p_negocio_id uuid,
  p_lead_id uuid,
  p_reserva_id uuid,
  p_vestido_id uuid,
  p_funcionaria_id uuid,
  p_observacoes text,
  p_cpf text default null,
  p_endereco text default null,
  p_tipo_evento text default null,
  p_data_evento text default null
)
returns public.agendamentos
language plpgsql
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_lead_id uuid := p_lead_id;
  v_agendamento public.agendamentos;
begin
  if v_lead_id is null then
    v_lead_id := public.buscar_lead_por_telefone(p_cliente_telefone);

    if v_lead_id is not null then
      -- Cadastro já existe: não troca nada que ele já tem, só completa o vazio.
      update public.leads set
        email       = case when coalesce(email, '') = '' then coalesce(trim(p_cliente_email), '') else email end,
        cpf         = case when coalesce(cpf, '') = '' then coalesce(trim(p_cpf), '') else cpf end,
        endereco    = case when coalesce(endereco, '') = '' then coalesce(trim(p_endereco), '') else endereco end,
        tipo_evento = case when coalesce(tipo_evento, '') = '' then coalesce(p_tipo_evento, '') else tipo_evento end,
        data_evento = case when coalesce(data_evento, '') = '' then coalesce(p_data_evento, '') else data_evento end
      where id = v_lead_id;
    else
      begin
        insert into public.leads (nome, telefone, email, cpf, endereco, tipo_evento, data_evento, status_funil, criado_por, atendido_por)
        values (
          p_cliente_nome, coalesce(p_cliente_telefone, ''), coalesce(p_cliente_email, ''),
          coalesce(p_cpf, ''), coalesce(p_endereco, ''), coalesce(p_tipo_evento, ''), coalesce(p_data_evento, ''),
          'agendado', v_uid, v_uid
        )
        returning id into v_lead_id;
      exception when unique_violation then
        -- Outra pessoa cadastrou o mesmo telefone ao mesmo tempo.
        v_lead_id := public.buscar_lead_por_telefone(p_cliente_telefone);
        if v_lead_id is null then raise; end if;
      end;
    end if;
  end if;

  insert into public.agendamentos (
    tipo, data_hora, duracao_minutos, cliente_nome, cliente_email, cliente_telefone,
    negocio_id, lead_id, reserva_id, vestido_id, funcionaria_id, observacoes, criado_por
  ) values (
    p_tipo, p_data_hora, p_duracao_minutos, p_cliente_nome, p_cliente_email, p_cliente_telefone,
    p_negocio_id, v_lead_id, p_reserva_id, p_vestido_id, p_funcionaria_id, p_observacoes, v_uid
  )
  returning * into v_agendamento;

  return v_agendamento;
end;
$$;

revoke all on function public.criar_agendamento_com_lead(text, timestamptz, integer, text, text, text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.criar_agendamento_com_lead(text, timestamptz, integer, text, text, text, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text) to authenticated;
