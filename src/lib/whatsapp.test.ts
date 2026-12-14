import { describe, expect, it } from "vitest";
import {
  conexaoViva, duracaoLegivel, podeApagarParaTodos, formatoDeGravacao, formatarCodigo, formatarTelefone, horaCurta, nomeDaConversa, nomeSeguroDeArquivo, tamanhoLegivel, validarArquivo,
  estadoDoEnvio, type ConexaoWhatsapp,
} from "./whatsapp";

const base: ConexaoWhatsapp = {
  conexao: "conectado", numero_mascarado: "***7777", ultimo_sinal: null, pausado: false, limite_dia: 80, aceite_risco_em: null, modo_gravacao: "liberados",

};

describe("conexaoViva", () => {
  const agora = new Date("2026-12-09T12:00:00Z").getTime();
  it("exige conectado e sinal recente", () => {
    expect(conexaoViva({ ...base, ultimo_sinal: "2026-12-09T11:59:30Z" }, agora)).toBe(true);
    expect(conexaoViva({ ...base, ultimo_sinal: "2026-12-09T11:55:00Z" }, agora)).toBe(false);
    expect(conexaoViva({ ...base, conexao: "desconectado", ultimo_sinal: "2026-12-09T11:59:59Z" }, agora)).toBe(false);
    expect(conexaoViva({ ...base }, agora)).toBe(false);
    expect(conexaoViva(null, agora)).toBe(false);
  });
});

describe("formatação", () => {
  it("telefone brasileiro", () => {
    expect(formatarTelefone("5511988887777")).toBe("(11) 98888-7777");
    expect(formatarTelefone("551188887777")).toBe("(11) 8888-7777");
    expect(formatarTelefone("123")).toBe("123");
  });
  it("sem nome, não mostra telefone", () => {
    expect(nomeDaConversa({ nome: " Ana ", telefone: "5511988887777" })).toBe("Ana");
    expect(nomeDaConversa({ nome: null, telefone: "5511988887777" })).toBe("Contato sem nome");
    expect(nomeDaConversa({ nome: "Pushname", telefone: "5511988887777", lead: { nome: "Ana Lead" } })).toBe("Ana Lead");
  });
  it("código de pareamento", () => {
    expect(formatarCodigo("ABCD1234")).toBe("ABCD-1234");
  });
  it("hora curta: hoje, ontem, semana e data", () => {
    const agora = new Date(2026, 11, 9, 15, 0);
    expect(horaCurta(new Date(2026, 11, 9, 9, 5).toISOString(), agora)).toMatch(/09:05/);
    expect(horaCurta(new Date(2026, 11, 8, 23, 0).toISOString(), agora)).toBe("Ontem");
    expect(horaCurta(new Date(2026, 11, 5, 10, 0).toISOString(), agora)).not.toMatch(/\d/);
    expect(horaCurta(new Date(2026, 10, 12, 10, 0).toISOString(), agora)).toBe("12/11");
    expect(horaCurta(null, agora)).toBe("");
  });
});

