import { describe, expect, it } from "vitest";
import { ehMensagemDeVoz, formaDeEnvio, mimeSeguro, nomeDaMidia, precisaConverter } from "../src/midia";

describe("mimeSeguro", () => {
  it("aceita os conhecidos e tira parâmetros", () => {
    expect(mimeSeguro("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(mimeSeguro("IMAGE/JPEG")).toBe("image/jpeg");
    expect(mimeSeguro("application/pdf")).toBe("application/pdf");
  });
  it("qualquer outro (html, svg, executável, vazio) vira octet-stream", () => {
    for (const x of ["text/html", "image/svg+xml", "application/x-msdownload", "", null, undefined])
      expect(mimeSeguro(x)).toBe("application/octet-stream");
  });
});

describe("nomeDaMidia", () => {
  it("usa o nome original ou gera um", () => {
    expect(nomeDaMidia("documento", "application/pdf", "Contrato Maria.pdf")).toBe("Contrato Maria.pdf");
    expect(nomeDaMidia("imagem", "image/jpeg")).toBe("imagem.jpg");
    expect(nomeDaMidia("audio", "audio/ogg", "  ")).toBe("audio.ogg");
    expect(nomeDaMidia("documento", "application/octet-stream")).toBe("documento");
  });
});

describe("formaDeEnvio", () => {
  it("foto, vídeo ou documento", () => {
    expect(formaDeEnvio("image/png")).toBe("imagem");
    expect(formaDeEnvio("video/mp4")).toBe("video");
    expect(formaDeEnvio("application/vnd.ms-excel")).toBe("documento");
    expect(formaDeEnvio("text/csv")).toBe("documento");
    expect(formaDeEnvio("audio/webm")).toBe("audio");
    expect(formaDeEnvio("audio/mpeg")).toBe("audio");
  });
});

describe("mensagem de voz", () => {
  it("só o que o microfone do CRM gravou vai como voz", () => {
    expect(ehMensagemDeVoz("mensagem-de-voz.webm")).toBe(true);
    expect(ehMensagemDeVoz("Mensagem-de-Voz.m4a")).toBe(true);
    expect(ehMensagemDeVoz("musica.mp3")).toBe(false);
  });
  it("voz sempre converte; áudio comum só quando o celular não toca o formato", () => {
    expect(precisaConverter("audio/ogg", true)).toBe(true);
    expect(precisaConverter("audio/webm", true)).toBe(true);
    expect(precisaConverter("audio/mpeg", false)).toBe(false);
    expect(precisaConverter("audio/mp4", false)).toBe(false);
    expect(precisaConverter("audio/ogg; codecs=opus", false)).toBe(false);
    expect(precisaConverter("audio/webm", false)).toBe(true);
  });
});
