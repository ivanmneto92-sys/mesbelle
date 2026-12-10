// Conector do WhatsApp Web do CRM Més Belle. Rode com `npm start` (configuração em .env).
import { config as carregarEnv } from "dotenv";
import { join, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { criarApi } from "./api";
import { CanalBaileys } from "./canal";
import { Aviso } from "./aviso";
import { Conector } from "./conector";
import { log, logErro } from "./log";

carregarEnv();

const url = process.env.SYNC_URL?.trim();
const segredo = process.env.SYNC_SECRET?.trim();
if (!url || !segredo) {
  console.error("Defina SYNC_URL e SYNC_SECRET no arquivo .env (veja .env.example).");
  process.exit(1);
}
const dados = resolve(process.env.DATA_DIR?.trim() || "./data");
mkdirSync(dados, { recursive: true });

const canal = new CanalBaileys(join(dados, "sessao"));
const conector = new Conector({ canal, api: criarApi(url, segredo) });
const aviso = new Aviso(() => conector.acordarSaida(), (viva) => conector.campainha(viva), () => conector.sinalAgora());
conector.aoSinalComCanal = (c) => aviso.configurar(c);
canal.aoEntrada = (e) => conector.aoEntrada(e);
canal.aoQr = (qr) => conector.aoQr(qr);

process.on("unhandledRejection", (e) => logErro("promessa sem tratamento:", e));
process.on("uncaughtException", (e) => logErro("exceção sem tratamento:", e));

let encerrando = false;
async function encerrar(sinal: string) {
  if (encerrando) return;
  encerrando = true;
  log(`${sinal}: encerrando…`);
  conector.parar();
  aviso.parar();
  await conector.enviarLote().catch(() => {});
  await canal.parar();
  process.exit(0);
}
process.on("SIGINT", () => void encerrar("SIGINT"));
process.on("SIGTERM", () => void encerrar("SIGTERM"));

// Prova de vida para o Docker/monitoramento: o arquivo é regravado a cada 30 s (pasta de dados, fora da sessão).
const arquivoSaude = join(dados, "saude.txt");
const batida = () => { try { writeFileSync(arquivoSaude, `${Date.now()} ${canal.estado()}\n`); } catch { /* disco cheio etc.: o log já avisa */ } };
batida();
setInterval(batida, 30_000).unref();

log("Conector do WhatsApp (Més Belle) iniciando…");
conector.iniciar();
await canal.iniciar();
