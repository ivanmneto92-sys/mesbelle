import { describe, expect, it } from "vitest";
import {
  LARGURA_NO, MODELOS_EXEMPLO, alturaNo, escolherOpcao, estadoInicial, fluxoDoMenu, renderizar, simularMensagem, validarFluxo,
  type ContextoSimulacao, type Fluxo,
} from "./roboFluxo";

const ctx: ContextoSimulacao = {
  nome: "Ana Souza", telefone: "5531999999999", noExpediente: true, etapaCrm: "novo_lead", temAgendamento: false,
  naoEntendi: "Não entendi", transferencia: "Vou te passar para a equipe",
};

const fluxo: Fluxo = {
  nos: [
    { id: "inicio", tipo: "inicio", x: 0, y: 0, dados: {} },
    { id: "oi", tipo: "mensagem", x: 0, y: 0, dados: { texto: "Oi, {nome}!" } },
    { id: "menu", tipo: "menu", x: 0, y: 0, dados: { texto: "Escolha:", opcoes: [{ id: "a", titulo: "Agendar visita" }, { id: "b", titulo: "Equipe" }] } },
    { id: "data", tipo: "pergunta", x: 0, y: 0, dados: { texto: "Qual a data?", variavel: "data_evento", campo_lead: "data_evento" } },
    { id: "mover", tipo: "etapa", x: 0, y: 0, dados: { etapa: "em_atendimento" } },
    { id: "ok", tipo: "atendente", x: 0, y: 0, dados: { texto: "Anotado {data_evento}!" } },
    { id: "eq", tipo: "atendente", x: 0, y: 0, dados: { texto: "Chamando a equipe" } },
  ],
  ligacoes: [
    { de: "inicio", saida: "proximo", para: "oi" },
    { de: "oi", saida: "proximo", para: "menu" },
    { de: "menu", saida: "a", para: "data" },
    { de: "menu", saida: "b", para: "eq" },
    { de: "data", saida: "proximo", para: "mover" },
    { de: "mover", saida: "proximo", para: "ok" },
  ],
};

describe("roboFluxo", () => {
  it("valida um fluxo correto", () => {
    expect(validarFluxo(fluxo)).toEqual([]);
  });

  it("aponta início solto e ligação inválida", () => {
    const ruim: Fluxo = { nos: [{ id: "inicio", tipo: "inicio", x: 0, y: 0, dados: {} }], ligacoes: [{ de: "inicio", saida: "proximo", para: "x" }] };
    expect(validarFluxo(ruim).join(" ")).toMatch(/não existe/);
    expect(validarFluxo({ nos: ruim.nos, ligacoes: [] }).join(" ")).toMatch(/Ligue o bloco Início/);
  });

  it("troca variáveis no texto", () => {
    expect(renderizar("Oi {nome}, {data} ({nome_completo})", ctx, { data: "20/03" })).toBe("Oi Ana, 20/03 (Ana Souza)");
  });

  it("escolhe opção pelo número ou pelo título", () => {
    const menu = fluxo.nos[2];
    expect(escolherOpcao(menu, "1")?.id).toBe("a");
    expect(escolherOpcao(menu, "opção 2")?.id).toBe("b");
    expect(escolherOpcao(menu, "agendar VISITA")?.id).toBe("a");
    expect(escolherOpcao(menu, "7")).toBeNull();
  });

  it("percorre o fluxo do início até passar para a equipe", () => {
    let r = simularMensagem(fluxo, ctx, estadoInicial(), "olá");
    expect(r.envios).toEqual(["Oi, Ana!", "Escolha:\n\n1 - Agendar visita\n2 - Equipe"]);
    expect(r.estado.no).toBe("menu");

    r = simularMensagem(fluxo, ctx, r.estado, "1");
    expect(r.envios).toEqual(["Qual a data?"]);

    r = simularMensagem(fluxo, ctx, r.estado, "20/03/2027");
    expect(r.envios).toEqual(["Anotado 20/03/2027!"]);
    expect(r.estado.situacao).toBe("atendente");
    expect(r.estado.etapaCrm).toBe("em_atendimento");

    expect(simularMensagem(fluxo, ctx, r.estado, "oi?").envios).toEqual([]);
  });

  it("não entendeu: avisa uma vez e na segunda passa para a equipe", () => {
    let r = simularMensagem(fluxo, ctx, estadoInicial(), "olá");
    r = simularMensagem(fluxo, ctx, r.estado, "banana");
    expect(r.envios[0]).toMatch(/^Não entendi/);
    r = simularMensagem(fluxo, ctx, r.estado, "banana de novo");
    expect(r.envios).toEqual(["Vou te passar para a equipe"]);
    expect(r.estado.situacao).toBe("atendente");
  });

  it("condição divide o caminho", () => {
    const f: Fluxo = {
      nos: [
        { id: "inicio", tipo: "inicio", x: 0, y: 0, dados: {} },
        { id: "c", tipo: "condicao", x: 0, y: 0, dados: { regra: "palavra", palavras: "preço, valor" } },
        { id: "s", tipo: "fim", x: 0, y: 0, dados: { texto: "Sim" } },
        { id: "n", tipo: "fim", x: 0, y: 0, dados: { texto: "Não" } },
      ],
      ligacoes: [
        { de: "inicio", saida: "proximo", para: "c" },
        { de: "c", saida: "sim", para: "s" },
        { de: "c", saida: "nao", para: "n" },
      ],
    };
    expect(simularMensagem(f, ctx, estadoInicial(), "Qual o PREÇO?").envios).toEqual(["Sim"]);
    expect(simularMensagem(f, ctx, estadoInicial(), "oi").envios).toEqual(["Não"]);
  });

  it("converte o menu antigo num fluxo válido", () => {
    const f = fluxoDoMenu({
      boas_vindas: "Olá!", horario: "sempre", fora_expediente: "Fechado",
      opcoes: [{ titulo: "Prova", resposta: "Ok", atendente: true }, { titulo: "Info", resposta: "Info aqui", atendente: false }],
    });
    expect(validarFluxo(f)).toEqual([]);
    const r = simularMensagem(f, { ...ctx, noExpediente: false }, estadoInicial(), "oi");
    expect(r.envios).toEqual(["Fechado", "Olá!\n\n1 - Prova\n2 - Info"]);
  });
});

describe("modelos e organizar", () => {
  it("todos os modelos de exemplo são válidos", () => {
    for (const m of MODELOS_EXEMPLO) {
      const f = m.criar();
      const erros = validarFluxo(f).filter((e) => m.id !== "branco" || !/Ligue o bloco Início/.test(e));
      expect(erros, m.nome).toEqual([]);
    }
  });

  it("organizar não sobrepõe blocos", () => {
    const f = MODELOS_EXEMPLO[2].criar();
    for (const a of f.nos) for (const b of f.nos) {
      if (a.id >= b.id) continue;
      const juntosX = Math.abs(a.x - b.x) < LARGURA_NO;
      const juntosY = a.y < b.y + alturaNo(b) && b.y < a.y + alturaNo(a);
      expect(juntosX && juntosY, `${a.id} x ${b.id}`).toBe(false);
    }
  });
});
