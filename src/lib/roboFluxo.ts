// Fluxo em nós do Robô de Atendimento do WhatsApp.
//
// O fluxo é um desenho (nós + ligações) guardado em whatsapp_robo_config.fluxo.
// Quem executa de verdade é o banco (whatsapp_robo_processar, migration
// 20261215120000_whatsapp_robo_fluxo.sql). Este arquivo tem os tipos, a
// validação (a mesma regra do banco, para avisar antes de salvar) e um
// simulador com a mesma lógica, usado no botão "Testar fluxo".

export type TipoNo = "inicio" | "mensagem" | "menu" | "pergunta" | "condicao" | "etapa" | "atendente" | "fim";
export type RegraCondicao = "expediente" | "palavra" | "etapa" | "tem_agendamento";
export type CampoLead = "" | "nome" | "email" | "tipo_evento" | "data_evento";

export interface OpcaoMenu { id: string; titulo: string }

export interface DadosNo {
  texto?: string;
  opcoes?: OpcaoMenu[];
  variavel?: string;
  campo_lead?: CampoLead;
  regra?: RegraCondicao;
  palavras?: string;
  etapa?: string;
}

export interface NoFluxo { id: string; tipo: TipoNo; x: number; y: number; dados: DadosNo }
export interface LigacaoFluxo { de: string; saida: string; para: string }
export interface Fluxo { nos: NoFluxo[]; ligacoes: LigacaoFluxo[] }

export const LIMITE_NOS = 80;
export const LIMITE_TEXTO = 1000;
export const MAX_PASSOS = 25;
export const MAX_ENVIOS_POR_VEZ = 5;

export const INFO_NO: Record<TipoNo, { titulo: string; descricao: string; cor: string }> = {
  inicio: { titulo: "Início", descricao: "Quando a cliente manda mensagem", cor: "#16a34a" },
  mensagem: { titulo: "Mensagem", descricao: "Envia um texto e segue", cor: "#0284c7" },
  menu: { titulo: "Menu de opções", descricao: "Lista numerada e espera a escolha", cor: "#7c3aed" },
  pergunta: { titulo: "Pergunta", descricao: "Pergunta, guarda a resposta e segue", cor: "#db2777" },
  condicao: { titulo: "Condição", descricao: "Divide o caminho em Sim / Não", cor: "#d97706" },
  etapa: { titulo: "Mover no CRM", descricao: "Muda a etapa da cliente no CRM", cor: "#0d9488" },
  atendente: { titulo: "Passar para a equipe", descricao: "Robô para e a equipe assume", cor: "#dc2626" },
  fim: { titulo: "Encerrar", descricao: "Termina o fluxo", cor: "#475569" },
};

export const ROTULO_CAMPO_LEAD: Record<Exclude<CampoLead, "">, string> = {
  nome: "Nome", email: "E-mail", tipo_evento: "Tipo de evento", data_evento: "Data do evento",
};

export const ROTULO_REGRA: Record<RegraCondicao, string> = {
  expediente: "Está no horário de expediente?",
  palavra: "A última mensagem tem alguma destas palavras?",
  etapa: "A cliente está nesta etapa do CRM?",
  tem_agendamento: "A cliente tem horário marcado?",
};

/** Saídas (pontos de ligação) de cada nó, na ordem em que aparecem. */
export function saidasDoNo(no: NoFluxo): { id: string; rotulo: string }[] {
  switch (no.tipo) {
    case "inicio": case "mensagem": case "pergunta": case "etapa":
      return [{ id: "proximo", rotulo: "" }];
    case "menu":
      return [
        ...(no.dados.opcoes ?? []).map((o, i) => ({ id: o.id, rotulo: `${i + 1} - ${o.titulo || "opção"}` })),
        { id: "invalida", rotulo: "Não entendeu" },
      ];
    case "condicao":
      return [{ id: "sim", rotulo: "Sim" }, { id: "nao", rotulo: "Não" }];
    default:
      return [];
  }
}

export const novoId = (prefixo = "n") => `${prefixo}${Math.random().toString(36).slice(2, 9)}`;

