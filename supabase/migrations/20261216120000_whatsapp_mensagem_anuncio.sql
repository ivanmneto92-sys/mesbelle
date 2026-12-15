-- Cartão do anúncio/post do Meta (Clique para WhatsApp) que veio junto com a mensagem da cliente:
-- título, texto, miniatura, link e id do anúncio. O CRM mostra igual ao WhatsApp.
alter table public.whatsapp_mensagens
  add column if not exists anuncio jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'whatsapp_mensagens_anuncio_tamanho') then
    alter table public.whatsapp_mensagens
      add constraint whatsapp_mensagens_anuncio_tamanho
      check (anuncio is null or (jsonb_typeof(anuncio) = 'object' and octet_length(anuncio::text) <= 120000));
  end if;
end $$;

comment on column public.whatsapp_mensagens.anuncio is
  'Cartão do anúncio do Meta (origem, titulo, texto, link, midia, miniatura, imagem_url, id_anuncio, app, ctwa_clid) quando a cliente chegou por anúncio.';
