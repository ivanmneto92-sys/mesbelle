// Ligação com o WhatsApp pelo Baileys 7 (conexão direta, sem navegador): QR/código de pareamento,
// receber e enviar texto, "digitando…" e reconexão. Só esta parte depende da biblioteca;
// as decisões ficam em conector.ts (que usa a interface CanalWa e por isso é testável).
import { rmSync } from "node:fs";
import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, generateMessageID, isJidGroup, isPnUser, makeCacheableSignalKeyStore, normalizeMessageContent,
  useMultiFileAuthState, type proto, type WAMessage, type WASocket,
} from "@whiskeysockets/baileys";
import pino from "pino";
import { log, logErro, mascarar } from "./log";
import { paraVoz } from "./audio";
import { MIDIA_MAX_BYTES, ehMensagemDeVoz, formaDeEnvio, mimeSeguro, nomeDaMidia, precisaConverter, type MidiaInfo, type TipoMidia } from "./midia";
import { digitosDoEndereco } from "./telefone";
import { lerAnuncio, type Anuncio } from "./anuncio";
import { versaoDoWhatsapp } from "./versao";

export type EstadoConexao = "desconectado" | "aguardando_pareamento" | "conectado";

export interface Entrada {
  mid: string;
  telefone: string;
  nome?: string;
  fromMe: boolean;
  tipo: "texto" | "midia" | "apagada";
  texto: string;
  quandoMs: number;
  /** só em tipo "apagada": id da mensagem que foi apagada para todos */
  alvo?: string;
  /** só em tipo "midia" */
  midia?: MidiaInfo;
  /** cartão do anúncio/post quando a cliente chegou por um anúncio do Meta */
  anuncio?: Anuncio;
  /** baixa o arquivo do WhatsApp (só existe se o arquivo pode ser guardado) */
  baixar?: () => Promise<Buffer>;
  /** veio do histórico entregue no pareamento (não conta como "não lida" nem avisa ninguém) */
  historico?: boolean;
}

export interface CanalWa {
  estado(): EstadoConexao;
  numero(): string | null;
  /** Endereço do WhatsApp do telefone, ou null se o número não tem WhatsApp. Lança erro se desconectado. */
  resolverJid(telefone: string): Promise<string | null>;
  /** Envia um texto (com "digitando…") e devolve o id da mensagem. */
  enviarTexto(jid: string, texto: string): Promise<string | undefined>;
  /** Envia um arquivo (foto, vídeo ou documento) com legenda opcional e devolve o id da mensagem. */
  enviarMidia(jid: string, m: { buffer: Buffer; mime: string; nome: string; legenda: string }): Promise<string | undefined>;
  /** Apaga para todos uma mensagem que a loja enviou ("Esta mensagem foi apagada" no celular do cliente). */
  apagarParaTodos(jid: string, mid: string): Promise<void>;
  /** Foto de perfil do contato (JPEG), ou null se não tem, está oculta ou não deu para baixar. */
  fotoDoContato(jid: string): Promise<Buffer | null>;
  /** Código de 8 caracteres para digitar no celular; null se não deu. */
  pedirCodigo(telefone: string): Promise<string | null>;
  /** Encerra a sessão (como "desconectar aparelho") e apaga a sessão local. */
  sair(): Promise<void>;
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ESPERAS_MS = [2_000, 5_000, 10_000, 30_000, 60_000];

/** Carimbo da mensagem (segundos, número ou Long) em ms. */
const paraMs = (t: WAMessage["messageTimestamp"]): number => {
  const s = typeof t === "number" ? t : t && typeof t === "object" && "toNumber" in t ? t.toNumber() : 0;
  return s > 0 ? s * 1000 : Date.now();
};

/** Número (ou Long do protobuf) → number; 0 se não der. */
const paraNumero = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (v && typeof v === "object" && "toNumber" in v) return (v as { toNumber(): number }).toNumber();
  return 0;
};

const MIDIAS: Array<{ chave: string; tipo: TipoMidia; baixavel: boolean }> = [
  { chave: "imageMessage", tipo: "imagem", baixavel: true },
  { chave: "videoMessage", tipo: "video", baixavel: true },
  { chave: "ptvMessage", tipo: "video", baixavel: true },
  { chave: "audioMessage", tipo: "audio", baixavel: true },
  { chave: "documentMessage", tipo: "documento", baixavel: true },
  { chave: "stickerMessage", tipo: "figurinha", baixavel: true },
  { chave: "locationMessage", tipo: "outro", baixavel: false },
  { chave: "liveLocationMessage", tipo: "outro", baixavel: false },
  { chave: "contactMessage", tipo: "outro", baixavel: false },
  { chave: "contactsArrayMessage", tipo: "outro", baixavel: false },
];

