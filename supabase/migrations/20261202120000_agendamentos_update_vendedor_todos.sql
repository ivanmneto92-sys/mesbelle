-- Vendedoras já enxergam TODOS os agendamentos (policy de SELECT), mas só
-- conseguiam alterar os que criaram ou que são delas. Agendamentos antigos
-- (criado_por e funcionaria_id nulos) ficavam impossíveis de reagendar: o
-- UPDATE afetava 0 linhas, sem erro, e a data não mudava.
drop policy if exists funcionario_agendamentos_update on public.agendamentos;
create policy funcionario_agendamentos_update on public.agendamentos
  for update to authenticated
  using (has_role(auth.uid(), 'vendedor'::app_role))
  with check (has_role(auth.uid(), 'vendedor'::app_role));
