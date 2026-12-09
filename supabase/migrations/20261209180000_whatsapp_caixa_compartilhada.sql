-- Um único número de WhatsApp para a loja, visto por todos que atendem (admin e vendedor):
--  * qualquer conversa aparece para quem pode usar o CRM (antes: vendedor só via conversa de lead dele);
--  * lead novo NÃO é mais criado sozinho: a conversa aparece e o atendente cria o lead dali (função whatsapp-sync atualizada);
--  * RPC para ligar uma conversa ao lead recém-criado.
-- (create or replace mantém as permissões de execução já concedidas)

drop policy if exists "Conversas leitura" on public.whatsapp_conversas;
create policy "Conversas leitura" on public.whatsapp_conversas
  for select to authenticated
  using (public.can_write_crm(auth.uid()));

-- Enviar (texto ou arquivo): a mesma função de antes, sem a trava "só conversa de lead visível".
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
  tipo_midia text;
  resumo text;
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
  -- caixa de entrada compartilhada: quem pode usar o CRM (admin e vendedor) atende qualquer conversa do número da loja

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

  -- Linha provisória: aparece na conversa já, com "enviando…". O conector a confirma (ou marca falha).
  tipo_midia := case
    when _midia_path is null then null
    when _midia_mime like 'image/%' then 'imagem'
    when _midia_mime like 'video/%' then 'video'
    else 'documento' end;
  insert into public.whatsapp_mensagens (
    conversa_id, mid, autor, tipo, texto, enviada_em, enviada_por, status_envio,
    midia_tipo, midia_path, midia_nome, midia_mime, midia_tamanho)
  values (
    c.id, 'crm-' || id_saida, 'loja', case when _midia_path is null then 'texto' else 'midia' end, texto, now(), auth.uid(), 'enviando',
    tipo_midia, _midia_path, nome, _midia_mime, _midia_tamanho);

  resumo := case tipo_midia
    when 'imagem' then '📷 Foto' when 'video' then '🎥 Vídeo' when 'documento' then '📄 ' || nome else texto end;
  if tipo_midia is not null and texto <> '' then resumo := resumo || ': ' || texto; end if;
  update public.whatsapp_conversas
     set ultima_msg_em = now(), ultima_msg_resumo = left(resumo, 120), ultimo_autor = 'loja', nao_lidas = 0
   where id = c.id;

  return id_saida;
end $$;

-- Marcar como lida: qualquer atendente.
create or replace function public.whatsapp_marcar_lida(_conversa_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  update public.whatsapp_conversas set nao_lidas = 0 where id = _conversa_id and nao_lidas <> 0;
end $$;

-- Liga a conversa a um lead (o atendente acabou de criar o lead a partir dela).
create or replace function public.whatsapp_vincular_lead(_conversa_id uuid, _lead_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  l public.leads;
begin
  if not public.can_write_crm(auth.uid()) then raise exception 'sem permissão'; end if;
  select * into l from public.leads where id = _lead_id;
  if not found then raise exception 'lead não encontrado'; end if;
  if not public.has_role(auth.uid(), 'admin') and not (
       l.criado_por = auth.uid() or l.atendido_por = auth.uid() or (l.criado_por is null and l.atendido_por is null)) then
    raise exception 'sem acesso a este lead';
  end if;
  update public.whatsapp_conversas set lead_id = _lead_id where id = _conversa_id and lead_id is null;
  if not found then raise exception 'conversa não encontrada ou já ligada a um cliente'; end if;
end $$;
revoke all on function public.whatsapp_vincular_lead(uuid, uuid) from public, anon;
grant execute on function public.whatsapp_vincular_lead(uuid, uuid) to authenticated;
