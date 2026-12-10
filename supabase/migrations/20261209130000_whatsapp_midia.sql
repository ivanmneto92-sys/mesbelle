-- WhatsApp no CRM, fase 2: imagens, vídeos, áudios, PDFs, planilhas e outros arquivos.
-- Arquivos ficam no bucket privado "whatsapp-midia" (pasta = id da conversa), então quem enxerga a
-- conversa (RLS) enxerga o arquivo. O conector não tem chave do banco: sobe/baixa por URLs
-- temporárias entregues pela função whatsapp-sync.

alter table public.whatsapp_mensagens
  add column if not exists midia_tipo text check (midia_tipo in ('imagem', 'video', 'audio', 'documento', 'figurinha', 'outro')),
  add column if not exists midia_path text,        -- null = arquivo indisponível (grande demais, local, contato…): "veja no WhatsApp"
  add column if not exists midia_nome text,
  add column if not exists midia_mime text,
  add column if not exists midia_tamanho integer;

alter table public.whatsapp_saida
  add column if not exists midia_path text,
  add column if not exists midia_nome text,
  add column if not exists midia_mime text,
  add column if not exists midia_tamanho integer;

-- Com arquivo, o texto vira legenda (pode ser vazio).
alter table public.whatsapp_saida drop constraint if exists whatsapp_saida_texto_check;
alter table public.whatsapp_saida add constraint whatsapp_saida_texto_check
  check (length(texto) <= 1000 and (length(texto) >= 1 or midia_path is not null));

-- Bucket privado, 20 MB por arquivo. Recebidos de tipo desconhecido são gravados como
-- application/octet-stream (o navegador baixa em vez de abrir); HTML/SVG nunca entram.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('whatsapp-midia', 'whatsapp-midia', false, 20971520, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/3gpp',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr',
  'application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv', 'text/plain', 'application/zip', 'application/octet-stream'
])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "WhatsApp midia leitura" on storage.objects;
create policy "WhatsApp midia leitura" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'whatsapp-midia'
    and exists (select 1 from public.whatsapp_conversas c where c.id::text = (storage.foldername(name))[1])
  );

drop policy if exists "WhatsApp midia envio" on storage.objects;
create policy "WhatsApp midia envio" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'whatsapp-midia'
    and public.can_write_crm(auth.uid())
    and exists (select 1 from public.whatsapp_conversas c where c.id::text = (storage.foldername(name))[1])
  );

-- Enviar texto ou arquivo (o arquivo já foi enviado pelo site ao bucket). Só entra na fila.
drop function if exists public.whatsapp_enviar(uuid, text);
create or replace function public.whatsapp_enviar(
  _conversa_id uuid, _texto text,
  _midia_path text default null, _midia_nome text default null,
  _midia_mime text default null, _midia_tamanho integer default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  c public.whatsapp_conversas;
  x public.whatsapp_web_conexao;
  texto text := btrim(coalesce(_texto, ''));
  nome text := nullif(btrim(coalesce(_midia_nome, '')), '');
  id_saida bigint;
  mimes constant text[] := array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime',
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/csv', 'text/plain', 'application/zip'];
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  if length(texto) > 1000 then raise exception 'texto deve ter até 1000 caracteres'; end if;
  if _midia_path is null and length(texto) < 1 then raise exception 'texto deve ter de 1 a 1000 caracteres'; end if;

  select * into c from public.whatsapp_conversas where id = _conversa_id;
  if not found then raise exception 'conversa não encontrada'; end if;
  if not public.has_role(auth.uid(), 'admin') then
    if c.lead_id is null or not exists (select 1 from public.leads l where l.id = c.lead_id) then
      raise exception 'sem acesso a esta conversa';
    end if;
  end if;

  if _midia_path is not null then
    if _midia_path not like c.id::text || '/%' then raise exception 'arquivo não pertence a esta conversa'; end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'whatsapp-midia' and o.name = _midia_path) then
      raise exception 'arquivo não encontrado';
    end if;
    if _midia_mime is null or not (_midia_mime = any (mimes)) then raise exception 'tipo de arquivo não permitido'; end if;
    if coalesce(_midia_tamanho, 0) < 1 or _midia_tamanho > 20971520 then raise exception 'arquivo deve ter até 20 MB'; end if;
    if nome is null or length(nome) > 150 then raise exception 'nome do arquivo inválido'; end if;
  end if;

  select * into x from public.whatsapp_web_conexao where id = 1;
  if x.pausado then raise exception 'WhatsApp pausado pelo administrador'; end if;
  if x.modo_gravacao = 'liberados'
     and not exists (select 1 from public.whatsapp_liberados where chave = c.chave) then
    raise exception 'este número não está liberado para o CRM';
  end if;
  if x.conexao <> 'conectado' or x.ultimo_sinal is null or x.ultimo_sinal < now() - interval '3 minutes' then
    raise exception 'WhatsApp desconectado';
  end if;
  if (select count(*) from public.whatsapp_saida
        where status in ('pendente', 'enviando')) >= 3 then
    raise exception 'aguarde: já há mensagens na fila';
  end if;
  if (select count(*) from public.whatsapp_saida
        where status in ('pendente', 'enviando', 'enviada')
          and (criada_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
     ) >= x.limite_dia then
    raise exception 'limite diário de envios atingido';
  end if;

  insert into public.whatsapp_saida (conversa_id, telefone, texto, criada_por, midia_path, midia_nome, midia_mime, midia_tamanho)
  values (c.id, c.telefone, texto, auth.uid(), _midia_path, nome, _midia_mime, _midia_tamanho)
  returning id into id_saida;
  return id_saida;
end $$;

revoke execute on function public.whatsapp_enviar(uuid, text, text, text, text, integer) from public, anon;
grant execute on function public.whatsapp_enviar(uuid, text, text, text, text, integer) to authenticated;
