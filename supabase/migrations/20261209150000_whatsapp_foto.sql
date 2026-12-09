-- Foto de perfil do contato (guardada no bucket whatsapp-midia, na pasta da conversa).
-- foto_em = quando o conector tentou buscar (mesmo sem foto, para não insistir); foto_path = arquivo, ou null se o contato não tem/oculta a foto.
alter table public.whatsapp_conversas
  add column if not exists foto_path text,
  add column if not exists foto_em timestamptz;
