import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  BUCKET_MIDIA, nomeSeguroDeArquivo, validarArquivo, wdb,
  type ConexaoWhatsapp, type ConversaWhatsapp, type MensagemWhatsapp, type NumeroLiberado,
} from "@/lib/whatsapp";

// Sem realtime (vazaria dado entre perfis): um "sinal" de poucos bytes é consultado de tempos em tempos
// e, quando muda, as listas são relidas.
export function useWhatsappSinal(intervaloMs: number, ativo = true) {
  return useQuery({
    queryKey: ["whatsapp", "sinal"],
    queryFn: async () => {
      const { data, error } = await wdb.rpc("get_whatsapp_sinal");
      if (error) throw error;
      return (data as string | null) ?? "";
    },
    enabled: ativo,
    // com envio na fila (5º campo do sinal) consulta a cada 1 s: a confirmação aparece quase na hora
    refetchInterval: (q) => (Number(String(q.state.data ?? "").split("|")[4]) > 0 ? Math.min(intervaloMs, 1000) : intervaloMs),
    refetchIntervalInBackground: false,
    retry: false,
  });
}

/** Total de mensagens não lidas (3º campo do sinal: total|maiorId|naoLidas|conexão|fila). */
export const naoLidasDoSinal = (sinal: string | undefined) => Number(sinal?.split("|")[2] ?? 0) || 0;

export function useWhatsappConexao(sinal: string | undefined, ativo = true) {
  return useQuery({
    queryKey: ["whatsapp", "conexao", sinal],
    queryFn: async (): Promise<ConexaoWhatsapp | null> => {
      const { data, error } = await wdb.from("whatsapp_web_conexao")
        .select("conexao, numero_mascarado, ultimo_sinal, pausado, limite_dia, aceite_risco_em, modo_gravacao")
        .eq("id", 1).maybeSingle();
      if (error) throw error;
      return data as ConexaoWhatsapp | null;
    },
    enabled: ativo,
    placeholderData: (anterior) => anterior,
  });
}

export function useWhatsappLiberados(ativo: boolean) {
  return useQuery({
    queryKey: ["whatsapp", "liberados"],
    queryFn: async (): Promise<NumeroLiberado[]> => {
      const { data, error } = await wdb.from("whatsapp_liberados")
        .select("chave, telefone, nome").order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as NumeroLiberado[];
    },
    enabled: ativo,
  });
}

export function useWhatsappConversas(sinal: string | undefined, ativo = true) {
  return useQuery({
    queryKey: ["whatsapp", "conversas", sinal],
    queryFn: async (): Promise<ConversaWhatsapp[]> => {
      const { data, error } = await wdb.from("whatsapp_conversas")
        .select("id, lead_id, telefone, nome, ultima_msg_em, ultima_msg_resumo, ultimo_autor, nao_lidas, foto_path, lead:leads(nome, status_funil)")
        .order("ultima_msg_em", { ascending: false, nullsFirst: false })
        .limit(300);
      if (error) throw error;
      return (data ?? []) as unknown as ConversaWhatsapp[]; // "lead" vem como objeto (FK para um lead)
    },
    enabled: ativo,
    placeholderData: (anterior) => anterior,
  });
}

export function useWhatsappMensagens(conversaId: string | null, sinal: string | undefined) {
  return useQuery({
    queryKey: ["whatsapp", "mensagens", conversaId, sinal],
    queryFn: async (): Promise<MensagemWhatsapp[]> => {
      const { data, error } = await wdb.from("whatsapp_mensagens")
        .select("id, conversa_id, autor, tipo, texto, enviada_em, midia_tipo, midia_path, midia_nome, midia_mime, midia_tamanho, anuncio, status_envio, erro_envio, do_robo, apagada_em, apagada_por, apagar_status, apagar_erro")
        .eq("conversa_id", conversaId!)
        .is("oculta_em", null)
        .order("enviada_em", { ascending: false })
        .limit(300);
      if (error) throw error;
      return ((data ?? []) as MensagemWhatsapp[]).reverse();
    },
    enabled: !!conversaId,
    placeholderData: (anterior) => anterior,
  });
}

