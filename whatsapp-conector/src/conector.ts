// O "cérebro" do conector: fala com o WhatsApp só pela interface CanalWa e com o servidor só por ApiSync,
// então os testes usam um canal e um servidor falsos.
//
// Regras:
//  - Só texto na fase 1; mídia entra como "📎" com a legenda (o CRM mostra "veja no WhatsApp").
//  - Envio: só o que está na fila do CRM, um por vez, com pausa aleatória entre mensagens e freio de rajada.
//    Nada é enviado sozinho.
//  - Servidor pausado: não grava e não envia.
//  - Mensagens vão ao servidor em lote; se falhar, ficam na fila local e tentam de novo (idempotente por mid).
import type { ApiSync, ItemSaida, MensagemParaServidor } from "./api";
import type { CanalWa, Entrada } from "./canal";
import { log, logErro, mascarar } from "./log";
import { MIDIA_MAX_BYTES } from "./midia";
import { chaveTelefone, e164Br } from "./telefone";

export const VERSAO_CONECTOR = "0.1.0";

export interface Cfg {
  sinalMs: number;
  /** sinal enquanto o WhatsApp está desconectado (para o pareamento responder rápido) */
  sinalDesconectadoMs: number;
  /** depois de ficar tanto tempo desconectado, o sinal fica mais espaçado (poupa chamadas) */
  desconectadoLongoMs: number;
  sinalDesconectadoLongoMs: number;
  /** com a campainha ligada, a fila só é consultada por segurança nesse intervalo */
  saidaSegurancaMs: number;
  loteMs: number;
  /** pausa entre uma consulta da fila e outra quando desconectado/pausado (conectado: a própria consulta espera no servidor) */
  saidaMs: number;
  /** pausa aleatória entre dois envios seguidos */
  pausaEntreEnviosMs: { min: number; max: number };
  /** se já saíram `envios` mensagens em `janelaMs`, a próxima espera uma pausa maior */
  rajada: { envios: number; janelaMs: number; pausaMs: { min: number; max: number } };
  maxFila: number;
}

export const CFG_PADRAO: Cfg = {
  sinalMs: 30_000,
  sinalDesconectadoMs: 5_000,
  desconectadoLongoMs: 10 * 60_000,
  sinalDesconectadoLongoMs: 20_000,
  saidaSegurancaMs: 60_000,
  loteMs: 3_000,
  saidaMs: 2_000,
  // CRM é uso humano (fila de 3, 80/dia): a pausa entre mensagens seguidas é curta; o freio de rajada abaixo segue valendo.
  pausaEntreEnviosMs: { min: 1_000, max: 2_500 },
  rajada: { envios: 4, janelaMs: 60_000, pausaMs: { min: 10_000, max: 25_000 } },
  maxFila: 100_000, // o histórico do pareamento pode ter milhares de mensagens; sai em lotes de 100
};

export interface Deps {
  canal: CanalWa;
  api: ApiSync;
  cfg?: Cfg;
  agora?: () => number;
  dormir?: (ms: number) => Promise<void>;
  sorteio?: () => number;
}

export function paraServidor(e: Entrada): MensagemParaServidor {
  return {
    mid: e.mid,
    telefone: e.telefone,
    nome: e.nome,
    autor: e.fromMe ? "loja" : "cliente",
    tipo: e.tipo,
    texto: e.texto,
    enviada_em: new Date(e.quandoMs).toISOString(),
    ...(e.alvo ? { alvo: e.alvo } : {}),
    ...(e.historico ? { historico: true } : {}),
    ...(e.tipo === "midia" && e.midia ? { midia: { ...e.midia, path: null } } : {}),
    ...(e.anuncio ? { anuncio: e.anuncio } : {}),
  };
}

/** Item da fila local: a mensagem + como baixar o arquivo (não vai ao servidor) + tentativas de subir o arquivo. */
type ItemFila = MensagemParaServidor & { baixar?: () => Promise<Buffer>; tentativas?: number };