export function noPadrao(tipo: TipoNo, x: number, y: number): NoFluxo {
  const id = tipo === "inicio" ? "inicio" : novoId();
  const dados: DadosNo = {
    mensagem: { texto: "Olá, {nome}! 💛" },
    menu: { texto: "Como posso te ajudar? Responda com o número:", opcoes: [{ id: novoId("o"), titulo: "Agendar uma visita" }, { id: novoId("o"), titulo: "Falar com a equipe" }] },
    pergunta: { texto: "Qual a data do seu evento?", variavel: "data_evento", campo_lead: "data_evento" as CampoLead },
    condicao: { regra: "expediente" as RegraCondicao },
    etapa: { etapa: "em_atendimento" },
    atendente: { texto: "Uma pessoa da nossa equipe vai continuar seu atendimento por aqui. 💛" },
    fim: { texto: "" },
    inicio: {},
  }[tipo];
  return { id, tipo, x, y, dados };
}

/** Fluxo inicial equivalente ao menu simples que o robô já tinha. */
export function fluxoDoMenu(cfg: {
  boas_vindas: string; opcoes: { titulo: string; resposta: string; atendente: boolean }[];
  fora_expediente: string; horario: string;
}): Fluxo {
  const nos: NoFluxo[] = [];
  const ligacoes: LigacaoFluxo[] = [];
  nos.push({ id: "inicio", tipo: "inicio", x: 0, y: 160, dados: {} });
  const cond: NoFluxo = { id: "cond_exp", tipo: "condicao", x: 240, y: 160, dados: { regra: "expediente" } };
  const fora: NoFluxo = { id: "msg_fora", tipo: "mensagem", x: 480, y: 320, dados: { texto: cfg.fora_expediente } };
  const opcoes = cfg.opcoes.map((o) => ({ id: novoId("o"), titulo: o.titulo }));
  const menu: NoFluxo = { id: "menu", tipo: "menu", x: 720, y: 160, dados: { texto: cfg.boas_vindas, opcoes } };
  nos.push(cond, fora, menu);
  ligacoes.push({ de: "inicio", saida: "proximo", para: cond.id });
  ligacoes.push({ de: cond.id, saida: "sim", para: menu.id });
  ligacoes.push({ de: cond.id, saida: "nao", para: fora.id });
  ligacoes.push({ de: fora.id, saida: "proximo", para: menu.id });
  cfg.opcoes.forEach((o, i) => {
    const resp: NoFluxo = {
      id: novoId(), tipo: o.atendente ? "atendente" : "mensagem", x: 1000, y: i * 140, dados: { texto: o.resposta },
    };
    nos.push(resp);
    ligacoes.push({ de: menu.id, saida: opcoes[i].id, para: resp.id });
  });
  return { nos, ligacoes };
}

// ── Validação (mesmas regras de whatsapp_robo_salvar_fluxo) ──────────────────

const listaMenu = (no: NoFluxo) => (no.dados.opcoes ?? []).map((o, i) => `${i + 1} - ${o.titulo.trim()}`).join("\n");
export const textoDoMenu = (no: NoFluxo) => `${(no.dados.texto ?? "").trim()}\n\n${listaMenu(no)}`;

export function validarFluxo(f: Fluxo): string[] {
  const erros: string[] = [];
  const ids = new Set<string>();
  if (f.nos.length > LIMITE_NOS) erros.push(`O fluxo pode ter no máximo ${LIMITE_NOS} blocos.`);
  const inicios = f.nos.filter((n) => n.tipo === "inicio");
  if (inicios.length !== 1) erros.push("O fluxo precisa de exatamente um bloco Início.");
  for (const n of f.nos) {
    const nome = `"${INFO_NO[n.tipo]?.titulo ?? n.tipo}"`;
    if (ids.has(n.id)) erros.push(`Bloco repetido: ${n.id}.`);
    ids.add(n.id);
    const texto = (n.dados.texto ?? "").trim();
    if (["mensagem", "menu", "pergunta"].includes(n.tipo) && !texto) erros.push(`Um bloco ${nome} está sem texto.`);
    if (texto.length > LIMITE_TEXTO) erros.push(`Um bloco ${nome} tem texto com mais de ${LIMITE_TEXTO} caracteres.`);
    if (n.tipo === "menu") {
      const ops = n.dados.opcoes ?? [];
      if (ops.length < 1 || ops.length > 9) erros.push("Cada menu precisa ter de 1 a 9 opções.");
      if (ops.some((o) => !o.titulo.trim() || o.titulo.trim().length > 60)) erros.push("Toda opção do menu precisa de um título (até 60 caracteres).");
      if (textoDoMenu(n).length > LIMITE_TEXTO) erros.push("Um menu ficou longo demais para uma mensagem (máx. 1000 caracteres).");
    }
    if (n.tipo === "pergunta" && !/^[a-z0-9_]{1,30}$/.test(n.dados.variavel ?? "")) {
      erros.push("Toda pergunta precisa de um nome de variável (letras minúsculas, números e _).");
    }
    if (n.tipo === "condicao") {
      if (!n.dados.regra) erros.push("Um bloco Condição está sem regra.");
      if (n.dados.regra === "palavra" && !(n.dados.palavras ?? "").trim()) erros.push("Uma condição de palavras está sem palavras.");
      if (n.dados.regra === "etapa" && !n.dados.etapa) erros.push("Uma condição de etapa está sem a etapa.");
    }
    if (n.tipo === "etapa" && !n.dados.etapa) erros.push("Um bloco Mover no CRM está sem a etapa.");
  }
  const vistos = new Set<string>();
  for (const l of f.ligacoes) {
    const de = f.nos.find((n) => n.id === l.de);
    if (!de || !ids.has(l.para)) { erros.push("Há uma ligação para um bloco que não existe."); continue; }
    if (!saidasDoNo(de).some((s) => s.id === l.saida)) erros.push("Há uma ligação saindo de um ponto que não existe.");
    const chave = `${l.de}:${l.saida}`;
    if (vistos.has(chave)) erros.push("Uma saída só pode ir para um bloco.");
    vistos.add(chave);
  }
  const inicio = inicios[0];
  if (inicio && !f.ligacoes.some((l) => l.de === inicio.id)) erros.push("Ligue o bloco Início ao primeiro passo do fluxo.");
  return [...new Set(erros)];
}

