import { describe, expect, it, vi } from "vitest";
import type { ApiSync, ItemSaida } from "../src/api";
import type { CanalWa, EstadoConexao } from "../src/canal";
import { CFG_PADRAO, Conector, paraServidor } from "../src/conector";

function montar(opcoes: { estado?: EstadoConexao; fila?: ItemSaida[]; pausado?: boolean; modo?: "liberados" | "todos"; liberados?: string[] } = {}) {
  const fila = [...(opcoes.fila ?? [])];
  const enviados: Array<{ jid: string; texto: string }> = [];
  const arquivosEnviados: Array<{ jid: string; mime: string; nome: string; legenda: string; bytes: number }> = [];
  const canal: CanalWa = {
    estado: () => opcoes.estado ?? "conectado",
    numero: () => "***7777",
    resolverJid: vi.fn(async (t: string) => (t.endsWith("0000") ? null : `${t}@s.whatsapp.net`)),
    enviarTexto: vi.fn(async (jid: string, texto: string) => { enviados.push({ jid, texto }); return `MID${enviados.length}`; }),
    enviarMidia: vi.fn(async (jid, a) => { arquivosEnviados.push({ jid, mime: a.mime, nome: a.nome, legenda: a.legenda, bytes: a.buffer.length }); return `ARQ${arquivosEnviados.length}`; }),
    apagarParaTodos: vi.fn(async () => {}),
    fotoDoContato: vi.fn(async () => Buffer.from("jpeg")),
    pedirCodigo: vi.fn(async () => "ABCD1234"),
    sair: vi.fn(async () => {}),
  };
  const api: ApiSync = {
    sinal: vi.fn(async () => ({ pausado: !!opcoes.pausado, comando: null, pareamento_telefone: null, modo: opcoes.modo ?? "todos", liberados: opcoes.liberados ?? [] })),
    qr: vi.fn(async () => {}),
    codigo: vi.fn(async () => {}),
    eventos: vi.fn(async () => {}),
    saida: vi.fn(async () => fila.shift() ?? null),
    saidaResultado: vi.fn(async () => {}),
    midiaPreparar: vi.fn(async () => ({ path: "conv-1/abc-foto.jpg", url: "https://storage/upload" })),
    foto: vi.fn(async () => {}),
    subirArquivo: vi.fn(async () => {}),
    baixarArquivo: vi.fn(async () => Buffer.from("conteudo")),
  };
  const dormir = vi.fn(async (_ms: number) => {});
  const c = new Conector({ canal, api, dormir, sorteio: () => 0, cfg: CFG_PADRAO });
  return { c, canal, api, enviados, arquivosEnviados, dormir };
}

const entrada = (mid: string, fromMe = false) => ({
  mid, telefone: "5511988887777", fromMe, tipo: "texto" as const, texto: "oi", quandoMs: 1_700_000_000_000,
});

describe("entrada", () => {
  it("mapeia autor e data", () => {
    expect(paraServidor(entrada("a"))).toMatchObject({ autor: "cliente", enviada_em: "2023-11-14T22:13:20.000Z" });
    expect(paraServidor(entrada("b", true)).autor).toBe("loja");
  });

  it("manda o lote e esvazia a fila; falha mantém para tentar de novo", async () => {
    const { c, api } = montar();
    await c.sinal();
    c.aoEntrada(entrada("1"));
    c.aoEntrada(entrada("2", true));
    vi.mocked(api.eventos).mockRejectedValueOnce(new Error("rede"));
    await c.enviarLote();
    expect(c.pendentes()).toBe(2);
    await c.enviarLote();
    expect(c.pendentes()).toBe(0);
    expect(vi.mocked(api.eventos).mock.calls[1][0].map((m) => m.mid)).toEqual(["1", "2"]);
  });

  it("servidor pausado: não grava", async () => {
    const { c } = montar({ pausado: true });
    await c.sinal();
    c.aoEntrada(entrada("1"));
    expect(c.pendentes()).toBe(0);
  });
});

describe("filtro de privacidade", () => {
  it("modo liberados: só grava número da lista (com ou sem 55/9º dígito)", async () => {
    const { c } = montar({ modo: "liberados", liberados: ["1188887777"] });
    await c.sinal();
    c.aoEntrada(entrada("ok"));
    c.aoEntrada({ ...entrada("fora"), telefone: "5521999990000" });
    expect(c.pendentes()).toBe(1);
  });

  it("lista vazia no modo liberados: nada é gravado", async () => {
    const { c } = montar({ modo: "liberados" });
    await c.sinal();
    c.aoEntrada(entrada("1"));
    expect(c.pendentes()).toBe(0);
  });

  it("antes do 1º sinal nada vai ao servidor; depois o filtro vale também para o que ficou esperando", async () => {
    const { c } = montar({ modo: "liberados", liberados: ["1188887777"] });
    c.aoEntrada(entrada("antes-ok"));
    c.aoEntrada({ ...entrada("antes-fora"), telefone: "5521999990000" });
    expect(c.pendentes()).toBe(0);
    await c.sinal();
    expect(c.pendentes()).toBe(1);
  });
});

