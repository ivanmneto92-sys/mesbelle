import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, subDays, addDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { Agendamento, NovoAgendamento, TipoAgendamento, StatusAgendamento } from "@/types/agenda";
import { toast } from "sonner";

// ─── Helpers ─────────────────────────────────────────────────────────────────

interface AgendamentoRow {
  id: string;
  tipo: string;
  data_hora: string;
  duracao_minutos: number;
  cliente_nome: string;
  cliente_email: string | null;
  cliente_telefone: string | null;
  negocio_id: string | null;
  lead_id: string | null;
  reserva_id: string | null;
  vestido_id: string | null;
  funcionaria_id: string | null;
  observacoes: string | null;
  status: string;
  criado_em: string;
  vestidos: { nome: string; imagem_url: string | null } | null;
}

function mapRow(row: AgendamentoRow): Agendamento {
  return {
    id: row.id,
    tipo: row.tipo as TipoAgendamento,
    dataHora: row.data_hora,
    duracaoMinutos: row.duracao_minutos,
    clienteNome: row.cliente_nome,
    clienteEmail: row.cliente_email,
    clienteTelefone: row.cliente_telefone,
    negocioId: row.negocio_id,
    leadId: row.lead_id,
    reservaId: row.reserva_id,
    vestidoId: row.vestido_id,
    funcionariaId: row.funcionaria_id,
    observacoes: row.observacoes,
    status: (row.status as StatusAgendamento) ?? "agendado",
    criadoEm: row.criado_em,
    vestidoNome: row.vestidos?.nome ?? null,
    vestidoImagemUrl: row.vestidos?.imagem_url || null,
  };
}

// ─── Query base ──────────────────────────────────────────────────────────────
// Não existe embed de funcionaria_id via PostgREST (a FK aponta para
// auth.users, que não é exposto pela API) — o nome da funcionária é
// resolvido no componente a partir da lista de useFuncionarios (admin-only).

export function useAgenda(
  dataInicio: Date,
  dataFim: Date,
  funcionariaId?: string | null,
  // A agenda é compartilhada entre as funcionárias: agendamentos sem
  // funcionária atribuída (ex: importados do Google Agenda) devem aparecer
  // para todas, e não sumir de "Minha Agenda" até alguém ser atribuída.
  incluirSemFuncionaria = false,
) {
  return useQuery({
    queryKey: ["agenda", dataInicio.toISOString(), dataFim.toISOString(), funcionariaId ?? null, incluirSemFuncionaria],
    queryFn: async () => {
      let query = supabase
        .from("agendamentos")
        .select("*, vestidos (nome, imagem_url)")
        .gte("data_hora", dataInicio.toISOString())
        .lte("data_hora", dataFim.toISOString())
        .order("data_hora", { ascending: true });

      if (funcionariaId) {
        query = incluirSemFuncionaria
          ? query.or(`funcionaria_id.eq.${funcionariaId},funcionaria_id.is.null`)
          : query.eq("funcionaria_id", funcionariaId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []).map((row) => mapRow(row as AgendamentoRow));
    },
    // Mantém a agenda sincronizada entre abas/usuários diferentes (ex: admin
    // cria um evento enquanto a funcionária está com a dela aberta) sem
    // precisar de WebSockets — só re-busca quando a aba está em foco.
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 20_000,
  });
}

export function useAgendaDia(data: Date, funcionariaId?: string | null, incluirSemFuncionaria = false) {
  return useAgenda(startOfDay(data), endOfDay(data), funcionariaId, incluirSemFuncionaria);
}

export function useAgendaSemana(data: Date, funcionariaId?: string | null, incluirSemFuncionaria = false) {
  return useAgenda(
    startOfWeek(data, { weekStartsOn: 0 }),
    endOfWeek(data, { weekStartsOn: 0 }),
    funcionariaId,
    incluirSemFuncionaria,
  );
}

export function useAgendaMes(data: Date, funcionariaId?: string | null, incluirSemFuncionaria = false) {
  return useAgenda(startOfMonth(data), endOfMonth(data), funcionariaId, incluirSemFuncionaria);
}

/**
 * Para o Kanban — busca TODOS os agendamentos acessíveis ao usuário no
 * intervalo de 90 dias atrás até 90 dias à frente, sem filtro de
 * funcionária: a RLS do banco já garante que cada papel vê apenas o que
 * lhe é permitido (funcionário vê tudo para poder colaborar; um card sem
 * funcionaria_id atribuída não deve ficar invisível).
 */
export function useAgendaKanban(periodo?: { from?: Date; to?: Date }) {
  // Ancorado no início do dia de hoje — se recalculássemos com `new Date()`
  // diretamente, a queryKey (que inclui os limites em ISO) mudaria a cada
  // render, e a query nunca "assentaria": toda vez que os dados chegassem, o
  // componente re-renderizaria, geraria uma chave nova (agora com milissegundos
  // diferentes) e a tela voltaria a mostrar vazia enquanto a nova busca corria.
  const inicioDeHoje = startOfDay(new Date()).getTime();
  const periodoDe = periodo?.from ? startOfDay(periodo.from).getTime() : null;
  const periodoAte = periodo?.from ? endOfDay(periodo.to ?? periodo.from).getTime() : null;
  const { dataInicio, dataFim } = useMemo(() => {
    // Período escolhido no filtro de calendário: busca exatamente o intervalo.
    if (periodoDe !== null && periodoAte !== null) {
      return { dataInicio: new Date(periodoDe), dataFim: new Date(periodoAte) };
    }
    const hoje = new Date(inicioDeHoje);
    return { dataInicio: subDays(hoje, 90), dataFim: addDays(hoje, 90) };
  }, [inicioDeHoje, periodoDe, periodoAte]);
  return useAgenda(dataInicio, dataFim);
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export function useCriarAgendamento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: NovoAgendamento) => {
      // Cria o lead (quando o cliente foi digitado na mão, sem selecionar um
      // já existente) e o agendamento numa única transação no banco — se o
      // agendamento falhar, o lead criado junto é revertido também, em vez
      // de ficar órfão. Ver fn criar_agendamento_com_lead.
      const { data, error } = await supabase.rpc("criar_agendamento_com_lead", {
        p_tipo: payload.tipo,
        p_data_hora: payload.dataHora,
        p_duracao_minutos: payload.duracaoMinutos,
        p_cliente_nome: payload.clienteNome,
        p_cliente_email: payload.clienteEmail ?? null,
        p_cliente_telefone: payload.clienteTelefone ?? null,
        p_negocio_id: payload.negocioId ?? null,
        p_lead_id: payload.leadId ?? null,
        p_reserva_id: payload.reservaId ?? null,
        p_vestido_id: payload.vestidoId ?? null,
        p_funcionaria_id: payload.funcionariaId ?? null,
        p_observacoes: payload.observacoes ?? null,
        p_cpf: payload.cpf ?? null,
        p_endereco: payload.endereco ?? null,
        p_tipo_evento: payload.tipoEvento ?? null,
        p_data_evento: payload.dataEvento ?? null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agenda"] });
      toast.success("Agendamento criado com sucesso!");
    },
    onError: (e: Error) => toast.error(e.message || "Erro ao criar agendamento"),
  });
}