// ── Simulador (mesma lógica do banco) ────────────────────────────────────────

export interface ContextoSimulacao {
  nome: string;
  telefone: string;
  noExpediente: boolean;
  etapaCrm: string;
  temAgendamento: boolean;
  /** Mensagens de "não entendi" e de transferência (as do robô). */
  naoEntendi: string;
  transferencia: string;
}

export interface EstadoSimulacao {
  situacao: "novo" | "aguardando" | "atendente" | "fim";
  no?: string;
  erros: number;
  variaveis: Record<string, string>;
  etapaCrm: string;
}

export interface ResultadoPasso { estado: EstadoSimulacao; envios: string[]; eventos: string[] }

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function renderizar(texto: string, ctx: { nome: string; telefone: string }, vars: Record<string, string>): string {
  const primeiro = ctx.nome.trim().split(/\s+/)[0] ?? "";
  return texto.replace(/\{([a-z0-9_]+)\}/g, (m, k: string) => {
    if (k === "nome") return primeiro;
    if (k === "nome_completo") return ctx.nome.trim();
    if (k === "telefone") return ctx.telefone;
    return vars[k] ?? "";
  }).trim();
}

/** Qual opção do menu a resposta escolheu: pelo número ou pelo título. */
export function escolherOpcao(no: NoFluxo, resposta: string): OpcaoMenu | null {
  const ops = no.dados.opcoes ?? [];
  const t = semAcento(resposta);
  const num = t.match(/^(?:opcao\s*)?(\d{1,2})\s*[).-]?$/)?.[1];
  if (num) return ops[Number(num) - 1] ?? null;
  return ops.find((o) => semAcento(o.titulo) === t) ?? null;
}

function avaliar(no: NoFluxo, ctx: ContextoSimulacao, estado: EstadoSimulacao, ultima: string): boolean {
  switch (no.dados.regra) {
    case "expediente": return ctx.noExpediente;
    case "palavra": {
      const t = semAcento(ultima);
      return (no.dados.palavras ?? "").split(",").map(semAcento).filter(Boolean).some((p) => t.includes(p));
    }
    case "etapa": return estado.etapaCrm === no.dados.etapa;
    case "tem_agendamento": return ctx.temAgendamento;
    default: return false;
  }
}

