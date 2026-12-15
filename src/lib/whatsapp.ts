import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

// As tabelas whatsapp_* ainda não estão em integrations/supabase/types.ts (gerado):
// cliente sem tipagem de schema para elas.
export const wdb = supabase as unknown as SupabaseClient;

export type EstadoWhatsapp = "desconectado" | "aguardando_pareamento" | "conectado";

export interface ConexaoWhatsapp {
  conexao: EstadoWhatsapp;
  numero_mascarado: string | null;
  ultimo_sinal: string | null;
  pausado: boolean;
  limite_dia: number;
  aceite_risco_em: string | null;
  modo_gravacao: "liberados" | "todos";
}

export interface NumeroLiberado {
  chave: string;
  telefone: string;
  nome: string | null;
}

export interface ConversaWhatsapp {
  id: string;
  lead_id: string | null;
  telefone: string;
  nome: string | null;
  ultima_msg_em: string | null;
  ultima_msg_resumo: string | null;
  ultimo_autor: "cliente" | "loja" | null;
  nao_lidas: number;
  /** foto de perfil do contato no bucket (null = sem foto) */
  foto_path?: string | null;
  /** etapa do funil do cliente ligado (null = sem cliente ou sem acesso) */
  lead?: { nome?: string | null; status_funil: string } | null;
}

/** Cartão do anúncio/post do Meta que trouxe a cliente (Clique para WhatsApp). */
export interface AnuncioWhatsapp {
  origem: string | null;
  titulo: string | null;
  texto: string | null;
  link: string | null;
  midia: "imagem" | "video" | null;
  /** data:image/...;base64 — não expira */
  miniatura: string | null;
  /** imagem grande no CDN do Meta (pode expirar) */
  imagem_url: string | null;
  id_anuncio: string | null;
  app: string | null;
  ctwa_clid: string | null;
}

export interface MensagemWhatsapp {
  id: number;
  conversa_id: string;
  autor: "cliente" | "loja";
  tipo: "texto" | "midia";
  texto: string;
  enviada_em: string;
  midia_tipo: "imagem" | "video" | "audio" | "documento" | "figurinha" | "outro" | null;
  /** null em mídia = arquivo não guardado (grande demais, local, contato…): "veja no WhatsApp" */
  midia_path: string | null;
  midia_nome: string | null;
  midia_mime: string | null;
  midia_tamanho: number | null;
  /** cliente chegou por anúncio do Meta: dados do cartão */
  anuncio?: AnuncioWhatsapp | null;
  /** "enviando" = o conector ainda não entregou ao WhatsApp; "falhou" = não saiu (ver erro_envio); null = ok */
  status_envio: "enviando" | "falhou" | null;
  erro_envio: string | null;
  enviada_por?: string | null;
  /** resposta automática do Robô de Atendimento */
  do_robo?: boolean;
  /** apagada no WhatsApp ("apagar para todos"): o conteúdo não aparece */
  apagada_em?: string | null;
  apagada_por?: "loja" | "cliente" | null;
  /** "pendente" = o CRM pediu para apagar e o conector ainda não confirmou */
  apagar_status?: "pendente" | null;
  apagar_erro?: string | null;
}

/** O WhatsApp só deixa apagar para todos até ~2 dias depois; o CRM usa 48 h (a mesma regra vale no banco). */
export const PRAZO_APAGAR_MS = 48 * 60 * 60_000;

/** "Apagar para todos" só para mensagem da loja já entregue, não apagada e dentro do prazo. */
export function podeApagarParaTodos(
  m: Pick<MensagemWhatsapp, "autor" | "status_envio" | "apagada_em" | "apagar_status" | "enviada_em">, agora = Date.now(),
): boolean {
  return m.autor === "loja" && !m.status_envio && !m.apagada_em && m.apagar_status !== "pendente"
    && agora - new Date(m.enviada_em).getTime() < PRAZO_APAGAR_MS;
}

export const BUCKET_MIDIA = "whatsapp-midia";
export const MIDIA_MAX_BYTES = 20 * 1024 * 1024;

/** Tipos que o CRM envia (a mesma lista vale no banco). */
const MIME_POR_EXTENSAO: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg", opus: "audio/ogg", aac: "audio/aac",
  pdf: "application/pdf", doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv", txt: "text/plain", zip: "application/zip",
};
/** audio/webm só vem do gravador do navegador (Chrome/Edge); não entra no seletor de arquivos. */
const MIMES_ENVIO = new Set([...Object.values(MIME_POR_EXTENSAO), "audio/webm"]);
export const ACEITA_ARQUIVOS = Object.keys(MIME_POR_EXTENSAO).map((e) => `.${e}`).join(",");

