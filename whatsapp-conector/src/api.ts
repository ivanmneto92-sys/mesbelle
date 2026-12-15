// Fala com a função whatsapp-sync do Supabase (só o segredo; o conector não tem chave do banco).
import type { MidiaInfo } from "./midia";
import type { Anuncio } from "./anuncio";

export interface MensagemParaServidor {
  mid: string;
  telefone: string;
  nome?: string;
  autor: "cliente" | "loja";
  tipo: "texto" | "midia" | "apagada";
  texto: string;
  enviada_em: string;
  /** só em tipo "apagada": id da mensagem apagada */
  alvo?: string;
  /** veio do histórico do pareamento: não conta como "não lida" */
  historico?: boolean;
  /** só em tipo "midia"; path = onde o arquivo foi guardado no bucket (null = sem arquivo) */
  midia?: MidiaInfo & { path?: string | null };
  /** cartão do anúncio do Meta que trouxe a cliente */
  anuncio?: Anuncio;
}
/** Onde ouvir o aviso em tempo real de "há envio na fila" (o servidor informa no sinal). */
export interface CanalAviso { url: string; chave: string; topico: string }
export interface RespostaSinal {
  pausado: boolean;
  comando: "desconectar" | null;
  pareamento_telefone: string | null;
  /** 'liberados': só números da lista; 'todos': qualquer conversa individual. */
  modo: "liberados" | "todos";
  liberados: string[];
  /** telefones cuja foto de perfil o conector deve buscar agora */
  fotos?: string[];
  canal?: CanalAviso;
}
export interface ItemSaida {
  id: number;
  telefone: string;
  texto: string;
  /** arquivo a enviar (URL temporária de download); o texto vira legenda */
  midia?: { url: string; nome: string; mime: string; tamanho: number } | null;
  /** pedido de "apagar para todos": id da mensagem da loja (sem texto nem arquivo) */
  apagar?: string;
}

export interface ApiSync {
  sinal(d: { conexao: string; numero_mascarado: string | null; versao: string }): Promise<RespostaSinal>;
  qr(qr: string): Promise<void>;
  codigo(codigo: string): Promise<void>;
  eventos(mensagens: MensagemParaServidor[]): Promise<void>;
  /** Pega o próximo envio da fila. esperaMs > 0: o servidor segura a chamada esse tempo esperando um item novo. */
  saida(esperaMs?: number): Promise<ItemSaida | null>;
  saidaResultado(r: { id: number; ok: boolean; mid?: string; erro?: string }): Promise<void>;
  /** Pede ao servidor onde guardar um arquivo recebido; null = o servidor não quer (pausado / número não liberado). */
  midiaPreparar(d: { telefone: string; autor: "cliente" | "loja"; nome?: string; nome_arquivo: string; tamanho: number }): Promise<{ path: string; url: string } | null>;
  /** Registra o resultado da busca da foto de perfil (path = arquivo guardado; null = contato sem foto). */
  foto(telefone: string, path: string | null): Promise<void>;
  subirArquivo(url: string, dados: Buffer, mime: string): Promise<void>;
  baixarArquivo(url: string): Promise<Buffer>;
}

export function criarApi(url: string, segredo: string, f: typeof fetch = fetch): ApiSync {
  async function chamar<T>(corpo: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
    const r = await f(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-sync-secret": segredo },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) throw new Error(`whatsapp-sync ${corpo.acao}: HTTP ${r.status}`);
    return (await r.json()) as T;
  }
  return {
    sinal: (d) => chamar<RespostaSinal>({ acao: "sinal", ...d }),
    qr: async (qr) => { await chamar({ acao: "qr", qr }); },
    codigo: async (codigo) => { await chamar({ acao: "codigo", codigo }); },
    eventos: async (mensagens) => { await chamar({ acao: "eventos", mensagens }, 60_000); }, // lote de histórico demora mais
    saida: async (esperaMs = 0) =>
      (await chamar<{ item: ItemSaida | null }>({ acao: "saida", espera_ms: esperaMs }, esperaMs > 0 ? esperaMs + 20_000 : 20_000)).item,
    saidaResultado: async (r) => { await chamar({ acao: "saida_resultado", ...r }); },
    midiaPreparar: async (d) => {
      const r = await chamar<{ path: string | null; url?: string }>({ acao: "midia_preparar", ...d });
      return r.path && r.url ? { path: r.path, url: r.url } : null;
    },
    foto: async (telefone, path) => { await chamar({ acao: "foto", telefone, path }); },
    subirArquivo: async (url, dados, mime) => {
      const r = await f(url, { method: "PUT", headers: { "Content-Type": mime, "x-upsert": "false" }, body: new Uint8Array(dados), signal: AbortSignal.timeout(120_000) });
      if (!r.ok) throw new Error(`subir arquivo: HTTP ${r.status}`);
    },
    baixarArquivo: async (url) => {
      const r = await f(url, { signal: AbortSignal.timeout(120_000) });
      if (!r.ok) throw new Error(`baixar arquivo: HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}
