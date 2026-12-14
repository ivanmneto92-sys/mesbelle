import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { campoDuplicado, mensagemDuplicado } from "@/lib/telefone";

export interface LeadResumo {
  id: string;
  nome: string;
  telefone: string;
  email: string;
}

// Lista enxuta de leads para o seletor "Cliente (Lead)" do dialog de
// agendamento — ao contrário de useLeads() (usado nas telas de CRM), não
// busca medidas/contratos/negócios, só o necessário pra buscar e
// pré-preencher os dados do cliente. A RLS de "leads" já escopa o retorno
// (vendedor só vê os próprios leads; admin vê todos).
export function useLeadsBusca() {
  return useQuery({
    queryKey: ["leads-busca"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("leads")
        .select("id, nome, telefone, email")
        .order("nome", { ascending: true });
      if (error) throw error;
      return (data ?? []) as LeadResumo[];
    },
    staleTime: 60_000,
  });
}

/**
 * "Editar dados" do agendamento: grava nome, telefone e e-mail no próprio
 * cadastro da cliente (não cria outro lead). Os próximos horários dessa
 * cliente na agenda passam a mostrar os dados novos também.
 */
export function useAtualizarDadosLead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, nome, telefone, email }: LeadResumo) => {
      const { data, error } = await supabase
        .from("leads")
        .update({ nome: nome.trim(), telefone: telefone.trim(), email: email.trim() })
        .eq("id", id)
        .select("id");
      if (error) {
        const campo = campoDuplicado(error);
        throw new Error(campo ? mensagemDuplicado(campo) : "Não foi possível salvar: " + error.message);
      }
      if (!data || data.length === 0) throw new Error("Sem permissão para alterar esta cliente.");
      // Melhor esforço: se a RLS não deixar, o cadastro já foi salvo mesmo assim.
      await supabase
        .from("agendamentos")
        .update({ cliente_nome: nome.trim(), cliente_telefone: telefone.trim() || null, cliente_email: email.trim() || null })
        .eq("lead_id", id)
        .gte("data_hora", new Date().toISOString());
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["leads-busca"] });
      qc.invalidateQueries({ queryKey: ["whatsapp-lead"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "conversas"] });
      qc.invalidateQueries({ queryKey: ["agenda"] });
      toast.success("Dados da cliente atualizados.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
