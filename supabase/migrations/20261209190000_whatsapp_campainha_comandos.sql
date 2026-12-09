-- A campainha também toca para comandos do CRM (desconectar, pausar, pedir código de pareamento, modo, números liberados):
-- o conector confere o sinal na hora em vez de esperar o próximo ciclo de 30 s.
create or replace function public.whatsapp_avisar_sinal()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  begin
    perform realtime.send('{}'::jsonb, 'sinal', 'wa-' || (select token from public.whatsapp_canal where id = 1), false);
  exception when others then
    null; -- o conector também confere o sinal por conta própria
  end;
  return coalesce(new, old);
end;
$$;
revoke all on function public.whatsapp_avisar_sinal() from public, anon, authenticated;

drop trigger if exists trg_whatsapp_avisar_sinal on public.whatsapp_web_conexao;
create trigger trg_whatsapp_avisar_sinal
  after update of comando, pausado, pareamento_telefone, modo_gravacao on public.whatsapp_web_conexao
  for each row execute function public.whatsapp_avisar_sinal();

drop trigger if exists trg_whatsapp_avisar_sinal_lib on public.whatsapp_liberados;
create trigger trg_whatsapp_avisar_sinal_lib
  after insert or delete on public.whatsapp_liberados
  for each row execute function public.whatsapp_avisar_sinal();