const PADRAO_MIME: Record<string, string> = { imagem: "image/jpeg", video: "video/mp4", audio: "audio/ogg", figurinha: "image/webp" };

export interface Conteudo { tipo: "texto" | "midia" | "apagada"; texto: string; midia?: MidiaInfo; baixavel?: boolean; alvo?: string; anuncio?: Anuncio }

/** Tipo REVOKE da protocolMessage: "apagar para todos". */
const REVOGAR = 0;

export function lerConteudo(message: proto.IMessage | null | undefined): Conteudo | null {
  const c = normalizeMessageContent(message);
  const r = lerConteudoSemAnuncio(c);
  if (!r || r.tipo === "apagada") return r;
  const anuncio = lerAnuncio(c);
  return anuncio ? { ...r, anuncio } : r;
}

function lerConteudoSemAnuncio(c: proto.IMessage | undefined): Conteudo | null {
  if (!c) return null;
  const protocolo = c.protocolMessage;
  if (protocolo) {
    const alvo = protocolo.key?.id;
    return protocolo.type === REVOGAR && alvo ? { tipo: "apagada", texto: "", alvo } : null;
  }
  const texto = c.conversation || c.extendedTextMessage?.text;
  if (texto) return { tipo: "texto", texto };
  for (const { chave, tipo, baixavel } of MIDIAS) {
    const m = (c as Record<string, unknown>)[chave] as
      { caption?: string | null; mimetype?: string | null; fileName?: string | null; fileLength?: unknown } | null | undefined;
    if (!m) continue;
    const legenda = m.caption ?? "";
    if (!baixavel) return { tipo: "midia", texto: legenda, midia: { tipo, nome: null, mime: null, tamanho: null, indisponivel: true } };
    const mime = mimeSeguro(m.mimetype ?? PADRAO_MIME[tipo]);
    const tamanho = paraNumero(m.fileLength) || null;
    return {
      tipo: "midia", texto: legenda, baixavel: true,
      midia: { tipo, nome: nomeDaMidia(tipo, mime, m.fileName), mime, tamanho, ...(tamanho && tamanho > MIDIA_MAX_BYTES ? { indisponivel: true } : {}) },
    };
  }
  return null; // reação, mensagem apagada, aviso do sistema…
}

export function planoDeReconexao(codigo: number | undefined, tentativa: number) {
  switch (codigo) {
    case DisconnectReason.loggedOut:
      return { esperaMs: 2_000, limparSessao: true, alerta: "O WhatsApp encerrou a sessão (desconectado pelo celular ou conta restringida). Sessão apagada: conecte de novo pelo CRM." };
    case DisconnectReason.restartRequired:
      return { esperaMs: 0, limparSessao: false, alerta: null };
    case DisconnectReason.connectionReplaced:
      return { esperaMs: 60_000, limparSessao: false, alerta: "Esta sessão foi aberta em outro lugar. Há outra cópia do conector ligada?" };
    case DisconnectReason.forbidden:
      return { esperaMs: 300_000, limparSessao: false, alerta: "O WhatsApp recusou a conexão (403): a conta pode ter sido restringida. Abra o app no celular e veja se há aviso." };
    default:
      return { esperaMs: ESPERAS_MS[Math.min(tentativa, ESPERAS_MS.length - 1)], limparSessao: false, alerta: null };
  }
}

/**
 * Ao conectar, o WhatsApp avisa que há mensagens guardadas e as entrega em lotes que o aparelho precisa PEDIR; o Baileys pede só o
 * primeiro (100). Sem pedir o resto, o servidor para de entregar mensagens ao vivo ("conexão surda", caso do HiveAds, 04/12/2026).
 */
