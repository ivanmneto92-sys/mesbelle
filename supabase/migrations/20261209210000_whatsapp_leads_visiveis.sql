-- Lead ligado a uma conversa do WhatsApp (caixa de entrada compartilhada) é visível para todo atendente
-- (admin e vendedora): a conversa já é de todas, então o painel do cliente também precisa ser.
-- Política só de leitura e aditiva: não muda o que cada uma já via, nem quem pode editar/excluir.
create policy "Leads read via whatsapp" on public.leads
  for select to authenticated
  using (
    public.can_write_crm(auth.uid())
    and exists (select 1 from public.whatsapp_conversas c where c.lead_id = leads.id)
  );
