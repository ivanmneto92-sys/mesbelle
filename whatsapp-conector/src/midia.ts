// Regras de arquivos (fase 2): o que se guarda, com qual tipo e qual nome. Sem dependência do WhatsApp (testável).

export const MIDIA_MAX_BYTES = 20 * 1024 * 1024;

export type TipoMidia = "imagem" | "video" | "audio" | "documento" | "figurinha" | "outro";

export interface MidiaInfo {
  tipo: TipoMidia;
  nome: string | null;
  mime: string | null;
  tamanho: number | null;
  /** true = o arquivo não será guardado (grande demais, local, contato…): o CRM mostra "veja no WhatsApp" */
  indisponivel?: boolean;
}

/** Tipos que o bucket aceita. Qualquer outro recebido é guardado como octet-stream (o navegador baixa, nunca abre). */
const MIMES_GUARDAVEIS = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/quicktime", "video/3gpp",
  "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/amr",
  "application/pdf", "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv", "text/plain", "application/zip",
]);

const EXTENSAO: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/3gpp": "3gp",
  "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/amr": "amr",
  "application/pdf": "pdf", "text/csv": "csv", "text/plain": "txt", "application/zip": "zip",
};

/** "audio/ogg; codecs=opus" → "audio/ogg"; desconhecido → application/octet-stream. */
export function mimeSeguro(mime: string | null | undefined): string {
  const base = (mime ?? "").split(";")[0].trim().toLowerCase();
  return MIMES_GUARDAVEIS.has(base) ? base : "application/octet-stream";
}

/** Nome do arquivo: o original, ou "imagem.jpg" etc. quando o WhatsApp não manda. */
export function nomeDaMidia(tipo: TipoMidia, mime: string, nomeOriginal?: string | null): string {
  const n = (nomeOriginal ?? "").trim();
  if (n) return n.slice(0, 150);
  const rotulo: Record<TipoMidia, string> = {
    imagem: "imagem", video: "video", audio: "audio", documento: "documento", figurinha: "figurinha", outro: "arquivo",
  };
  const ext = EXTENSAO[mime];
  return ext ? `${rotulo[tipo]}.${ext}` : rotulo[tipo];
}

/** Como mandar um arquivo do CRM ao WhatsApp: foto, vídeo ou documento. */
export function formaDeEnvio(mime: string): "imagem" | "video" | "documento" {
  if (mime.startsWith("image/")) return "imagem";
  if (mime.startsWith("video/")) return "video";
  return "documento";
}