function pedirTodasGuardadas(sock: WASocket) {
  let lotes = 1;
  let relogio: ReturnType<typeof setInterval> | null = null;
  const parar = () => {
    if (relogio) clearInterval(relogio);
    relogio = null;
    sock.ev.off("connection.update", aoMudar);
  };
  const aoMudar = (u: { connection?: string; receivedPendingNotifications?: boolean }) => {
    if (u.receivedPendingNotifications) {
      parar();
      // o Baileys manda "estou ativo" antes de o WhatsApp terminar o guardado: manda de novo ao fim
      void sock.query({ tag: "iq", attrs: { to: "@s.whatsapp.net", xmlns: "passive", type: "set" }, content: [{ tag: "active", attrs: {} }] }).catch(() => {});
    } else if (u.connection === "close") parar();
  };
  sock.ev.on("connection.update", aoMudar);
  (sock.ws as unknown as { on(e: string, f: () => void): void }).on("CB:ib,,offline_preview", () => {
    if (relogio) return;
    relogio = setInterval(() => {
      if (lotes >= 60) { parar(); logErro("o WhatsApp não terminou de entregar as mensagens guardadas: as novas podem não chegar ao vivo"); return; }
      lotes++;
      void sock.sendNode({ tag: "ib", attrs: {}, content: [{ tag: "offline_batch", attrs: { count: "100" } }] }).catch(() => {});
    }, 5_000);
  });
}

export class CanalBaileys implements CanalWa {
  private sock: WASocket | null = null;
  private aberta = false;
  private conexao: EstadoConexao = "desconectado";
  private encerrado = false;
  private saidaPedida = false;
  private reiniciarJa = false;
  private tentativa = 0;
  private esperandoAbrir: Array<() => void> = [];
  private acordar: (() => void) | null = null;
  private pendenteCodigo: { telefone: string; resolver: (c: string | null) => void } | null = null;
  private readonly enviadas = new Map<string, proto.IMessage>();
  /** ids de arquivos que o CRM está enviando (marcados antes do envio, para não baixar o eco de volta) */
  private readonly meusIds = new Set<string>();
  private readonly jids = new Map<string, string>();
  private readonly vistas = new Set<string>();
  /** Nomes dos contatos por telefone: agenda do celular (preferido) e nome do perfil do WhatsApp. */
  private readonly nomesAgenda = new Map<string, string>();
  private readonly nomesPerfil = new Map<string, string>();

  aoEntrada?: (e: Entrada) => void;
  aoQr?: (qr: string) => void;
  aoMudarEstado?: () => void;

  constructor(private readonly pastaSessao: string) {}

  async iniciar() { await this.conectar(); }
  async parar() { this.encerrado = true; this.sock?.end(undefined); }
  estado() { return this.conexao; }

  numero(): string | null {
    const id = this.sock?.user?.id;
    const d = id ? id.split("@")[0].split(":")[0].replace(/\D/g, "") : "";
    return d ? mascarar(d) : null;
  }

  private definirEstado(novo: EstadoConexao) {
    if (novo === this.conexao) return;
    this.conexao = novo;
    this.aoMudarEstado?.();
  }