describe("saída", () => {
  it("envia, avisa o resultado com o id real da mensagem", async () => {
    const { c, api, enviados } = montar({ fila: [{ id: 7, telefone: "11988887777", texto: "Olá!" }] });
    expect(await c.processarSaida()).toBe(true);
    expect(enviados).toEqual([{ jid: "5511988887777@s.whatsapp.net", texto: "Olá!" }]);
    expect(api.saidaResultado).toHaveBeenCalledWith({ id: 7, ok: true, mid: "MID1" });
  });

  it("número sem WhatsApp ou inválido vira falha, sem enviar", async () => {
    const { c, api, enviados } = montar({ fila: [
      { id: 1, telefone: "11900000000", texto: "x" },
      { id: 2, telefone: "123", texto: "y" },
    ] });
    await c.processarSaida();
    await c.processarSaida();
    expect(enviados).toHaveLength(0);
    expect(vi.mocked(api.saidaResultado).mock.calls.map(([r]) => r.ok)).toEqual([false, false]);
  });

  it("desconectado ou pausado: nem reserva a fila", async () => {
    const off = montar({ estado: "desconectado", fila: [{ id: 1, telefone: "11988887777", texto: "x" }] });
    expect(await off.c.processarSaida()).toBe(false);
    expect(off.api.saida).not.toHaveBeenCalled();
  });

  it("falha do WhatsApp devolve falha ao CRM", async () => {
    const m = montar({ fila: [{ id: 3, telefone: "11988887777", texto: "x" }] });
    vi.mocked(m.canal.enviarTexto).mockRejectedValueOnce(new Error("caiu"));
    await m.c.processarSaida();
    expect(m.api.saidaResultado).toHaveBeenCalledWith({ id: 3, ok: false, erro: expect.any(String) });
  });

  it("espera entre envios seguidos e mais ainda em rajada", async () => {
    const m = montar({ fila: Array.from({ length: 6 }, (_, i) => ({ id: i + 1, telefone: "11988887777", texto: `m${i}` })) });
    for (let i = 0; i < 6; i++) await m.c.processarSaida();
    const esperas = vi.mocked(m.dormir).mock.calls.map(([ms]) => ms);
    expect(esperas).toHaveLength(5); // o 1º sai sem espera
    expect(esperas.slice(0, 3).every((ms) => ms === 1_000)).toBe(true);
    expect(esperas.slice(3).every((ms) => ms === 10_000)).toBe(true); // a partir de 4 envios em 1 min: freio
  });
});

describe("sinal", () => {
  it("comando desconectar chama o canal", async () => {
    const m = montar();
    vi.mocked(m.api.sinal).mockResolvedValueOnce({ pausado: false, comando: "desconectar", pareamento_telefone: null, modo: "todos", liberados: [] });
    await m.c.sinal();
    expect(m.canal.sair).toHaveBeenCalled();
  });

  it("pedido de código gera e entrega ao servidor", async () => {
    const m = montar({ estado: "aguardando_pareamento" });
    vi.mocked(m.api.sinal).mockResolvedValueOnce({ pausado: false, comando: null, pareamento_telefone: "5511988887777", modo: "todos", liberados: [] });
    await m.c.sinal();
    expect(m.api.codigo).toHaveBeenCalledWith("ABCD1234");
  });

  it("QR repetido não é reenviado", () => {
    const m = montar();
    m.c.aoQr("qr1"); m.c.aoQr("qr1"); m.c.aoQr("qr2");
    expect(m.api.qr).toHaveBeenCalledTimes(2);
  });
});