export class Conector {
  private readonly cfg: Cfg;
  private readonly agora: () => number;
  private readonly dormir: (ms: number) => Promise<void>;
  private readonly sorteio: () => number;
  private fila: ItemFila[] = [];
  private pausado = false;
  /** Filtro de privacidade. null = ainda não sei (1º sinal não chegou): nada é gravado, só fica em memória. */
  private modo: "liberados" | "todos" | null = null;
  private liberados = new Set<string>();
  private espera: Entrada[] = [];
  private enviosRecentes: number[] = [];
  private ocupado = false;
  private relogios: ReturnType<typeof setTimeout>[] = [];
  private parado = false;
  private ultimoQr = "";
  private campainhaViva = false;
  private desconectadoDesde: number | null = null;
  private flushRelogio: ReturnType<typeof setTimeout> | null = null;
  private drenando = false;
  /** liga o aviso em tempo real (index.ts); sem ele o conector funciona igual, só consulta a fila com mais frequência */
  aoSinalComCanal?: (canal: NonNullable<import("./api").RespostaSinal["canal"]>) => void;
  private pedindoCodigo = false;

  constructor(private readonly d: Deps) {
    this.cfg = d.cfg ?? CFG_PADRAO;
    this.agora = d.agora ?? Date.now;
    this.dormir = d.dormir ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.sorteio = d.sorteio ?? Math.random;
  }

  // ── entrada ──
  private permitida(e: Entrada): boolean {
    if (this.modo === "todos") return true;
    const k = chaveTelefone(e.telefone);
    return !!k && this.liberados.has(k);
  }

  aoEntrada(e: Entrada) {
    if (this.pausado) return;
    if (this.modo === null) { // ainda sem saber o filtro: guarda só em memória (máx. 500)
      this.espera.push(e);
      if (this.espera.length > 500) this.espera.shift();
      return;
    }
    // PRIVACIDADE: conversa de número não liberado é descartada aqui: não vai ao servidor, nem ao disco, nem ao log.
    if (!this.permitida(e)) { this.contarDescarte(); return; }
    this.fila.push({ ...paraServidor(e), ...(e.baixar ? { baixar: e.baixar } : {}) });
    if (this.fila.length > this.cfg.maxFila) this.fila.splice(0, this.fila.length - this.cfg.maxFila);
    this.descarregarLogo();
  }

  /** Mensagem nova vai ao CRM em instantes (200 ms: junta as que chegam coladas) em vez de esperar o ciclo de 3 s. */
  private descarregarLogo() {
    if (this.flushRelogio || this.parado) return;
    this.flushRelogio = setTimeout(() => {
      this.flushRelogio = null;
      void this.enviarLote().catch((e) => logErro("lote:", e));
    }, 200);
    this.relogios.push(this.flushRelogio);
  }

  // ── campainha (aviso em tempo real de envio na fila) ──
  /** A campainha tocou, ligou ou desligou. Ligou/tocou: busca o que estiver na fila agora. */
  campainha(viva: boolean) {
    this.campainhaViva = viva;
    if (viva) this.acordarSaida();
  }

  /** O CRM avisou que mudou algo (comando, pausa, pareamento, lista): confere o sinal agora, sem esperar o ciclo. */
  sinalAgora() {
    if (this.parado) return;
    void this.sinal().catch((e) => logErro("sinal:", e));
  }

  /** Esvazia a fila de envios do CRM (um por vez, com o ritmo de sempre). */
  acordarSaida() {
    if (this.drenando || this.parado) return;
    this.drenando = true;
    void (async () => {
      try {
        for (let i = 0; i < 50 && !this.parado && (await this.processarSaida()); i++) { /* próximo */ }
      } catch (e) {
        logErro("saída:", e);
      } finally {
        this.drenando = false;
      }
    })();
  }

  /** Só o motivo e a quantidade (nunca número nem texto): ajuda a entender por que uma mensagem não apareceu. */
  private descartadas = 0;
  private avisoDescarteEm = 0;
  private contarDescarte() {
    this.descartadas++;
    const t = this.agora();
    if (t - this.avisoDescarteEm < 60_000) return;
    this.avisoDescarteEm = t;
    log(`${this.descartadas} mensagem(ns) de números não liberados descartada(s) até agora`);
  }

  aoQr(qr: string) {
    if (qr === this.ultimoQr) return;
    this.ultimoQr = qr;
    void this.d.api.qr(qr).catch((e) => logErro("qr:", e));
  }

