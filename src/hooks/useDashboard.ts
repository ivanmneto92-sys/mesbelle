import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { DateRange } from "@/hooks/useDateRange";

// Status que o lead recebe quando a venda fecha (fechar_venda() no banco).
// Antes a conversão procurava "convertido/fechado/aprovado", que nunca
// existiram no funil — o KPI ficava sempre em 0%.

// Limites do dia no fuso de Brasília. Sem o fuso, o Postgres lia
// "2026-11-19T00:00:00" como UTC e tudo depois das 21h caía no dia seguinte.
const inicioDiaBR = (dia: string) => `${dia}T00:00:00-03:00`;
const fimDiaBR = (dia: string) => `${dia}T23:59:59.999-03:00`;

export interface AgendamentoNovoCliente {
  id: string;
  clienteNome: string;
  dataHora: string;
}

export interface LeadResumo {
  id: string;
  nome: string;
  statusFunil: string;
  criadoEm: string;
}

export interface DashboardKpi {
  faturamentoPeriodo: number;
  volumeLeads: number;
  leadsLista: LeadResumo[];
  agendamentos: number;
  agendamentosLista: AgendamentoNovoCliente[];
  alugueis: number;
  ticketMedio: number;
  conversaoPorAgendamento: number; // 0-100 (percentual)
  custoPorAgendamento: number;
  custoDeAquisicao: number;
  // mantidos para não quebrar outros componentes
  faturamentoHoje: number;
  faturamentoOntem: number;
  agendamentosHoje: number;
  leadsNovosHoje: number;
  entregasPendentes: number;
  entregasAtrasadas: number;
  conversaoMes: number;
}

const emptyKpi: DashboardKpi = {
  faturamentoPeriodo: 0, volumeLeads: 0, leadsLista: [], agendamentos: 0, agendamentosLista: [], alugueis: 0,
  ticketMedio: 0, conversaoPorAgendamento: 0, custoPorAgendamento: 0, custoDeAquisicao: 0,
  faturamentoHoje: 0, faturamentoOntem: 0, agendamentosHoje: 0, leadsNovosHoje: 0,
  entregasPendentes: 0, entregasAtrasadas: 0, conversaoMes: 0,
};

const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => {
  const d = new Date(); d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
};
const monthStart = () => {
  const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
};

// Lead convertido = já alugou: status "compareceu_alugou" (o único status de
// fechamento que existe no funil) ou marcado como enviado ao comercial.
const foiConvertido = (l: { status_funil: string; enviado_comercial: boolean }) =>
  l.status_funil === "compareceu_alugou" || l.status_funil === "contrato_assinado" || l.enviado_comercial === true;