export function useEditarAgendamento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: Partial<NovoAgendamento> & { id: string }) => {
      const update: TablesUpdate<"agendamentos"> = {};
      if (payload.tipo) update.tipo = payload.tipo;
      if (payload.dataHora) update.data_hora = payload.dataHora;
      if (payload.duracaoMinutos) update.duracao_minutos = payload.duracaoMinutos;
      if (payload.clienteNome) update.cliente_nome = payload.clienteNome;
      if (payload.clienteEmail !== undefined) update.cliente_email = payload.clienteEmail || null;
      if (payload.clienteTelefone !== undefined) update.cliente_telefone = payload.clienteTelefone || null;
      if (payload.leadId !== undefined) update.lead_id = payload.leadId || null;
      if (payload.vestidoId !== undefined) update.vestido_id = payload.vestidoId || null;
      if (payload.funcionariaId !== undefined) update.funcionaria_id = payload.funcionariaId || null;
      if (payload.observacoes !== undefined) update.observacoes = payload.observacoes || null;

      // .select() para saber se alguma linha mudou: quando a RLS bloqueia, o
      // Supabase devolve 0 linhas SEM erro — antes isso virava "atualizado!".
      const { data, error } = await supabase.from("agendamentos").update(update).eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sem permissão para alterar este agendamento.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agenda"] });
      toast.success("Agendamento atualizado!");
    },
    onError: (e: Error) => toast.error(e.message || "Erro ao atualizar"),
  });
}

export function useMoverKanban() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: StatusAgendamento }) => {
      const { data, error } = await supabase.from("agendamentos").update({ status }).eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sem permissão para alterar este agendamento.");
    },
    // Atualização otimista — o card se move imediatamente, sem esperar o servidor.
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: ["agenda"] });
      const snapshot = qc.getQueriesData<Agendamento[]>({ queryKey: ["agenda"] });
      qc.setQueriesData<Agendamento[]>({ queryKey: ["agenda"] }, (old) =>
        (old ?? []).map((ag) => (ag.id === id ? { ...ag, status } : ag)),
      );
      return { snapshot };
    },
    onError: (e: Error, _vars, ctx) => {
      ctx?.snapshot?.forEach(([key, data]) => qc.setQueryData(key, data));
      toast.error(e.message || "Erro ao mover card. Tente novamente.");
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["agenda"] });
    },
  });
}

export function useExcluirAgendamento() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("agendamentos").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Sem permissão para excluir este agendamento.");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agenda"] });
      toast.success("Agendamento excluído.");
    },
    onError: (e: Error) => toast.error(e.message || "Erro ao excluir"),
  });
}