describe("arquivos", () => {
  const arq = (name: string, type: string, size = 1000) => ({ name, type, size });

  it("aceita foto, vídeo, PDF e planilhas (pelo tipo ou pela extensão)", () => {
    expect(validarArquivo(arq("a.jpg", "image/jpeg"))).toEqual({ mime: "image/jpeg" });
    expect(validarArquivo(arq("b.PNG", ""))).toEqual({ mime: "image/png" });
    expect(validarArquivo(arq("c.pdf", "application/pdf"))).toEqual({ mime: "application/pdf" });
    expect(validarArquivo(arq("d.xlsx", ""))).toEqual({ mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    expect(validarArquivo(arq("e.csv", "application/vnd.ms-excel"))).toEqual({ mime: "application/vnd.ms-excel" });
    expect(validarArquivo(arq("f.mp4", "video/mp4"))).toEqual({ mime: "video/mp4" });
  });

  it("aceita áudio: anexado (mp3, m4a, ogg) e gravado no navegador (webm)", () => {
    expect(validarArquivo(arq("musica.mp3", "audio/mpeg"))).toEqual({ mime: "audio/mpeg" });
    expect(validarArquivo(arq("musica.mp3", "audio/mp3"))).toEqual({ mime: "audio/mpeg" }); // Windows
    expect(validarArquivo(arq("nota.m4a", ""))).toEqual({ mime: "audio/mp4" });
    expect(validarArquivo(arq("voz.opus", ""))).toEqual({ mime: "audio/ogg" });
    expect(validarArquivo(arq("mensagem-de-voz.webm", "audio/webm"))).toEqual({ mime: "audio/webm" });
    expect("erro" in validarArquivo(arq("video.webm", "video/webm"))).toBe(true);
  });

  it("recusa tipo perigoso, vazio e acima de 20 MB", () => {
    for (const a of [arq("x.html", "text/html"), arq("x.svg", "image/svg+xml"), arq("x.exe", "application/x-msdownload"), arq("semextensao", "")])
      expect("erro" in validarArquivo(a)).toBe(true);
    expect("erro" in validarArquivo(arq("a.jpg", "image/jpeg", 0))).toBe(true);
    expect("erro" in validarArquivo(arq("a.jpg", "image/jpeg", 20 * 1024 * 1024 + 1))).toBe(true);
    expect("erro" in validarArquivo(arq("a.jpg", "image/jpeg", 20 * 1024 * 1024))).toBe(false);
  });

  it("tamanho legível e nome seguro", () => {
    expect(tamanhoLegivel(500)).toBe("500 B");
    expect(tamanhoLegivel(2048)).toBe("2 KB");
    expect(tamanhoLegivel(1.5 * 1024 * 1024)).toBe("1,5 MB");
    expect(nomeSeguroDeArquivo("Contrato da Maria (final).pdf")).toBe("Contrato_da_Maria_final_.pdf");
    expect(nomeSeguroDeArquivo("../../etc/passwd")).toBe("_.._etc_passwd");
    expect(nomeSeguroDeArquivo("ação.png")).toBe("acao.png");
  });
});

describe("estadoDoEnvio", () => {
  const agora = new Date("2026-12-09T12:00:00Z").getTime();
  const msg = (status_envio: "enviando" | "falhou" | null, segundosAtras = 5, erro_envio: string | null = null) =>
    ({ status_envio, erro_envio, enviada_em: new Date(agora - segundosAtras * 1000).toISOString() });

  it("entregue: nada a mostrar", () => expect(estadoDoEnvio(msg(null), agora)).toBeNull());
  it("enviando há pouco: aguarda", () => expect(estadoDoEnvio(msg("enviando"), agora)?.tipo).toBe("enviando"));
  it("enviando há mais de 2 min: avisa que não foi confirmado", () => expect(estadoDoEnvio(msg("enviando", 130), agora)?.tipo).toBe("demora"));
  it("falhou: mostra o motivo", () => {
    expect(estadoDoEnvio(msg("falhou", 5, "este número não tem WhatsApp"), agora))
      .toEqual({ tipo: "falhou", texto: "Não enviada: este número não tem WhatsApp" });
    expect(estadoDoEnvio(msg("falhou"), agora)?.texto).toBe("Não enviada");
  });
});

describe("gravação de áudio", () => {
  it("escolhe o formato que o navegador grava, preferindo ogg/opus", () => {
    expect(formatoDeGravacao((m) => m.startsWith("audio/ogg") || m.startsWith("audio/webm"))).toEqual({ mime: "audio/ogg", ext: "ogg" });
    expect(formatoDeGravacao((m) => m === "audio/webm;codecs=opus")).toEqual({ mime: "audio/webm", ext: "webm" }); // Chrome
    expect(formatoDeGravacao((m) => m === "audio/mp4")).toEqual({ mime: "audio/mp4", ext: "m4a" });               // Safari
    expect(formatoDeGravacao(() => false)).toBeNull();
  });
  it("cronômetro", () => {
    expect(duracaoLegivel(0)).toBe("0:00");
    expect(duracaoLegivel(7.9)).toBe("0:07");
    expect(duracaoLegivel(92)).toBe("1:32");
  });
});

describe("apagar para todos", () => {
  const agora = new Date("2026-12-14T12:00:00Z").getTime();
  const base = { autor: "loja" as const, status_envio: null, apagada_em: null, apagar_status: null, enviada_em: "2026-12-14T11:00:00Z" };
  it("mensagem da loja entregue, dentro de 48 h", () => {
    expect(podeApagarParaTodos(base, agora)).toBe(true);
  });
  it("não: do cliente, ainda enviando, já apagada, apagando ou depois de 48 h", () => {
    expect(podeApagarParaTodos({ ...base, autor: "cliente" }, agora)).toBe(false);
    expect(podeApagarParaTodos({ ...base, status_envio: "enviando" }, agora)).toBe(false);
    expect(podeApagarParaTodos({ ...base, apagada_em: "2026-12-14T11:30:00Z" }, agora)).toBe(false);
    expect(podeApagarParaTodos({ ...base, apagar_status: "pendente" }, agora)).toBe(false);
    expect(podeApagarParaTodos({ ...base, enviada_em: "2026-12-12T11:59:00Z" }, agora)).toBe(false);
  });
});
