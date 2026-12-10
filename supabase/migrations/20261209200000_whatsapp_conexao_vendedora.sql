-- Conectar/desconectar o WhatsApp da loja: além do admin, a vendedora (quem escaneia o QR).
-- Liberados/modo/pausa continuam só admin (não há mais botão no site).

create or replace function public.whatsapp_aceitar_risco()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  update public.whatsapp_web_conexao set aceite_risco_em = now() where id = 1;
end $$;

create or replace function public.whatsapp_pedir_conexao(_telefone text)
returns void language plpgsql security definer set search_path = public as $$
declare tel text := regexp_replace(coalesce(_telefone, ''), '\D', '', 'g');
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  if (select aceite_risco_em from public.whatsapp_web_conexao where id = 1) is null then
    raise exception 'aceite o aviso de risco antes de conectar';
  end if;
  if length(tel) in (10, 11) then tel := '55' || tel; end if;
  if length(tel) not in (12, 13) then raise exception 'telefone inválido'; end if;
  update public.whatsapp_web_conexao
     set pareamento_telefone = tel, codigo_pareamento = null, codigo_em = null
   where id = 1;
end $$;

create or replace function public.whatsapp_desconectar()
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  update public.whatsapp_web_conexao set comando = 'desconectar' where id = 1;
end $$;

create or replace function public.get_whatsapp_pareamento()
returns table (qr text, codigo text)
language sql stable security definer set search_path = public as $$
  select
    case when qr_em > now() - interval '60 seconds' then qr end,
    case when codigo_em > now() - interval '3 minutes' then codigo_pareamento end
  from public.whatsapp_web_conexao
  where id = 1 and public.can_write_crm(auth.uid())
$$;