  /** Baixa o arquivo do WhatsApp e guarda no CRM. false = deu erro e vale tentar de novo; true = resolvido (com ou sem arquivo). */
  private async subirMidia(item: ItemFila): Promise<boolean> {
    const m = item.midia!;
    try {
      const buffer = await item.baixar!();
      if (buffer.length > MIDIA_MAX_BYTES || buffer.length === 0) { m.indisponivel = true; return true; }
      const alvo = await this.d.api.midiaPreparar({
        telefone: item.telefone, autor: item.autor, nome: item.nome,
        nome_arquivo: m.nome ?? "arquivo", tamanho: buffer.length,
      });
      if (!alvo) { m.indisponivel = true; return true; } // servidor não quer o arquivo (pausado / fora da lista)
      await this.d.api.subirArquivo(alvo.url, buffer, m.mime ?? "application/octet-stream");
      m.path = alvo.path;
      m.tamanho = buffer.length;
      return true;
    } catch (e) {
      item.tentativas = (item.tentativas ?? 0) + 1;
      logErro(`arquivo de uma mensagem não subiu (tentativa ${item.tentativas} de 3):`, e);
      if (item.tentativas >= 3) { m.indisponivel = true; return true; } // desiste do arquivo, mas a mensagem não se perde
      return false;
    }
  }

  private enviandoLote = false;
  async enviarLote() {
    if (!this.fila.length || this.enviandoLote) return; // um lote por vez: dois ao mesmo tempo apagariam mensagens ainda não enviadas
    this.enviandoLote = true;
    const antes = this.fila.length;
    try {
      await this.enviarLoteAgora();
    } finally {
      this.enviandoLote = false;
    }
    // sobrou fila (histórico) e o lote anterior passou: segue sem esperar o ciclo de 3 s (se falhou, o ciclo normal tenta de novo)
    if (this.fila.length && this.fila.length < antes) this.descarregarLogo();
  }

  private async enviarLoteAgora() {
    const lote: ItemFila[] = [];
    for (const item of this.fila.slice(0, 200)) {
      if (item.midia && !item.midia.path && !item.midia.indisponivel && item.baixar) {
        if (!(await this.subirMidia(item))) break; // tenta de novo no próximo ciclo; o que veio antes segue
      }
      lote.push(item);
    }
    if (!lote.length) return;
    try {
      await this.d.api.eventos(lote.map(({ baixar: _b, tentativas: _t, ...mensagem }) => mensagem));
      this.fila.splice(0, lote.length);
    } catch (e) {
      logErro(`lote de ${lote.length} mensagem(ns) não chegou ao servidor; tento de novo:`, e);
    }
  }

  // ── sinal de vida e comandos do CRM ──
  async sinal() {
    const r = await this.d.api.sinal({
      conexao: this.d.canal.estado(),
      numero_mascarado: this.d.canal.numero(),
      versao: VERSAO_CONECTOR,
    });
    this.pausado = r.pausado;
    if (r.canal) this.aoSinalComCanal?.(r.canal);
    this.modo = r.modo === "todos" ? "todos" : "liberados";
    this.liberados = new Set(r.liberados ?? []);
    if (this.espera.length) {
      const guardadas = this.espera.splice(0);
      guardadas.forEach((e) => this.aoEntrada(e));
    }
    if (r.fotos?.length && !this.buscandoFotos) void this.buscarFotos(r.fotos);
    if (r.comando === "desconectar") {
      log("CRM pediu para desconectar o WhatsApp");
      await this.d.canal.sair();
      return;
    }
    if (r.pareamento_telefone && !this.pedindoCodigo && this.d.canal.estado() !== "conectado") {
      this.pedindoCodigo = true;
      try {
        const codigo = await this.d.canal.pedirCodigo(r.pareamento_telefone);
        if (codigo) {
          log(`código de pareamento gerado para ${mascarar(r.pareamento_telefone)}`);
          await this.d.api.codigo(codigo);
        }
      } catch (e) {
        logErro("código de pareamento:", e);
      } finally {
        this.pedindoCodigo = false;
      }
    }
  }

  // ── fotos de perfil ──
  private buscandoFotos = false;
  /** Busca a foto de cada contato pedido pelo servidor e guarda no CRM. Erro numa não derruba as outras nem o ciclo. */
  private async buscarFotos(telefones: string[]) {
    this.buscandoFotos = true;
    try {
      for (const tel of telefones) {
        if (this.pausado || this.d.canal.estado() !== "conectado") return;
        const e164 = e164Br(tel);
        if (!e164) { await this.d.api.foto(tel, null); continue; }
        try {
          const jid = await this.d.canal.resolverJid(e164);
          const foto = jid ? await this.d.canal.fotoDoContato(jid) : null;
          let path: string | null = null;
          if (foto) {
            const alvo = await this.d.api.midiaPreparar({ telefone: tel, autor: "cliente", nome_arquivo: "foto.jpg", tamanho: foto.length });
            if (alvo) { await this.d.api.subirArquivo(alvo.url, foto, "image/jpeg"); path = alvo.path; }
          }
          await this.d.api.foto(tel, path);
        } catch (e) {
          logErro("foto de perfil:", e); // não registra: tenta de novo no próximo sinal
        }
        await this.dormir(1_000 + Math.round(this.sorteio() * 2_000));
      }
    } finally {
      this.buscandoFotos = false;
    }
  }

