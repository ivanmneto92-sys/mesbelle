-- "Campainha": quando o CRM coloca um envio na fila, o banco avisa o conector em tempo real (Supabase Realtime),
-- que busca o item na hora. O aviso não leva dado nenhum; o conteúdo continua indo só pela função whatsapp-sync.
-- O nome do canal tem um token aleatório que só a função whatsapp-sync e o gatilho conhecem (tabela sem acesso pelo site).
create table if not exists public.whatsapp_canal (
  id integer primary key default 1 check (id = 1),
  token text not null default replace(gen_random_uuid()::text, '-', '')
);
alter table public.whatsapp_canal enable row level security;  -- sem política: só service role / funções do banco
revoke all on public.whatsapp_canal from anon, authenticated;
insert into public.whatsapp_canal (id) values (1) on conflict (id) do nothing;

create or replace function public.whatsapp_avisar_saida()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  -- Falha no aviso nunca pode impedir o envio: o conector também consulta a fila por conta própria.
  begin
    perform realtime.send(
      jsonb_build_object('id', new.id), 'saida',
      'wa-' || (select token from public.whatsapp_canal where id = 1), false
    );
  exception when others then
    null;
  end;
  return new;
end;
$$;
revoke all on function public.whatsapp_avisar_saida() from public, anon, authenticated;

drop trigger if exists trg_whatsapp_avisar_saida on public.whatsapp_saida;
create trigger trg_whatsapp_avisar_saida
  after insert on public.whatsapp_saida
  for each row execute function public.whatsapp_avisar_saida();