describe("arquivos recebidos", () => {
  const comArquivo = (mid: string, baixar: () => Promise<Buffer>, extra = {}) => ({
    ...entrada(mid), tipo: "midia" as const, texto: "olha",
    midia: { tipo: "imagem" as const, nome: "foto.jpg", mime: "image/jpeg", tamanho: 10, ...extra }, baixar,
  });

  it("baixa, sobe para o CRM e manda a mensagem com o caminho do arquivo", async () => {
    const m = montar();
    await m.c.sinal();
    m.c.aoEntrada(comArquivo("f1", async () => Buffer.from("0123456789")));
    await m.c.enviarLote();
    expect(m.api.subirArquivo).toHaveBeenCalledWith("https://storage/upload", expect.any(Buffer), "image/jpeg");
    const [msg] = vi.mocked(m.api.eventos).mock.calls[0][0];
    expect(msg.midia).toMatchObject({ tipo: "imagem", path: "conv-1/abc-foto.jpg", nome: "foto.jpg", tamanho: 10 });
    expect(msg).not.toHaveProperty("baixar");
    expect(m.c.pendentes()).toBe(0);
  });

  it("arquivo que não deu para baixar 3 vezes: a mensagem segue sem arquivo", async () => {
    const m = montar();
    await m.c.sinal();
    m.c.aoEntrada(comArquivo("f2", async () => { throw new Error("rede"); }));
    await m.c.enviarLote();
    await m.c.enviarLote();
    expect(m.api.eventos).not.toHaveBeenCalled(); // ainda tentando
    await m.c.enviarLote();
    const [msg] = vi.mocked(m.api.eventos).mock.calls[0][0];
    expect(msg.midia).toMatchObject({ indisponivel: true, path: null });
  });

  it("arquivo grande demais ou recusado pelo servidor vira \"veja no WhatsApp\" sem travar a fila", async () => {
    const m = montar();
    await m.c.sinal();
    vi.mocked(m.api.midiaPreparar).mockResolvedValueOnce(null);
    m.c.aoEntrada(comArquivo("f3", async () => Buffer.from("x")));
    m.c.aoEntrada({ ...entrada("t4"), texto: "depois" });
    await m.c.enviarLote();
    const lote = vi.mocked(m.api.eventos).mock.calls[0][0];
    expect(lote.map((x) => x.mid)).toEqual(["f3", "t4"]);
    expect(lote[0].midia?.indisponivel).toBe(true);
    expect(m.api.subirArquivo).not.toHaveBeenCalled();
  });

  it("arquivo de número não liberado nem é baixado", async () => {
    const m = montar({ modo: "liberados", liberados: ["1188887777"] });
    await m.c.sinal();
    const baixar = vi.fn(async () => Buffer.from("x"));
    m.c.aoEntrada({ ...comArquivo("f5", baixar), telefone: "5521999990000" });
    await m.c.enviarLote();
    expect(baixar).not.toHaveBeenCalled();
    expect(m.api.eventos).not.toHaveBeenCalled();
  });
});

describe("arquivos enviados pelo CRM", () => {
  it("baixa o arquivo da fila e envia com a legenda", async () => {
    const m = montar({ fila: [{ id: 9, telefone: "11988887777", texto: "segue o contrato",
      midia: { url: "https://storage/dl", nome: "contrato.pdf", mime: "application/pdf", tamanho: 8 } }] });
    expect(await m.c.processarSaida()).toBe(true);
    expect(m.api.baixarArquivo).toHaveBeenCalledWith("https://storage/dl");
    expect(m.arquivosEnviados).toEqual([{ jid: "5511988887777@s.whatsapp.net", mime: "application/pdf", nome: "contrato.pdf", legenda: "segue o contrato", bytes: 8 }]);
    expect(m.enviados).toHaveLength(0);
    expect(m.api.saidaResultado).toHaveBeenCalledWith({ id: 9, ok: true, mid: "ARQ1" });
  });
});

describe("foto de perfil", () => {
  const comFotos = (m: ReturnType<typeof montar>, fotos: string[]) =>
    vi.mocked(m.api.sinal).mockResolvedValueOnce({ pausado: false, comando: null, pareamento_telefone: null, modo: "todos", liberados: [], fotos });
  const esperar = () => new Promise((r) => setTimeout(r, 20));

  it("busca a foto, sobe o arquivo e registra o caminho", async () => {
    const m = montar();
    comFotos(m, ["5511988887777"]);
    await m.c.sinal();
    await esperar();
    expect(m.api.subirArquivo).toHaveBeenCalledWith("https://storage/upload", expect.any(Buffer), "image/jpeg");
    expect(m.api.foto).toHaveBeenCalledWith("5511988887777", "conv-1/abc-foto.jpg");
  });

  it("contato sem foto: registra null (para não insistir) e não sobe arquivo", async () => {
    const m = montar();
    vi.mocked(m.canal.fotoDoContato).mockResolvedValueOnce(null);
    comFotos(m, ["5511988887777"]);
    await m.c.sinal();
    await esperar();
    expect(m.api.subirArquivo).not.toHaveBeenCalled();
    expect(m.api.foto).toHaveBeenCalledWith("5511988887777", null);
  });

  it("erro ao buscar: não registra (tenta de novo no próximo sinal)", async () => {
    const m = montar();
    vi.mocked(m.canal.fotoDoContato).mockRejectedValueOnce(new Error("falhou"));
    comFotos(m, ["5511988887777"]);
    await m.c.sinal();
    await esperar();
    expect(m.api.foto).not.toHaveBeenCalled();
  });
});

