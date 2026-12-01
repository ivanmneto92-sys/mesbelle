-- Ao criar um agendamento com cliente novo (sem lead selecionado), o lead
-- criado junto agora recebe também CPF, endereço, tipo e data do evento — os
-- mesmos dados do cadastro de lead. Parâmetros novos têm default null, então
-- chamadas antigas (12 argumentos) continuam funcionando. A assinatura antiga
-- é removida para não ficar uma sobrecarga ambígua no PostgREST.
drop function if exists public.criar_agendamento_com_lead(text, timestamptz, integer, text, text, text, uuid, uuid, uuid, uuid, uuid, text);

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
    insert into public.leads (nome, telefone, email, cpf, endereco, tipo_evento, data_evento, status_funil, criado_por, atendido_por)
    values (
      p_cliente_nome, coalesce(p_cliente_telefone, ''), coalesce(p_cliente_email, ''),
      coalesce(p_cpf, ''), coalesce(p_endereco, ''), coalesce(p_tipo_evento, ''), coalesce(p_data_evento, ''),
      'agendado', v_uid, v_uid
    )
    returning id into v_lead_id;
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
