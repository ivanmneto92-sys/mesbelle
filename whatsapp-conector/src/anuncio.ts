// Mensagem que chega por anúncio (Clique para WhatsApp do Meta) ou por post do Instagram/Facebook:
// o WhatsApp manda junto o "cartão" do anúncio (título, texto, imagem e link) em contextInfo.externalAdReply.
// Aqui só lemos esses dados para o CRM mostrar o cartão igual ao WhatsApp.

export interface Anuncio {
  /** "ad" (anúncio pago), "post" (publicação) ou outro valor que o WhatsApp mandar */
  origem: string | null;
  titulo: string | null;
  texto: string | null;
  /** link do anúncio/post (ex.: fb.me/…, instagram.com/p/…) */
  link: string | null;
  midia: "imagem" | "video" | null;
  /** miniatura em data:image/jpeg;base64 (vem junto na mensagem, não expira) */
  miniatura: string | null;
  /** imagem grande no CDN do Meta (pode expirar depois de alguns dias) */
  imagem_url: string | null;
  id_anuncio: string | null;
  /** app de onde veio (instagram, facebook…) */
  app: string | null;
  /** id do clique no anúncio (serve para medir conversão no Meta) */
  ctwa_clid: string | null;
}

/** Tamanho máximo da miniatura guardada junto com a mensagem. */
export const MINIATURA_MAX_BYTES = 60_000;

type ExternalAdReply = {
  title?: string | null; body?: string | null; mediaType?: number | null; thumbnailUrl?: string | null; mediaUrl?: string | null;
  thumbnail?: Uint8Array | null; sourceType?: string | null; sourceId?: string | null; sourceUrl?: string | null;
  ctwaClid?: string | null; sourceApp?: string | null; originalImageUrl?: string | null;
};

const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const link = (v: unknown) => {
  const t = texto(v, 1000);
  return t && /^https:\/\//i.test(t) ? t : null;
};

/** Procura o cartão de anúncio em qualquer parte da mensagem (texto, imagem, vídeo…). */
export function lerAnuncio(conteudo: object | null | undefined): Anuncio | null {
  if (!conteudo) return null;
  let ad: ExternalAdReply | null = null;
  for (const valor of Object.values(conteudo as Record<string, unknown>)) {
    const ctx = (valor as { contextInfo?: { externalAdReply?: ExternalAdReply | null } | null } | null)?.contextInfo;
    if (ctx?.externalAdReply) { ad = ctx.externalAdReply; break; }
  }
  if (!ad) return null;
  const miniatura = ad.thumbnail && ad.thumbnail.length > 0 && ad.thumbnail.length <= MINIATURA_MAX_BYTES
    ? `data:image/jpeg;base64,${Buffer.from(ad.thumbnail).toString("base64")}`
    : null;
  const r: Anuncio = {
    origem: texto(ad.sourceType, 30),
    titulo: texto(ad.title, 300),
    texto: texto(ad.body, 1000),
    link: link(ad.sourceUrl) ?? link(ad.mediaUrl),
    midia: ad.mediaType === 1 ? "imagem" : ad.mediaType === 2 ? "video" : null,
    miniatura,
    imagem_url: link(ad.originalImageUrl) ?? link(ad.thumbnailUrl),
    id_anuncio: texto(ad.sourceId, 64),
    app: texto(ad.sourceApp, 30),
    ctwa_clid: texto(ad.ctwaClid, 300),
  };
  // Cartão vazio (sem nada para mostrar): ignora.
  return r.titulo || r.texto || r.link || r.miniatura || r.imagem_url || r.id_anuncio ? r : null;
}