export function useDashboard(range: DateRange) {
  const [kpis, setKpis] = useState<DashboardKpi>(emptyKpi);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const hoje = today();
    const ontem = yesterday();
    const ms = monthStart();

    const [
      receitasHojeRes, leadsNovosRes, leadsMesRes, logisticaRes,
      txPeriodoRes, leadsPeriodoRes, agendamentosPeriodoRes, agendamentosHojeRes, negociosPeriodoRes,
    ] = await Promise.all([
      supabase.from("transacoes_financeiras").select("valor, data, tipo").gte("data", ontem).lte("data", hoje).eq("tipo", "entrada"),
      supabase.from("leads").select("id", { count: "exact", head: true }).eq("criado_em", hoje),
      supabase.from("leads").select("id, status_funil, enviado_comercial, criado_em").gte("criado_em", ms),
      supabase.from("alugueis_logistica").select("id, status_logistica"),
      // KPIs do período selecionado
      supabase.from("transacoes_financeiras").select("valor, data, tipo").gte("data", range.from).lte("data", range.to),
      supabase.from("leads").select("id, nome, status_funil, enviado_comercial, criado_em").gte("criado_em", range.from).lte("criado_em", range.to),
      // Agendamentos: só conta tipo "visita" — é o indicador comercial de
      // quantas clientes novas vieram conhecer o ateliê; prova, retirada,
      // ajuste e devolução são agendamentos de quem já comprou, não leads em
      // prospecção, então inflavam esse número.
      // Filtra por criado_em (quando o agendamento foi marcado), não por
      // data_hora (quando a visita vai acontecer): o card responde "quantos
      // agendamentos conseguimos hoje", não "quantas visitas tem na agenda
      // hoje" — por isso um agendamento marcado hoje conta hoje mesmo que a
      // visita em si só vá acontecer daqui a semanas.
      supabase.from("agendamentos").select("id, cliente_nome, data_hora, lead_id").eq("tipo", "visita").gte("criado_em", inicioDiaBR(range.from)).lte("criado_em", fimDiaBR(range.to)),
      supabase.from("agendamentos").select("id", { count: "exact", head: true }).gte("data_hora", inicioDiaBR(hoje)).lte("data_hora", fimDiaBR(hoje)),
      // Aluguéis: negócios aprovados no período — é o clique em "Confirmar
      // aluguel" no Minha Venda que cria o negócio com status "aprovado",
      // então esse é o momento real de contar um aluguel (não a data de
      // retirada da peça, que pode cair num período diferente ou nem ter
      // sido preenchida ainda).
      // Conta no momento em que a venda FECHOU (assinatura do contrato →
      // aprovado_em), não quando a vendedora começou a montá-la.
      supabase.from("negocios").select("id, status_negociacao, aprovado_em").eq("status_negociacao", "aprovado").gte("aprovado_em", inicioDiaBR(range.from)).lte("aprovado_em", fimDiaBR(range.to)),
    ]);

    // KPI: Faturamento (hoje/ontem — widgets fixos)
    const receitas = (receitasHojeRes.data ?? []) as Array<{ valor: number; data: string }>;
    const faturamentoHoje = receitas.filter(r => r.data === hoje).reduce((s, r) => s + Number(r.valor), 0);
    const faturamentoOntem = receitas.filter(r => r.data === ontem).reduce((s, r) => s + Number(r.valor), 0);

    const leadsNovosHoje = leadsNovosRes.count ?? 0;

    // KPI: Logística
    const logistica = (logisticaRes.data ?? []) as Array<{ id: string; status_logistica: string }>;
    const entregasPendentes = logistica.filter(l => ["para_enviar", "em_transito", "entregue"].includes(l.status_logistica)).length;
    const entregasAtrasadas = logistica.filter(l => l.status_logistica === "atrasado").length;

    // KPI: Conversão do mês
    const leadsMes = (leadsMesRes.data ?? []) as Array<{ status_funil: string; enviado_comercial: boolean }>;
    const convertidosMes = leadsMes.filter(foiConvertido).length;
    const conversaoMes = leadsMes.length > 0 ? (convertidosMes / leadsMes.length) * 100 : 0;

    // === KPIs do período selecionado ===
    const txPeriodo = (txPeriodoRes.data ?? []) as Array<{ valor: number; data: string; tipo: string }>;
    const faturamentoPeriodo = txPeriodo.filter(t => t.tipo === "entrada").reduce((s, t) => s + Number(t.valor), 0);
    const despesasPeriodo = txPeriodo.filter(t => t.tipo === "saida").reduce((s, t) => s + Number(t.valor), 0);

    const leadsPeriodo = (leadsPeriodoRes.data ?? []) as Array<{ id: string; nome: string; status_funil: string; enviado_comercial: boolean; criado_em: string }>;
    const volumeLeads = leadsPeriodo.length;
    const leadsLista: LeadResumo[] = leadsPeriodo
      .map((l) => ({ id: l.id, nome: l.nome, statusFunil: l.status_funil, criadoEm: l.criado_em }))
      .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));

    // Só conta visita de cliente novo: a primeira visita que aquele lead já
    // fez (ou sem lead vinculado, cliente digitado na hora — também é
    // novo por definição). Uma 2ª/3ª visita do mesmo lead não é um novo
    // cliente chegando, é alguém que já estava em conversa voltando.
    const visitasPeriodo = (agendamentosPeriodoRes.data ?? []) as Array<{ id: string; cliente_nome: string; data_hora: string; lead_id: string | null }>;
    const leadIdsComVisita = [...new Set(visitasPeriodo.map((v) => v.lead_id).filter((id): id is string => !!id))];
    const primeiraVisitaPorLead = new Map<string, string>();
    if (leadIdsComVisita.length > 0) {
      const { data: historicoVisitas } = await supabase
        .from("agendamentos")
        .select("lead_id, data_hora")
        .eq("tipo", "visita")
        .in("lead_id", leadIdsComVisita);
      for (const v of (historicoVisitas ?? []) as Array<{ lead_id: string; data_hora: string }>) {
        const atual = primeiraVisitaPorLead.get(v.lead_id);
        if (!atual || v.data_hora < atual) primeiraVisitaPorLead.set(v.lead_id, v.data_hora);
      }
    }
    const visitasNovoCliente = visitasPeriodo.filter((v) => {
      if (!v.lead_id) return true;
      return primeiraVisitaPorLead.get(v.lead_id) === v.data_hora;
    });
    // Conversão por agendamento: das visitas novas do período, quantas já
    // viraram aluguel (lead convertido). Antes dividia leads convertidos por
    // visitas — populações diferentes — e o filtro de status nunca batia.
    const leadIdsVisitaNova = visitasNovoCliente.map((v) => v.lead_id).filter((id): id is string => !!id);
    let convertidosPeriodo = 0;
    if (leadIdsVisitaNova.length > 0) {
      const { data: leadsVisita } = await supabase
        .from("leads")
        .select("id, status_funil, enviado_comercial")
        .in("id", leadIdsVisitaNova);
      convertidosPeriodo = ((leadsVisita ?? []) as Array<{ status_funil: string; enviado_comercial: boolean }>).filter(foiConvertido).length;
    }
    const agendamentosLista: AgendamentoNovoCliente[] = visitasNovoCliente
      .map((v) => ({ id: v.id, clienteNome: v.cliente_nome, dataHora: v.data_hora }))
      .sort((a, b) => b.dataHora.localeCompare(a.dataHora));

    const agendamentos = agendamentosLista.length;
    const negociosAprovados = (negociosPeriodoRes.data ?? []).length;

    const ticketMedio = negociosAprovados > 0 ? faturamentoPeriodo / negociosAprovados : 0;
    const conversaoPorAgendamento = agendamentos > 0 ? (convertidosPeriodo / agendamentos) * 100 : 0;
    const custoPorAgendamento = agendamentos > 0 ? despesasPeriodo / agendamentos : 0;
    const custoDeAquisicao = volumeLeads > 0 ? despesasPeriodo / volumeLeads : 0;

    setKpis({
      faturamentoPeriodo, volumeLeads, leadsLista, agendamentos, agendamentosLista, alugueis: negociosAprovados,
      ticketMedio, conversaoPorAgendamento, custoPorAgendamento, custoDeAquisicao,
      faturamentoHoje, faturamentoOntem, agendamentosHoje: agendamentosHojeRes.count ?? 0,
      leadsNovosHoje, entregasPendentes, entregasAtrasadas, conversaoMes,
    });
    setLoading(false);
  }, [range.from, range.to]);

  useEffect(() => {
    load();
  }, [load]);

  // Realtime — recarrega ao detectar mudanças nas tabelas que alimentam o dashboard
  useEffect(() => {
    const channel = supabase
      .channel(`dashboard_${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "alugueis_logistica" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "transacoes_financeiras" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "negocios" }, () => load())
      .on("postgres_changes", { event: "*", schema: "public", table: "agendamentos" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  return { kpis, loading };
}
