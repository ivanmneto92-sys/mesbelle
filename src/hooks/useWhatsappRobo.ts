import { useQuery, useQueryClient } from "@tanstack/react-query";
import { wdb } from "@/lib/whatsapp";
import type { Fluxo } from "@/lib/roboFluxo";

// Robô de Atendimento do WhatsApp (menu de opções). Tudo passa por RPCs que exigem admin.

export interface OpcaoRobo {
  tecla?: string;
  titulo: string;
  resposta: string;
  /** true = depois desta resposta a conversa passa para a equipe e o robô fica quieto */
  atendente: boolean;
}

export interface ConfigRobo {
  ativo: boolean;
  modo_teste: boolean;
  telefones_teste: string[];
  publico: "novos" | "todos";
  horario: "sempre" | "fora_expediente";
  expediente_inicio: string;
  expediente_fim: string;
  expediente_dias: number[];
  boas_vindas: string;
  opcoes: OpcaoRobo[];
  nao_entendi: string;
  transferencia: string;
  fora_expediente: string;
  limite_por_numero_hora: number;
  limite_global_hora: number;
  reinicio_horas: number;
  /** "menu" = menu simples; "fluxo" = fluxo em nós (editor visual). */
  modo: "menu" | "fluxo";
  fluxo: Fluxo;
  /** Modelo cujo desenho está em uso no robô (quando modo = "fluxo"). */
  modelo_ativo: string | null;
  atualizado_em: string | null;
}

export interface ModeloRobo { id: string; nome: string; fluxo: Fluxo; atualizado_em: string }

export interface AtividadeRobo {
  respostas_hoje: number;
  conversas_hoje: number;
  transferidas_hoje: number;
  falhas_hoje: number;
  recentes: Array<{ conversa_id: string; nome: string; texto: string; status: string; criada_em: string }>;
}

async function rpc<T>(nome: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await wdb.rpc(nome, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useRoboConfig() {
  return useQuery({
    queryKey: ["whatsapp-robo", "config"],
    queryFn: () => rpc<ConfigRobo>("whatsapp_robo_obter"),
  });
}

export function useRoboModelos() {
  return useQuery({
    queryKey: ["whatsapp-robo", "modelos"],
    queryFn: () => rpc<ModeloRobo[]>("whatsapp_robo_modelos_listar"),
  });
}

export function useRoboAtividade() {
  return useQuery({
    queryKey: ["whatsapp-robo", "atividade"],
    queryFn: () => rpc<AtividadeRobo>("whatsapp_robo_atividade"),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
}

export function useRoboAcoes() {
  const qc = useQueryClient();
  const atualizar = () => qc.invalidateQueries({ queryKey: ["whatsapp-robo"] });
  return {
    salvar: async (cfg: ConfigRobo) => { await rpc("whatsapp_robo_salvar", { _cfg: cfg }); await atualizar(); },
    ligar: async (ativo: boolean) => { await rpc("whatsapp_robo_ligar", { _ativo: ativo }); await atualizar(); },
    /** Cria (id nulo) ou atualiza um modelo; devolve o id. */
    salvarModelo: async (id: string | null, nome: string, fluxo: Fluxo) => {
      const novo = await rpc<string>("whatsapp_robo_modelo_salvar", { _id: id, _nome: nome, _fluxo: fluxo });
      await atualizar();
      return novo;
    },
    excluirModelo: async (id: string) => { await rpc("whatsapp_robo_modelo_excluir", { _id: id }); await atualizar(); },
    /** Robô passa a usar o modelo (ou volta ao menu simples com null). */
    usarModelo: async (id: string | null) => { await rpc("whatsapp_robo_modelo_usar", { _id: id }); await atualizar(); },
    salvarFluxo: async (fluxo: Fluxo, modo: "menu" | "fluxo") => {
      await rpc("whatsapp_robo_salvar_fluxo", { _fluxo: fluxo, _modo: modo });
      await atualizar();
    },
  };
}

/** Lista numerada que o robô manda (igual à do banco: "1 - Título"). */
export const listaDeOpcoes = (opcoes: OpcaoRobo[]) => opcoes.map((o, i) => `${i + 1} - ${o.titulo.trim()}`).join("\n");

/** Mesma regra do banco (whatsapp_robo_no_expediente), no fuso de São Paulo. */
export function noExpediente(cfg: Pick<ConfigRobo, "expediente_dias" | "expediente_inicio" | "expediente_fim">): boolean {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date());
  const dia = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(partes.find((p) => p.type === "weekday")?.value ?? "") + 1;
  const hora = `${partes.find((p) => p.type === "hour")?.value}:${partes.find((p) => p.type === "minute")?.value}`;
  return cfg.expediente_dias.includes(dia) && hora >= cfg.expediente_inicio.slice(0, 5) && hora < cfg.expediente_fim.slice(0, 5);
}
