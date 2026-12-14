import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { leadPatchToRow } from "@/hooks/useLeads";
import type { Lead } from "@/types/comercial";
import type { CrmFunnelStatus } from "@/types/comercial";
import type { TipoAgendamento } from "@/types/agenda";

// Dados do cliente ao lado da conversa do WhatsApp: etapa do funil e próximos agendamentos.

export interface LeadDaConversa {
  id: string;
  nome: string;
  telefone: string;
  email: string | null;
  status_funil: CrmFunnelStatus;
  tipo_evento: string | null;
  data_evento: string | null;
  prova_data: string | null;
  prova_hora: string | null;
}

export interface ProximoAgendamento {
  id: string;
  tipo: TipoAgendamento;
  data_hora: string;
}

export function useLeadDaConversa(leadId: string | null) {
  return useQuery({
    queryKey: ["whatsapp-lead", leadId],
    queryFn: async (): Promise<LeadDaConversa | null> => {
      const { data, error } = await supabase.from("leads")
        .select("id, nome, telefone, email, status_funil, tipo_evento, data_evento, prova_data, prova_hora")
        .eq("id", leadId!).maybeSingle();
      if (error) throw error;
      return data as unknown as LeadDaConversa | null;
    },
    enabled: !!leadId,
  });
}

/** Próximos agendamentos (ainda "agendado") do cliente. A chave começa com "agenda": criar/editar na agenda atualiza aqui. */
export function useProximosAgendamentos(leadId: string | null) {
  return useQuery({
    queryKey: ["agenda", "proximos-do-lead", leadId],
    queryFn: async (): Promise<ProximoAgendamento[]> => {
      const { data, error } = await supabase.from("agendamentos")
        .select("id, tipo, data_hora")
        .eq("lead_id", leadId!).eq("status", "agendado")
        .gte("data_hora", new Date().toISOString())
        .order("data_hora", { ascending: true }).limit(3);
      if (error) throw error;
      return (data ?? []) as unknown as ProximoAgendamento[];
    },
    enabled: !!leadId,
  });
}

export function useAcoesDoLead() {
  const qc = useQueryClient();
  const atualizar = useCallback(async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["whatsapp-lead"] }),
      qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] }),
    ]);
  }, [qc]);

  return {
    /** Muda a etapa do funil (menos Visita/Prova Agendada, que precisam de data: ver marcarAgendado). */
    moverEtapa: async (leadId: string, etapa: CrmFunnelStatus) => {
      const { error } = await supabase.from("leads").update({ status_funil: etapa } as never).eq("id", leadId);
      if (error) { toast.error("Não foi possível mudar a etapa: " + error.message); return false; }
      await atualizar();
      return true;
    },
    /**
     * Depois de agendar: visita leva o lead para "Visita Agendada" (agendado) e
     * prova para "Prova Agendada", com a data e a hora (a aba Agenda de Provas do CRM lê daí).
     * Antes, visita também ia para "Prova Agendada".
     */
    marcarAgendado: async (leadId: string, quando: Date, etapa: "agendado" | "prova_agendada") => {
      const { error } = await supabase.from("leads").update({
        status_funil: etapa,
        prova_data: format(quando, "yyyy-MM-dd"),
        prova_hora: format(quando, "HH:mm"),
      } as never).eq("id", leadId);
      if (error) { toast.error("O agendamento foi criado, mas não consegui mover o cliente de etapa: " + error.message); return false; }
      await atualizar();
      return true;
    },
  };
}

/** Cria o lead a partir de uma conversa sem cliente e liga a conversa a ele. */
export function useCriarLeadDaConversa() {
  const qc = useQueryClient();
  return async (conversaId: string, dados: Omit<Lead, "id" | "criadoEm" | "statusFunil">): Promise<string> => {
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? null;
    const notas = ["Origem: WhatsApp", dados.notasInternas].filter(Boolean).join(" · ");
    const linha = {
      ...leadPatchToRow(dados as Partial<Lead>),
      nome: dados.nome,
      status_funil: "novo_lead",
      notas_internas: notas,
      criado_por: uid,
      atendido_por: uid,
    };
    const { data, error } = await supabase.from("leads").insert(linha as never).select("id").single();
    if (error || !data) throw new Error("Não foi possível salvar o lead: " + (error?.message ?? "erro desconhecido"));
    const leadId = (data as { id: string }).id;
    const { error: erroVinculo } = await (supabase as unknown as { rpc: (n: string, a: object) => Promise<{ error: { message: string } | null }> })
      .rpc("whatsapp_vincular_lead", { _conversa_id: conversaId, _lead_id: leadId });
    if (erroVinculo) throw new Error("O lead foi criado, mas não consegui ligar à conversa: " + erroVinculo.message);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["whatsapp"] }),
      qc.invalidateQueries({ queryKey: ["whatsapp-lead"] }),
    ]);
    return leadId;
  };
}