/** Confere tipo e tamanho; devolve o tipo a gravar ou o motivo da recusa. */
export function validarArquivo(a: { name: string; type: string; size: number }): { mime: string } | { erro: string } {
  if (a.size < 1) return { erro: "O arquivo está vazio." };
  if (a.size > MIDIA_MAX_BYTES) return { erro: `O arquivo passa de ${tamanhoLegivel(MIDIA_MAX_BYTES)}.` };
  const tipo = a.type.split(";")[0].trim().toLowerCase();
  const ext = a.name.includes(".") ? a.name.split(".").pop()!.toLowerCase() : "";
  const mime = MIMES_ENVIO.has(tipo) ? tipo : MIME_POR_EXTENSAO[ext];
  if (!mime) return { erro: "Tipo de arquivo não permitido. Envie foto, vídeo (mp4), áudio (mp3, m4a, ogg), PDF, Word, Excel, PowerPoint, CSV, TXT ou ZIP." };
  return { mime };
}

/** Nome do arquivo gravado pelo microfone do CRM: o conector manda esses como mensagem de voz (não como arquivo de áudio). */
export const PREFIXO_MENSAGEM_DE_VOZ = "mensagem-de-voz";

/** Formato que o navegador sabe gravar, na ordem de preferência (ogg/opus é o da mensagem de voz do WhatsApp). */
export function formatoDeGravacao(suporta: (mime: string) => boolean): { mime: string; ext: string } | null {
  const opcoes = [
    { gravar: "audio/ogg;codecs=opus", mime: "audio/ogg", ext: "ogg" },   // Firefox
    { gravar: "audio/webm;codecs=opus", mime: "audio/webm", ext: "webm" }, // Chrome, Edge
    { gravar: "audio/webm", mime: "audio/webm", ext: "webm" },
    { gravar: "audio/mp4", mime: "audio/mp4", ext: "m4a" },               // Safari
  ];
  const o = opcoes.find((x) => suporta(x.gravar));
  return o ? { mime: o.mime, ext: o.ext } : null;
}

/** "0:07", "1:32". */
export function duracaoLegivel(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "1,4 MB", "820 KB". */
export function tamanhoLegivel(bytes: number | null | undefined): string {
  const b = bytes ?? 0;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

/** Nome da chave no bucket: sem pasta nem caracteres estranhos. */
export const nomeSeguroDeArquivo = (nome: string) =>
  (nome.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "") || "arquivo").slice(-100);

/** Há quanto tempo uma mensagem "enviando…" deixa de ser razoável: depois disso a tela avisa que não foi confirmada. */
export const ENVIO_SEM_CONFIRMAR_MS = 2 * 60_000;

/** Texto do estado de envio de uma mensagem da loja (null = nada a mostrar). */
export function estadoDoEnvio(
  m: Pick<MensagemWhatsapp, "status_envio" | "erro_envio" | "enviada_em">, agora = Date.now(),
): { tipo: "enviando" | "demora" | "falhou"; texto: string } | null {
  if (m.status_envio === "falhou") return { tipo: "falhou", texto: `Não enviada${m.erro_envio ? `: ${m.erro_envio}` : ""}` };
  if (m.status_envio === "enviando") {
    return agora - new Date(m.enviada_em).getTime() > ENVIO_SEM_CONFIRMAR_MS
      ? { tipo: "demora", texto: "Envio não confirmado. Confira o WhatsApp no celular." }
      : { tipo: "enviando", texto: "Enviando…" };
  }
  return null;
}

/** O conector manda sinal a cada 10 s; sem sinal há 3 min a conexão é tratada como caída. */
export const SINAL_VIVO_MS = 3 * 60_000;

export function conexaoViva(c: ConexaoWhatsapp | null | undefined, agora = Date.now()): boolean {
  return !!c && c.conexao === "conectado" && !!c.ultimo_sinal && agora - new Date(c.ultimo_sinal).getTime() < SINAL_VIVO_MS;
}

export function formatarTelefone(t: string): string {
  const d = t.replace(/\D/g, "");
  const local = d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return t;
}

export function nomeDaConversa(c: Pick<ConversaWhatsapp, "nome" | "telefone"> & { lead?: { nome?: string | null } | null }): string {
  // nome do lead (CRM) primeiro; depois o do WhatsApp; a tela não mostra telefone
  return c.lead?.nome?.trim() || c.nome?.trim() || "Contato sem nome";
}

/** "14:32" hoje, "Ontem", "seg" na semana, "12/11" depois. */
export function horaCurta(iso: string | null, agora = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  const dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((dia(agora) - dia(d)) / 86_400_000);
  if (diff <= 0) return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (diff === 1) return "Ontem";
  if (diff < 7) return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/** "ABCD1234" → "ABCD-1234" */
export const formatarCodigo = (c: string) => c.replace(/(.{4})(.{4})/, "$1-$2");