/** Roda o fluxo a partir de um nó até parar (esperando resposta, passando para a equipe ou no fim). */
function executar(f: Fluxo, inicio: string | undefined, ctx: ContextoSimulacao, estado: EstadoSimulacao, ultima: string): ResultadoPasso {
  const envios: string[] = [];
  const eventos: string[] = [];
  let atual = inicio;
  const enviar = (t: string) => { if (t && envios.length < MAX_ENVIOS_POR_VEZ) envios.push(t); };
  const proximo = (de: string, saida: string) => f.ligacoes.find((l) => l.de === de && l.saida === saida)?.para;

  for (let passo = 0; passo < MAX_PASSOS; passo++) {
    const no = f.nos.find((n) => n.id === atual);
    if (!no) break;
    const r = (t?: string) => renderizar(t ?? "", ctx, estado.variaveis);
    switch (no.tipo) {
      case "inicio": atual = proximo(no.id, "proximo"); continue;
      case "mensagem": enviar(r(no.dados.texto)); atual = proximo(no.id, "proximo"); continue;
      case "menu":
        enviar(`${r(no.dados.texto)}\n\n${listaMenu(no)}`);
        return { estado: { ...estado, situacao: "aguardando", no: no.id, erros: 0 }, envios, eventos };
      case "pergunta":
        enviar(r(no.dados.texto));
        return { estado: { ...estado, situacao: "aguardando", no: no.id, erros: 0 }, envios, eventos };
      case "condicao": {
        const ok = avaliar(no, ctx, estado, ultima);
        eventos.push(`Condição: ${ok ? "Sim" : "Não"}`);
        atual = proximo(no.id, ok ? "sim" : "nao");
        continue;
      }
      case "etapa":
        if (no.dados.etapa) { estado = { ...estado, etapaCrm: no.dados.etapa }; eventos.push(`Movida para a etapa "${no.dados.etapa}" no CRM`); }
        atual = proximo(no.id, "proximo");
        continue;
      case "atendente":
        enviar(r(no.dados.texto));
        eventos.push("Passou para a equipe: o robô para nesta conversa");
        return { estado: { ...estado, situacao: "atendente", no: undefined }, envios, eventos };
      case "fim":
        enviar(r(no.dados.texto));
        eventos.push("Fluxo encerrado");
        return { estado: { ...estado, situacao: "fim", no: undefined }, envios, eventos };
    }
  }
  if (atual && f.nos.some((n) => n.id === atual)) eventos.push("Parou: passos demais (o fluxo tem um ciclo sem pergunta?)");
  else eventos.push("Fim do caminho (bloco sem ligação)");
  return { estado: { ...estado, situacao: "fim", no: undefined }, envios, eventos };
}

/** Processa uma mensagem da cliente, igual ao banco. */
export function simularMensagem(f: Fluxo, ctx: ContextoSimulacao, estado: EstadoSimulacao, mensagem: string): ResultadoPasso {
  if (estado.situacao === "atendente" || estado.situacao === "fim") {
    return { estado, envios: [], eventos: ["Robô em silêncio nesta conversa (a equipe assume ou o fluxo terminou)"] };
  }
  if (estado.situacao === "novo") {
    return executar(f, f.nos.find((n) => n.tipo === "inicio")?.id, ctx, { ...estado, situacao: "aguardando" }, mensagem);
  }
  const no = f.nos.find((n) => n.id === estado.no);
  if (!no) return executar(f, f.nos.find((n) => n.tipo === "inicio")?.id, ctx, estado, mensagem);
  const proximo = (saida: string) => f.ligacoes.find((l) => l.de === no.id && l.saida === saida)?.para;

  if (no.tipo === "pergunta") {
    const variaveis = { ...estado.variaveis, [no.dados.variavel ?? "resposta"]: mensagem.trim().slice(0, 300) };
    const eventos = no.dados.campo_lead ? [`Guardado em ${ROTULO_CAMPO_LEAD[no.dados.campo_lead]} da cliente`] : [];
    const r = executar(f, proximo("proximo"), ctx, { ...estado, variaveis }, mensagem);
    return { ...r, eventos: [...eventos, ...r.eventos] };
  }
  if (no.tipo === "menu") {
    if (["0", "menu", "voltar"].includes(semAcento(mensagem))) return executar(f, no.id, ctx, estado, mensagem);
    const op = escolherOpcao(no, mensagem);
    if (op) return executar(f, proximo(op.id), ctx, estado, mensagem);
    const destino = proximo("invalida");
    if (destino) return executar(f, destino, ctx, estado, mensagem);
    if (estado.erros >= 1) {
      return { estado: { ...estado, situacao: "atendente", no: undefined }, envios: [ctx.transferencia], eventos: ["Não entendeu duas vezes: passou para a equipe"] };
    }
    return { estado: { ...estado, erros: estado.erros + 1 }, envios: [`${ctx.naoEntendi}\n\n${listaMenu(no)}`], eventos: [] };
  }
  return executar(f, f.nos.find((n) => n.tipo === "inicio")?.id, ctx, estado, mensagem);
}

export const estadoInicial = (etapaCrm = "novo_lead"): EstadoSimulacao => ({ situacao: "novo", erros: 0, variaveis: {}, etapaCrm });