  private async conectar() {
    const { state, saveCreds } = await useMultiFileAuthState(this.pastaSessao);
    const logger = pino({ level: "silent" });
    const version = await versaoDoWhatsapp();
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      // Padrão: aparelho "Ubuntu Chrome" (o WhatsApp já entrega as mensagens recentes no pareamento).
      // WA_NAVEGADOR=macos só vale para um pareamento NOVO (mudar numa sessão existente derruba a conexão com código 428).
      browser: process.env.WA_NAVEGADOR === "macos" ? Browsers.macOS("Desktop") : Browsers.ubuntu("Chrome"),
      markOnlineOnConnect: false, // o celular continua recebendo as notificações
      syncFullHistory: true,
      generateHighQualityLinkPreview: false,
      getMessage: async (key) => (key.id ? this.enviadas.get(key.id) : undefined),
    });
    this.sock = sock;
    let pediuCodigo = false;

    sock.ev.on("creds.update", () => void saveCreds());
    pedirTodasGuardadas(sock);

    sock.ev.on("connection.update", async (u) => {
      if (sock !== this.sock) return; // conexão já substituída
      if (u.qr) {
        this.definirEstado("aguardando_pareamento");
        this.aoQr?.(u.qr);
        if (this.pendenteCodigo && !pediuCodigo) {
          pediuCodigo = true;
          const { telefone, resolver } = this.pendenteCodigo;
          this.pendenteCodigo = null;
          resolver(await sock.requestPairingCode(telefone).catch((e) => { logErro("código de pareamento:", e); return null; }));
        }
      }
      if (u.connection === "open") {
        this.aberta = true;
        this.tentativa = 0;
        this.definirEstado("conectado");
        log(`WhatsApp conectado como ${this.numero() ?? "?"}.`);
        this.esperandoAbrir.splice(0).forEach((liberar) => liberar());
      }
      if (u.connection === "close") {
        this.aberta = false;
        this.definirEstado("desconectado");
        if (this.encerrado) return;
        if (this.reiniciarJa) {
          this.reiniciarJa = false;
          await this.conectar().catch((e) => logErro("reconexão falhou:", e));
          return;
        }
        const codigo = (u.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
        const plano = planoDeReconexao(codigo, this.tentativa++);
        if (plano.alerta && plano.limparSessao && this.saidaPedida) log("Desconectado a pedido do CRM: sessão apagada.");
        else if (plano.alerta) logErro(plano.alerta);
        else log(`WhatsApp desconectado (código ${codigo ?? "?"}); reconecto em ${Math.round(plano.esperaMs / 1000)} s`);
        if (plano.limparSessao) {
          this.saidaPedida = false;
          this.jids.clear();
          rmSync(this.pastaSessao, { recursive: true, force: true });
        }
        await Promise.race([dormir(plano.esperaMs), new Promise<void>((a) => (this.acordar = a))]);
        this.acordar = null;
        if (!this.encerrado) await this.conectar().catch((e) => logErro("reconexão falhou:", e));
      }
    });

    // "notify" = ao vivo; "append" = o que o WhatsApp guardou enquanto o conector estava fora do ar.
    sock.ev.on("messages.upsert", ({ messages }) => {
      void this.tratarLote(sock, messages, false, new Map());
    });
    // Histórico entregue pelo WhatsApp logo após o pareamento (só acontece uma vez, por isso os números precisam estar liberados ANTES).
    sock.ev.on("contacts.upsert", (cs) => this.registrarContatos(cs));
    sock.ev.on("contacts.update", (cs) => this.registrarContatos(cs));
    sock.ev.on("messaging-history.set", ({ messages, contacts, lidPnMappings, progress }) => {
      this.registrarContatos(contacts ?? []);
      // chats por LID (identificador interno) vêm sem telefone: o WhatsApp manda a tabela LID → telefone junto
      const mapa = new Map<string, string>();
      for (const x of lidPnMappings ?? []) mapa.set(x.lid, x.pn);
      for (const c of contacts ?? []) {
        const lid = c.lid ?? (c.id?.endsWith("@lid") ? c.id : undefined);
        const pn = c.phoneNumber ?? (c.id && isPnUser(c.id) ? c.id : undefined);
        if (lid && pn) mapa.set(lid, pn);
      }
      void this.tratarLote(sock, messages, true, mapa).then((r) =>
        log(`histórico recebido: ${messages.length} mensagem(ns)${progress != null ? ` (${progress}%)` : ""}; ${r.semNumero} sem número do contato (ignoradas)`));
    });
  }

  /** Guarda os nomes dos contatos (vêm no histórico e em atualizações) para batizar conversas sem pushName. */
  private registrarContatos(contatos: ReadonlyArray<{ id?: string | null; phoneNumber?: string | null; name?: string | null; notify?: string | null; verifiedName?: string | null }>): void {
    for (const c of contatos) {
      const tel = digitosDoEndereco(c.phoneNumber) ?? (c.id && isPnUser(c.id) ? digitosDoEndereco(c.id) : null);
      if (!tel) continue;
      const agenda = c.name?.trim();
      const perfil = (c.notify ?? c.verifiedName)?.trim();
      if (agenda) this.nomesAgenda.set(tel, agenda);
      if (perfil) this.nomesPerfil.set(tel, perfil);
    }
  }

  /** Telefone de um chat por LID: pela tabela recebida ou pela que o Baileys guarda; null se o WhatsApp não revelou. */
  private async telefoneDoLid(sock: WASocket, jid: string, mapa: Map<string, string>): Promise<string | null> {
    const pn = mapa.get(jid) ?? (await sock.signalRepository.lidMapping.getPNForLID(jid).catch(() => null));
    return pn ? digitosDoEndereco(pn) : null;
  }

  /** Trata um grupo de mensagens (resolve os chats por LID antes) e conta as que ficaram sem número. */
  private async tratarLote(sock: WASocket, messages: WAMessage[], historico: boolean, mapa: Map<string, string>) {
    const resolvidos = new Map<string, string | null>();
    let semNumero = 0;
    for (const m of messages) {
      const jid = m.key.remoteJid;
      let extra: string | null = null;
      if (jid?.endsWith("@lid") && !(m.key as { remoteJidAlt?: string | null }).remoteJidAlt) {
        if (!resolvidos.has(jid)) resolvidos.set(jid, await this.telefoneDoLid(sock, jid, mapa));
        extra = resolvidos.get(jid) ?? null;
      }
      if (this.tratar(m, historico, extra) === "sem-numero") semNumero++;
    }
    if (!historico && semNumero) log(`${semNumero} mensagem(ns) ignorada(s): o WhatsApp não informou o número do contato (chat por LID)`);
    return { semNumero };
  }

  private tratar(m: WAMessage, historico = false, telefoneExtra: string | null = null): "ok" | "sem-numero" | "ignorada" {
    const jid = m.key.remoteJid;
    if (!jid || !m.key.id) return "ignorada";
    if (isJidGroup(jid) || jid.endsWith("@broadcast") || jid.endsWith("@newsletter")) return "ignorada";
    const conteudo = lerConteudo(m.message);
    if (!conteudo) return "ignorada";
    const chave = `${jid}/${m.key.id}`;
    if (this.vistas.has(chave)) return "ignorada";
    this.vistas.add(chave);
    if (this.vistas.size > 2000) this.vistas.delete(this.vistas.values().next().value as string);

    // No WhatsApp novo o chat pode vir como LID; o telefone, quando vem, está em remoteJidAlt.
    const alt = (m.key as { remoteJidAlt?: string | null }).remoteJidAlt;
    const telefone = digitosDoEndereco(alt) ?? (isPnUser(jid) ? digitosDoEndereco(jid) : null) ?? telefoneExtra;
    if (!telefone) return "sem-numero"; // não dá para saber o número: não grava
    // Eco do arquivo que o próprio CRM mandou: não baixa de novo (o envio já guarda o arquivo).
    const eco = !!m.key.fromMe && this.meusIds.has(m.key.id);
    const sock = this.sock;
    // Arquivo de mensagem antiga do histórico: só baixa o dos últimos 30 dias (o resto costuma ter expirado e pesaria no armazenamento).
    const antiga = historico && Date.now() - paraMs(m.messageTimestamp) > 30 * 86_400_000;
    const podeBaixar = !!conteudo.baixavel && !!conteudo.midia && !conteudo.midia.indisponivel && !eco && !antiga && !!sock;
    const midia = conteudo.midia && (eco || antiga) ? { ...conteudo.midia, indisponivel: true } : conteudo.midia;
    this.aoEntrada?.({
      mid: m.key.id,
      telefone,
      nome: this.nomesAgenda.get(telefone) || (m.key.fromMe ? undefined : m.pushName?.trim()) || this.nomesPerfil.get(telefone) || undefined,
      fromMe: !!m.key.fromMe,
      tipo: conteudo.tipo,
      texto: conteudo.texto,
      quandoMs: paraMs(m.messageTimestamp),
      ...(conteudo.alvo ? { alvo: conteudo.alvo } : {}),
      ...(historico ? { historico: true } : {}),
      ...(midia ? { midia } : {}),
      ...(conteudo.anuncio ? { anuncio: conteudo.anuncio } : {}),
      ...(podeBaixar ? {
        baixar: async () => (await downloadMediaMessage(m, "buffer", {}, {
          logger: pino({ level: "silent" }), reuploadRequest: sock!.updateMediaMessage,
        })) as Buffer,
      } : {}),
    });
    return "ok";
  }

  private async aguardarConexao(): Promise<WASocket> {
    if (this.aberta && this.sock) return this.sock;
    await Promise.race([
      new Promise<void>((ok) => this.esperandoAbrir.push(ok)),
      dormir(30_000),
    ]);
    if (!this.aberta || !this.sock) throw new Error("WhatsApp desconectado");
    return this.sock;
  }

  async resolverJid(telefone: string): Promise<string | null> {
    const cache = this.jids.get(telefone);
    if (cache) return cache;
    const sock = await this.aguardarConexao();
    const r = await sock.onWhatsApp(telefone); // também acerta o 9º dígito
    const achado = r?.find((x) => x.exists);
    if (!achado) return null;
    this.jids.set(telefone, achado.jid);
    return achado.jid;
  }

  async enviarTexto(jid: string, texto: string): Promise<string | undefined> {
    const sock = await this.aguardarConexao();
    await sock.presenceSubscribe(jid).catch(() => {});
    await sock.sendPresenceUpdate("composing", jid).catch(() => {});
    await dormir(300 + Math.round(Math.random() * 400));
    const r = await sock.sendMessage(jid, { text: texto });
    await sock.sendPresenceUpdate("paused", jid).catch(() => {});
    if (r?.key.id && r.message) {
      this.enviadas.set(r.key.id, r.message);
      if (this.enviadas.size > 500) this.enviadas.delete(this.enviadas.keys().next().value as string);
    }
    return r?.key.id ?? undefined;
  }

  async enviarMidia(jid: string, a: { buffer: Buffer; mime: string; nome: string; legenda: string }): Promise<string | undefined> {
    const forma = formaDeEnvio(a.mime);
    // Áudio: converte antes de mostrar "gravando…" (a conversão leva alguns segundos).
    const voz = forma === "audio" && ehMensagemDeVoz(a.nome);
    let audio: { buffer: Buffer; mime: string; segundos?: number; onda?: Uint8Array } | null = null;
    if (forma === "audio") {
      if (precisaConverter(a.mime, voz)) {
        const v = await paraVoz(a.buffer);
        audio = { buffer: v.ogg, mime: "audio/ogg; codecs=opus", segundos: v.segundos, onda: v.onda };
      } else {
        audio = { buffer: a.buffer, mime: a.mime.startsWith("audio/ogg") ? "audio/ogg; codecs=opus" : a.mime };
      }
    }
    const sock = await this.aguardarConexao();
    await sock.presenceSubscribe(jid).catch(() => {});
    await sock.sendPresenceUpdate(forma === "audio" ? "recording" : "composing", jid).catch(() => {});
    await dormir(300 + Math.round(Math.random() * 400));
    const legenda = a.legenda || undefined;
    const messageId = generateMessageID();
    this.meusIds.add(messageId);
    if (this.meusIds.size > 200) this.meusIds.delete(this.meusIds.values().next().value as string);
    const r = await sock.sendMessage(jid,
      forma === "imagem" ? { image: a.buffer, caption: legenda }
        : forma === "video" ? { video: a.buffer, caption: legenda, mimetype: a.mime }
        : audio ? {
            audio: audio.buffer, mimetype: audio.mime, ptt: voz,
            ...(audio.segundos ? { seconds: audio.segundos } : {}),
            // "waveform" não está no tipo do Baileys, mas ele usa o valor se vier (e não tenta calcular)
            ...(voz && audio.onda ? ({ waveform: audio.onda } as object) : {}),
          }
        : { document: a.buffer, mimetype: a.mime, fileName: a.nome, caption: legenda },
      { messageId });
    await sock.sendPresenceUpdate("paused", jid).catch(() => {});
    if (r?.key.id && r.message) {
      this.enviadas.set(r.key.id, r.message);
      if (this.enviadas.size > 500) this.enviadas.delete(this.enviadas.keys().next().value as string);
    }
    return r?.key.id ?? undefined;
  }

  async apagarParaTodos(jid: string, mid: string): Promise<void> {
    const sock = await this.aguardarConexao();
    await sock.sendMessage(jid, { delete: { remoteJid: jid, fromMe: true, id: mid } });
  }

  async fotoDoContato(jid: string): Promise<Buffer | null> {
    const sock = await this.aguardarConexao();
    const url = await sock.profilePictureUrl(jid, "preview").catch(() => undefined); // sem foto/oculta: o WhatsApp responde erro
    if (!url) return null;
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r?.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 0 && b.length <= 1_000_000 ? b : null;
  }

  async pedirCodigo(telefone: string): Promise<string | null> {
    if (this.conexao === "conectado") return null;
    // O código vale enquanto a conexão que o pediu espera (~160 s desde o 1º QR). Abre uma conexão nova
    // e pede no 1º QR dela, para o código valer o tempo todo.
    const promessa = new Promise<string | null>((resolver) => {
      this.pendenteCodigo = { telefone, resolver };
      setTimeout(() => { if (this.pendenteCodigo?.telefone === telefone) { this.pendenteCodigo = null; resolver(null); } }, 60_000);
    });
    this.reiniciarJa = true;
    this.sock?.end(undefined);
    this.acordar?.();
    return promessa;
  }

  async sair(): Promise<void> {
    this.saidaPedida = true;
    try { await this.sock?.logout(); } catch { /* já caiu */ }
    // o "close" com loggedOut apaga a sessão; sem socket vivo, apaga aqui
    if (!this.aberta) {
      rmSync(this.pastaSessao, { recursive: true, force: true });
      this.saidaPedida = false;
    }
  }
}
