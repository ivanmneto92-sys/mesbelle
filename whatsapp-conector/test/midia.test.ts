import { describe, expect, it } from "vitest";
import { formaDeEnvio, mimeSeguro, nomeDaMidia } from "../src/midia";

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
  });
});
