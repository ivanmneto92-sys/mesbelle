// === CRM de atendimento (página /crm) ===
// Um cartão por cliente (leads.status_funil), 12 etapas. As etapas de agenda
// (agendado → cancelada) ficam sincronizadas com o status do agendamento de
// visita/prova, e o contrato assinado leva para a última — ver a migration
// 20261214180000_crm_atendimento_12_etapas.sql.
export type CaptacaoStatus =
  | "novo_lead"
  | "primeiro_contato"
  | "segundo_contato"
  | "em_atendimento"
  | "nao_respondido"
  | "chamada_finalizada";

// Etapas que também são status do agendamento (tabela agendamentos).
export type AgendamentoStatus =
  | "agendado"
  | "compareceu_alugou"
  | "compareceu_nao_alugou"
  | "reagendada"
  | "cancelada";

export type CrmFunnelStatus = CaptacaoStatus | AgendamentoStatus | "contrato_assinado";

export interface CrmKanbanColumn {
  id: CrmFunnelStatus;
  title: string;
  colorClass: string;
}

export const CRM_KANBAN_COLUMNS: CrmKanbanColumn[] = [
  { id: "novo_lead", title: "Novo Lead", colorClass: "bg-info/20 text-info border-info/30" },
  { id: "primeiro_contato", title: "Primeiro Contato", colorClass: "bg-info/20 text-info border-info/30" },
  { id: "segundo_contato", title: "Segundo Contato", colorClass: "bg-info/20 text-info border-info/30" },
  { id: "em_atendimento", title: "Em Atendimento", colorClass: "bg-accent/20 text-accent-foreground border-accent-foreground/30" },
  { id: "nao_respondido", title: "Não Respondido", colorClass: "bg-muted text-muted-foreground border-border" },
  { id: "chamada_finalizada", title: "Chamada Finalizada", colorClass: "bg-muted text-muted-foreground border-border" },
  { id: "agendado", title: "Agendado", colorClass: "bg-warning/20 text-warning border-warning/30" },
  { id: "compareceu_alugou", title: "Compareceu e Alugou", colorClass: "bg-success/20 text-success border-success/30" },
  { id: "compareceu_nao_alugou", title: "Compareceu e Não Alugou", colorClass: "bg-warning/20 text-warning border-warning/30" },
  { id: "reagendada", title: "Reagendamento", colorClass: "bg-primary/20 text-primary border-primary/30" },
  { id: "cancelada", title: "Cancelada", colorClass: "bg-destructive/20 text-destructive border-destructive/30" },
  { id: "contrato_assinado", title: "Contrato Assinado", colorClass: "bg-success/20 text-success border-success/30" },
];

/** Nome da etapa para exibir (status antigos ou desconhecidos aparecem como vieram). */
export const tituloEtapa = (status: string | null | undefined) =>
  CRM_KANBAN_COLUMNS.find((c) => c.id === status)?.title ?? (status ?? "").replace(/_/g, " ");

// === Lead / Cliente ===
export interface Lead {
  id: string;
  nome: string;
  telefone: string;
  email: string;
  cpf: string;
  endereco: string;
  tipoEvento: string;
  dataEvento: string;
  statusFunil: CrmFunnelStatus;
  notasInternas: string;
  vendedorResponsavel: string;
  criadoEm: string;
  provaData?: string;
  provaHora?: string;
  enviadoComercial?: boolean;
  criadoPor?: string | null;
  atendidoPor?: string | null;
}

export interface MedidasCliente {
  leadId: string;
  busto: string;
  cintura: string;
  quadril: string;
  altura: string;
  salto?: string;
  manequim: string;
}

// === Negócio (Comercial) ===
// aguardando_assinatura: vendedora confirmou o aluguel, a peça está
// pré-reservada (48h) e o contrato espera a assinatura da cliente. A venda só
// vira "aprovado" (fechada) quando o contrato é assinado — ver
// fechar_venda() no banco. "expirado": 48h sem assinatura, peça liberada.
export type StatusNegociacao = "aberto" | "aguardando_assinatura" | "aprovado" | "cancelado" | "expirado";

export interface Negocio {
  id: string;
  clienteId: string;
  clienteNome: string;
  clienteCpf: string;
  clienteTelefone?: string | null;
  clienteEmail?: string | null;
  vestidoNome?: string;
  valorNegociado: number;
  desconto: number;
  metodoPagamento: string;
  statusNegociacao: StatusNegociacao;
  dataEvento: string;
  criadoEm: string;
  vendedorId?: string | null;
  tipoNegocio?: "aluguel" | "primeiro_aluguel";
  aprovadoEm?: string | null;
  reservaExpiraEm?: string | null;
  aprovadoSemAssinaturaMotivo?: string | null;
}

// === Contrato ===
export type ContratoStatus = "pendente" | "assinado" | "cancelado";

export interface Contrato {
  id: string;
  numero: string;
  leadId: string;
  negocioId?: string;
  nomeCliente: string;
  cpfCliente: string;
  dataEvento: string;
  dataCriacao: string;
  valorTotal: number;
  statusAssinatura: ContratoStatus;
  termosTexto: string;
  assinaturaBase64?: string;
  dataAssinatura?: string;
  ipAssinatura?: string;
  userAgentAssinatura?: string;
  signingToken?: string;
  tokenExpiresAt?: string;
  emailCliente?: string;
  vendedorId?: string | null;
}

// Legacy compat — kept for old kanban (removed)
export type FunnelStatus = CrmFunnelStatus;
export const KANBAN_COLUMNS = CRM_KANBAN_COLUMNS;

export interface KanbanColumn {
  id: CrmFunnelStatus;
  title: string;
  colorClass: string;
}
