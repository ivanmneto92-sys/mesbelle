-- Apagar mensagens pelo CRM:
--  * "Apagar para todos": só mensagem da loja já entregue, até 48 h depois do envio (limite do WhatsApp).
--    O pedido entra na fila de saída (a campainha avisa o conector na hora) e o conector apaga no WhatsApp.
--  * "Apagar só no CRM": a mensagem some da conversa no CRM; o cliente continua vendo.
--  * Mensagem apagada no WhatsApp (pelo cliente ou pelo celular da loja): o conector avisa e o CRM mostra
--    "mensagem apagada" no lugar do conteúdo (o conteúdo fica guardado no banco, só não aparece).

alter table public.whatsapp_mensagens
  add column if not exists apagada_em timestamptz,
  add column if not exists apagada_por text check (apagada_por in ('loja', 'cliente')),
  add column if not exists apagar_status text check (apagar_status in ('pendente')),
  add column if not exists apagar_erro text,
  add column if not exists oculta_em timestamptz,
  add column if not exists oculta_por uuid;

-- Fila de saída: um item pode ser um pedido de apagar (apagar_mid = id da mensagem no WhatsApp), sem texto.
alter table public.whatsapp_saida
  add column if not exists apagar_mid text;
alter table public.whatsapp_saida drop constraint if exists whatsapp_saida_texto_check;
alter table public.whatsapp_saida add constraint whatsapp_saida_texto_check
  check (length(texto) <= 1000 and (length(texto) >= 1 or midia_path is not null or apagar_mid is not null));

create or replace function public.whatsapp_apagar(_mensagem_id bigint, _para_todos boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  m public.whatsapp_mensagens;
  c public.whatsapp_conversas;
  x public.whatsapp_web_conexao;
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  select * into m from public.whatsapp_mensagens where id = _mensagem_id;
  if not found then raise exception 'mensagem não encontrada'; end if;
  select * into c from public.whatsapp_conversas where id = m.conversa_id;

  if not coalesce(_para_todos, false) then
    update public.whatsapp_mensagens set oculta_em = now(), oculta_por = auth.uid() where id = m.id and oculta_em is null;
    return;
  end if;

  if m.autor <> 'loja' then raise exception 'só dá para apagar para todos uma mensagem enviada pela loja'; end if;
  if m.apagada_em is not null then raise exception 'esta mensagem já foi apagada'; end if;
  if m.apagar_status = 'pendente' then raise exception 'esta mensagem já está sendo apagada'; end if;
  if m.status_envio is not null or m.mid like 'crm-%' then raise exception 'a mensagem ainda não foi entregue ao WhatsApp'; end if;
  if m.enviada_em < now() - interval '48 hours' then
    raise exception 'o WhatsApp só deixa apagar para todos até 48 horas depois do envio';
  end if;

  select * into x from public.whatsapp_web_conexao where id = 1;
  if x.pausado then raise exception 'WhatsApp pausado pelo administrador'; end if;
  if x.conexao <> 'conectado' or x.ultimo_sinal is null or x.ultimo_sinal < now() - interval '3 minutes' then
    raise exception 'WhatsApp desconectado';
  end if;

  insert into public.whatsapp_saida (conversa_id, telefone, texto, criada_por, apagar_mid)
  values (c.id, c.telefone, '', auth.uid(), m.mid);
  update public.whatsapp_mensagens set apagar_status = 'pendente', apagar_erro = null where id = m.id;
end $$;
revoke all on function public.whatsapp_apagar(bigint, boolean) from public, anon;
grant execute on function public.whatsapp_apagar(bigint, boolean) to authenticated;