describe("campainha em tempo real", () => {
  const esperar = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const item = (id: number): ItemSaida => ({ id, telefone: "5511988887777", texto: `t${id}` });

  it("com a campainha ligada, pergunta a fila sem esperar no servidor; desligada, espera até 20 s", async () => {
    const m = montar({ fila: [item(1)] });
    await m.c.processarSaida();
    expect(m.api.saida).toHaveBeenLastCalledWith(20_000);
    m.c.campainha(true);
    await esperar();
    expect(m.api.saida).toHaveBeenLastCalledWith(0);
  });

  it("quando a campainha toca, esvazia a fila inteira (vários envios seguidos)", async () => {
    const m = montar({ fila: [item(1), item(2), item(3)] });
    m.c.campainha(true);
    await esperar(100);
    expect(m.enviados.map((e) => e.texto)).toEqual(["t1", "t2", "t3"]);
  });

  it("mensagem recebida vai ao CRM em instantes, sem esperar o ciclo de 3 s", async () => {
    const m = montar();
    await m.c.sinal(); // aprende o filtro (modo todos)
    m.c.aoEntrada(entrada("x1"));
    await esperar(300);
    expect(m.api.eventos).toHaveBeenCalledTimes(1);
    m.c.parar();
  });

  it("repassa o canal do sinal para ligar a campainha", async () => {
    const m = montar();
    const canal = { url: "https://x.supabase.co", chave: "anon", topico: "wa-abc" };
    vi.mocked(m.api.sinal).mockResolvedValueOnce({ pausado: false, comando: null, pareamento_telefone: null, modo: "todos", liberados: [], canal });
    const recebido = vi.fn();
    m.c.aoSinalComCanal = recebido;
    await m.c.sinal();
    expect(recebido).toHaveBeenCalledWith(canal);
  });
});

describe("histórico do pareamento", () => {
  const esperar = (ms = 400) => new Promise((r) => setTimeout(r, ms));

  it("marca a mensagem como histórico para o servidor não contar como não lida", () => {
    expect(paraServidor({ ...entrada("h1"), historico: true })).toMatchObject({ historico: true });
    expect(paraServidor(entrada("n1"))).not.toHaveProperty("historico");
  });

  it("histórico grande sai em lotes de 200, sem perder nem repetir mensagens", async () => {
    const m = montar();
    await m.c.sinal();
    for (let i = 0; i < 350; i++) m.c.aoEntrada({ ...entrada(`h${i}`), historico: true });
    await esperar(1200);
    const enviadas = vi.mocked(m.api.eventos).mock.calls.flatMap((c) => c[0].map((x) => x.mid));
    expect(enviadas).toHaveLength(350);
    expect(new Set(enviadas).size).toBe(350);
    expect(Math.max(...vi.mocked(m.api.eventos).mock.calls.map((c) => c[0].length))).toBeLessThanOrEqual(200);
    expect(m.c.pendentes()).toBe(0);
    m.c.parar();
  });
});

describe("apagar mensagem", () => {
  it("pedido do CRM: apaga para todos no WhatsApp e confirma, sem enviar nada", async () => {
    const m = montar({ fila: [{ id: 9, telefone: "5511988887777", texto: "", apagar: "MIDX" }] });
    expect(await m.c.processarSaida()).toBe(true);
    expect(m.canal.apagarParaTodos).toHaveBeenCalledWith("5511988887777@s.whatsapp.net", "MIDX");
    expect(m.api.saidaResultado).toHaveBeenCalledWith({ id: 9, ok: true });
    expect(m.enviados).toEqual([]);
  });
  it("se o WhatsApp recusar, o CRM recebe a falha", async () => {
    const m = montar({ fila: [{ id: 9, telefone: "5511988887777", texto: "", apagar: "MIDX" }] });
    vi.mocked(m.canal.apagarParaTodos).mockRejectedValueOnce(new Error("recusado"));
    await m.c.processarSaida();
    expect(m.api.saidaResultado).toHaveBeenCalledWith(expect.objectContaining({ id: 9, ok: false }));
  });
  it("aviso de mensagem apagada vai ao servidor com o id apagado", () => {
    expect(paraServidor({ ...entrada("REV1"), tipo: "apagada", texto: "", alvo: "MID7" }))
      .toMatchObject({ mid: "REV1", tipo: "apagada", alvo: "MID7", autor: "cliente" });
  });
});