  // ── saída ──
  private async esperarRitmo() {
    const t = this.agora();
    this.enviosRecentes = this.enviosRecentes.filter((x) => t - x < this.cfg.rajada.janelaMs);
    const faixa = this.enviosRecentes.length >= this.cfg.rajada.envios ? this.cfg.rajada.pausaMs : this.cfg.pausaEntreEnviosMs;
    if (this.enviosRecentes.length === 0) return; // primeiro envio depois de um tempo parado: sem espera
    await this.dormir(faixa.min + Math.round(this.sorteio() * (faixa.max - faixa.min)));
  }

  /** Processa no máximo um item da fila do CRM. Devolve true se enviou ou tentou algo. */
  async processarSaida(): Promise<boolean> {
    if (this.ocupado || this.pausado || this.d.canal.estado() !== "conectado") return false;
    this.ocupado = true;
    let item: ItemSaida | null = null;
    try {
      // campainha ligada: pergunta sem esperar (ela avisa quando houver item); desligada: o servidor segura a chamada até 20 s
      item = await this.d.api.saida(this.campainhaViva ? 0 : 20_000);
      if (!item) return false;
      const tel = e164Br(item.telefone);
      if (!tel) {
        await this.d.api.saidaResultado({ id: item.id, ok: false, erro: "telefone inválido" });
        return true;
      }
      const jid = await this.d.canal.resolverJid(tel);
      if (!jid) {
        await this.d.api.saidaResultado({ id: item.id, ok: false, erro: "este número não tem WhatsApp" });
        return true;
      }
      if (item.apagar) {
        await this.d.canal.apagarParaTodos(jid, item.apagar);
        await this.d.api.saidaResultado({ id: item.id, ok: true });
        log(`mensagem apagada para todos em ${mascarar(tel)}`);
        return true;
      }
      await this.esperarRitmo();
      const mid = item.midia
        ? await this.d.canal.enviarMidia(jid, {
            buffer: await this.d.api.baixarArquivo(item.midia.url),
            mime: item.midia.mime, nome: item.midia.nome, legenda: item.texto,
          })
        : await this.d.canal.enviarTexto(jid, item.texto);
      this.enviosRecentes.push(this.agora());
      await this.d.api.saidaResultado({ id: item.id, ok: true, mid });
      log(`${item.midia ? "arquivo" : "mensagem"} enviado para ${mascarar(tel)}`);
      return true;
    } catch (e) {
      logErro("envio:", e);
      if (item) {
        await this.d.api.saidaResultado({ id: item.id, ok: false, erro: "falha no envio; tente de novo" })
          .catch((e2) => logErro("resultado do envio:", e2));
      }
      return true;
    } finally {
      this.ocupado = false;
    }
  }

  // ── ciclo de vida ──
  private agendar(f: () => Promise<unknown>, ms: () => number) {
    const volta = async () => {
      if (this.parado) return;
      let atraso = ms();
      try { await f(); } catch (e) { logErro("ciclo:", e); atraso = Math.max(atraso, 3_000); } // erro: não martela o servidor
      if (!this.parado) this.relogios.push(setTimeout(volta, atraso));
    };
    this.relogios.push(setTimeout(volta, 0));
  }

  iniciar() {
    this.agendar(() => this.sinal(), () => {
      if (this.d.canal.estado() === "conectado") { this.desconectadoDesde = null; return this.cfg.sinalMs; }
      this.desconectadoDesde ??= this.agora();
      return this.agora() - this.desconectadoDesde > this.cfg.desconectadoLongoMs ? this.cfg.sinalDesconectadoLongoMs : this.cfg.sinalDesconectadoMs;
    });
    this.agendar(() => this.enviarLote(), () => this.cfg.loteMs);
    this.agendar(async () => { this.acordarSaida(); }, () => {
      if (this.d.canal.estado() !== "conectado" || this.pausado) return this.cfg.saidaMs;
      return this.campainhaViva ? this.cfg.saidaSegurancaMs : 100; // sem campainha: a consulta já espera no servidor
    });
  }

  parar() {
    this.parado = true;
    this.relogios.forEach(clearTimeout);
  }

  pendentes() { return this.fila.length; }
}
