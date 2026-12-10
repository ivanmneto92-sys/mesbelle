import { describe, expect, it } from "vitest";
import { chaveTelefone, digitosDoEndereco, e164Br } from "../src/telefone";

describe("chaveTelefone", () => {
  it("ignora 55, formatação e o 9º dígito", () => {
    const k = "1188887777";
    expect(chaveTelefone("5511988887777")).toBe(k);
    expect(chaveTelefone("(11) 98888-7777")).toBe(k);
    expect(chaveTelefone("1188887777")).toBe(k);
    expect(chaveTelefone("551188887777")).toBe(k);
  });
  it("rejeita o que não parece telefone do Brasil", () => {
    expect(chaveTelefone("")).toBeNull();
    expect(chaveTelefone("12345")).toBeNull();
    expect(chaveTelefone(null)).toBeNull();
  });
});

describe("e164Br / digitosDoEndereco", () => {
  it("coloca 55 quando falta", () => {
    expect(e164Br("11988887777")).toBe("5511988887777");
    expect(e164Br("5511988887777")).toBe("5511988887777");
    expect(e164Br("123")).toBeNull();
  });
  it("só aceita endereço de telefone", () => {
    expect(digitosDoEndereco("5511988887777:12@s.whatsapp.net")).toBe("5511988887777");
    expect(digitosDoEndereco("123456@lid")).toBeNull();
    expect(digitosDoEndereco("1203@g.us")).toBeNull();
  });
});
