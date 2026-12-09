// "Campainha" em tempo real: o banco avisa (Supabase Realtime) assim que o CRM coloca um envio na fila, e o conector
// busca o item na hora. Assim o envio é instantâneo sem ficar perguntando ao servidor (poupa chamadas da função).
// O aviso não carrega dado nenhum (só "tem item"); o conteúdo continua vindo da função whatsapp-sync, com o segredo.
// Se a campainha cair, o conector volta sozinho a consultar a fila com mais frequência (conector.ts).
import { RealtimeClient } from "@supabase/realtime-js";
import WebSocket from "ws";
import type { CanalAviso } from "./api";
import { log, logErro } from "./log";

export class Aviso {
  private cliente: RealtimeClient | null = null;
  private identidade = "";
  private vivo = false;

  constructor(
    private readonly aoAvisar: () => void,
    private readonly aoMudar: (vivo: boolean) => void,
    /** o CRM mexeu em algo do conector (desconectar, pausar, pareamento, números liberados): conferir o sinal já */
    private readonly aoSinal: () => void = () => {},
  ) {}

  estaViva() { return this.vivo; }

  /** Chamado a cada sinal: conecta na primeira vez e reconecta se o servidor trocar o endereço do canal. */
  configurar(canal: CanalAviso | undefined) {
    if (!canal) return;
    const id = `${canal.url}|${canal.topico}`;
    if (id === this.identidade) return;
    this.parar();
    this.identidade = id;
    try {
      const cliente = new RealtimeClient(`${canal.url}/realtime/v1`, {
        params: { apikey: canal.chave },
        transport: WebSocket as never,
      });
      const ch = cliente.channel(canal.topico, { config: { broadcast: { self: false } } });
      ch.on("broadcast", { event: "saida" }, () => this.aoAvisar());
      ch.on("broadcast", { event: "sinal" }, () => this.aoSinal());
      ch.subscribe((estado) => {
        const viva = estado === "SUBSCRIBED";
        if (viva === this.vivo) return;
        this.vivo = viva;
        log(viva ? "campainha em tempo real ligada (envios saem na hora)" : "campainha em tempo real fora do ar; consulto a fila por conta própria");
        this.aoMudar(viva);
      });
      cliente.connect();
      this.cliente = cliente;
    } catch (e) {
      logErro("campainha em tempo real:", e);
    }
  }

  parar() {
    this.identidade = "";
    if (this.vivo) { this.vivo = false; this.aoMudar(false); }
    try { void this.cliente?.disconnect(); } catch { /* já caiu */ }
    this.cliente = null;
  }
}