/** Link temporário (1 h) de um arquivo da conversa. Chave fora de ["whatsapp"] para o polling não refazer. */
export function useWhatsappMidiaUrl(path: string | null, baixarComo?: string | null) {
  return useQuery({
    queryKey: ["whatsapp-midia", path, baixarComo ?? null],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET_MIDIA)
        .createSignedUrl(path!, 3600, baixarComo ? { download: baixarComo } : undefined);
      if (error) throw error;
      return data.signedUrl;
    },
    enabled: !!path,
    staleTime: 50 * 60_000,
    retry: 1,
  });
}

export function useWhatsappAcoes() {
  const qc = useQueryClient();
  const atualizar = useCallback(() => qc.invalidateQueries({ queryKey: ["whatsapp"] }), [qc]);

  const rpc = useCallback(async <T = unknown>(nome: string, args?: Record<string, unknown>): Promise<T> => {
    const { data, error } = await wdb.rpc(nome, args);
    if (error) throw new Error(error.message);
    return data as T;
  }, []);

  return {
    atualizar,
    enviar: async (conversaId: string, texto: string) => {
      await rpc("whatsapp_enviar", { _conversa_id: conversaId, _texto: texto });
      await atualizar();
    },
    /** Sobe o arquivo ao bucket (privado) e coloca o envio na fila; o texto vira legenda. */
    enviarArquivo: async (conversaId: string, arquivo: File, legenda: string) => {
      const v = validarArquivo(arquivo);
      if ("erro" in v) throw new Error(v.erro);
      const path = `${conversaId}/${crypto.randomUUID()}-${nomeSeguroDeArquivo(arquivo.name)}`;
      const { error } = await supabase.storage.from(BUCKET_MIDIA).upload(path, arquivo, { contentType: v.mime, upsert: false });
      if (error) throw new Error(error.message);
      await rpc("whatsapp_enviar", {
        _conversa_id: conversaId, _texto: legenda, _midia_path: path,
        _midia_nome: arquivo.name.slice(0, 150), _midia_mime: v.mime, _midia_tamanho: arquivo.size,
      });
      await atualizar();
    },
    /** paraTodos: apaga no WhatsApp (o cliente vê "mensagem apagada"); senão, some só do CRM. */
    apagar: async (mensagemId: number, paraTodos: boolean) => {
      await rpc("whatsapp_apagar", { _mensagem_id: mensagemId, _para_todos: paraTodos });
      await atualizar();
    },
    marcarLida: async (conversaId: string) => {
      await rpc("whatsapp_marcar_lida", { _conversa_id: conversaId });
      await atualizar();
    },
    conversaDoLead: (leadId: string) => rpc<string>("whatsapp_conversa_do_lead", { _lead_id: leadId }),
    aceitarRisco: () => rpc("whatsapp_aceitar_risco"),
    pedirConexao: (telefone: string) => rpc("whatsapp_pedir_conexao", { _telefone: telefone }),
    desconectar: async () => { await rpc("whatsapp_desconectar"); await atualizar(); },
    pausar: async (p: boolean) => { await rpc("whatsapp_pausar", { _pausar: p }); await atualizar(); },
    liberar: async (telefone: string, nome: string) => { await rpc("whatsapp_liberar", { _telefone: telefone, _nome: nome || null }); await atualizar(); },
    removerLiberado: async (chave: string) => { await rpc("whatsapp_remover_liberado", { _chave: chave }); await atualizar(); },
    definirModo: async (modo: "liberados" | "todos") => { await rpc("whatsapp_definir_modo", { _modo: modo }); await atualizar(); },
    pareamento: () => rpc<Array<{ qr: string | null; codigo: string | null }>>("get_whatsapp_pareamento"),
  };
}
