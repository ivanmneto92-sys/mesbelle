-- Link público do contrato (/assinar/<token>): menos dado pessoal exposto.
-- Antes: depois de assinado, o link valia para sempre e mostrava CPF completo + assinatura. Quem recebesse o
-- e-mail encaminhado (ou achasse o link) via tudo.
-- Agora:
--   * contrato assinado: o link vale por 30 dias depois da assinatura;
--   * o CPF sai mascarado (***.456.789-**), no campo e dentro do texto do contrato.
-- A equipe continua vendo o contrato completo no CRM (essa função é só a do link público).

create or replace function public.mascarar_cpf(_cpf text)
returns text
language sql immutable set search_path = public
as $$
  select case
    when length(regexp_replace(coalesce(_cpf, ''), '\D', '', 'g')) = 11 then
      '***.' || substr(regexp_replace(_cpf, '\D', '', 'g'), 4, 3) || '.' ||
               substr(regexp_replace(_cpf, '\D', '', 'g'), 7, 3) || '-**'
    when coalesce(_cpf, '') = '' then ''
    else '***'
  end;
$$;

create or replace function public.get_contrato_by_token(_token uuid)
returns table(id uuid, numero text, nome_cliente text, cpf_cliente text, data_evento text, valor_total numeric,
              termos_texto text, status_assinatura text, assinatura_base64 text, data_assinatura timestamptz,
              token_expires_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select c.id, c.numero, c.nome_cliente,
         public.mascarar_cpf(c.cpf_cliente),
         c.data_evento, c.valor_total,
         -- o texto (contratoTemplate.ts) traz a linha "CPF: <cpf da cliente>"; por garantia, qualquer outro CPF
         -- formatado no texto também sai coberto (o CNPJ da loja tem outro formato e não é afetado)
         regexp_replace(
           regexp_replace(c.termos_texto, 'CPF: [^\n]*', 'CPF: ' || public.mascarar_cpf(c.cpf_cliente), 'g'),
           '\d{3}\.\d{3}\.\d{3}-\d{2}', '***.***.***-**', 'g'),
         c.status_assinatura, c.assinatura_base64, c.data_assinatura, c.token_expires_at
    from public.contratos c
   where c.signing_token = _token
     and (
       (c.status_assinatura = 'assinado' and c.data_assinatura > now() - interval '30 days')
       or (c.status_assinatura <> 'assinado' and (c.token_expires_at is null or c.token_expires_at > now()))
     )
   limit 1
$$;
