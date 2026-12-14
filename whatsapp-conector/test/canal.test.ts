import { describe, expect, it } from "vitest";
import { lerConteudo } from "../src/canal";

describe("lerConteudo", () => {
  it("apagar para todos vira aviso com o id da mensagem apagada", () => {
    expect(lerConteudo({ protocolMessage: { type: 0, key: { id: "MID7", remoteJid: "5511988887777@s.whatsapp.net" } } }))
      .toEqual({ tipo: "apagada", texto: "", alvo: "MID7" });
  });
  it("outros avisos do protocolo (edição, histórico…) são ignorados", () => {
    expect(lerConteudo({ protocolMessage: { type: 14, key: { id: "MID7" } } })).toBeNull();
    expect(lerConteudo({ protocolMessage: { type: 0 } })).toBeNull();
  });
  it("texto continua igual", () => {
    expect(lerConteudo({ conversation: "oi" })).toEqual({ tipo: "texto", texto: "oi" });
  });
});
