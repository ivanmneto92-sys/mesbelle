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

describe("lerConteudo com anúncio", () => {
  const ad = {
    title: "Vestidos de festa para alugar", body: "Agende sua prova", mediaType: 1, sourceType: "ad", sourceId: "120210000000",
    sourceUrl: "https://fb.me/abc123", thumbnail: new Uint8Array([255, 216, 255]), ctwaClid: "CLID1", sourceApp: "instagram",
    originalImageUrl: "https://scontent.xx.fbcdn.net/v/foto.jpg",
  };
  it("lê o cartão do anúncio junto com o texto", () => {
    const r = lerConteudo({ extendedTextMessage: { text: "Qual preço desse do anuncio", contextInfo: { externalAdReply: ad } } });
    expect(r?.tipo).toBe("texto");
    expect(r?.texto).toBe("Qual preço desse do anuncio");
    expect(r?.anuncio).toMatchObject({
      origem: "ad", titulo: "Vestidos de festa para alugar", texto: "Agende sua prova", link: "https://fb.me/abc123",
      midia: "imagem", miniatura: "data:image/jpeg;base64,/9j/", imagem_url: "https://scontent.xx.fbcdn.net/v/foto.jpg",
      id_anuncio: "120210000000", app: "instagram", ctwa_clid: "CLID1",
    });
  });
  it("mensagem comum não tem anúncio", () => {
    expect(lerConteudo({ conversation: "Oi" })?.anuncio).toBeUndefined();
  });
  it("ignora link que não é https", () => {
    const r = lerConteudo({ extendedTextMessage: { text: "Oi", contextInfo: { externalAdReply: { title: "X", sourceUrl: "javascript:alert(1)" } } } });
    expect(r?.anuncio?.link).toBeNull();
    expect(r?.anuncio?.titulo).toBe("X");
  });
});
