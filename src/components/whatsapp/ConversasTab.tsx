import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, ArrowLeft, Ban, Bot, Check, Clock, FileText, Link2Off, Shirt, Loader2, MessageCircle, Paperclip, Search, Send, UserRound, Wifi, WifiOff, X } from "lucide-react";
import { CRM_KANBAN_COLUMNS, type CrmFunnelStatus } from "@/types/comercial";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAcoesDoLead } from "@/hooks/useWhatsappLead";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import {
  useWhatsappAcoes, useWhatsappConexao, useWhatsappConversas, useWhatsappMensagens, useWhatsappSinal,
} from "@/hooks/useWhatsapp";
import { ACEITA_ARQUIVOS, conexaoViva, estadoDoEnvio, horaCurta, nomeDaConversa, tamanhoLegivel, validarArquivo } from "@/lib/whatsapp";
import { MidiaMensagem } from "./MidiaMensagem";
import { CartaoAnuncio } from "./CartaoAnuncio";
import { FotoContato } from "./FotoContato";
import { EmojiPicker } from "./EmojiPicker";
import { GravadorAudio } from "./GravadorAudio";
import { MenuMensagem } from "./MenuMensagem";
import { CatalogoDialog } from "./CatalogoDialog";
import { ClientePanel } from "./ClientePanel";
import { ConectarWhatsappDialog } from "./ConectarWhatsappDialog";

interface Props {
  /** Lead cuja conversa deve abrir (botão "Conversar" do painel do cliente). */
  abrirLeadId?: string | null;
  onLeadAberto?: () => void;
}

export function ConversasTab({ abrirLeadId, onLeadAberto }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin" || user?.role === "vendedor"; // quem escaneia o QR: admin ou vendedora
  const acoes = useWhatsappAcoes();

  const [visivel, setVisivel] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    const f = () => setVisivel(!document.hidden);
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  const { data: sinal } = useWhatsappSinal(visivel ? 4000 : 30_000);
  const { data: conexao } = useWhatsappConexao(sinal);
  const { data: conversas = [] } = useWhatsappConversas(sinal);

  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [conectarAberto, setConectarAberto] = useState(false);

  // "Conversar" vindo de um lead: acha ou cria a conversa e abre.
  useEffect(() => {
    if (!abrirLeadId) return;
    let cancelado = false;
    acoes.conversaDoLead(abrirLeadId)
      .then(async (id) => { if (!cancelado) { await acoes.atualizar(); setSelecionada(id); } })
      .catch((e) => toast.error(e instanceof Error ? e.message : "Não foi possível abrir a conversa"))
      .finally(() => { if (!cancelado) onLeadAberto?.(); });
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abrirLeadId]);

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return conversas;
    const dig = q.replace(/\D/g, "");
    return conversas.filter((c) =>
      nomeDaConversa(c).toLowerCase().includes(q) || (dig.length >= 3 && c.telefone.includes(dig)));
  }, [conversas, busca]);

  const atual = conversas.find((c) => c.id === selecionada) ?? null;
  const viva = conexaoViva(conexao);

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex shrink-0 flex-wrap items-center gap-2 bg-[#008069] px-3 py-2 text-sm text-white">
        {viva ? <Wifi className="h-4 w-4 text-[#25D366]" /> : <WifiOff className="h-4 w-4 text-red-200" />}
        <span className="font-medium">
          {viva ? `WhatsApp conectado${conexao?.numero_mascarado ? ` (${conexao.numero_mascarado})` : ""}` : "WhatsApp desconectado"}
        </span>
        <div className="ml-auto flex gap-2">
          {isAdmin && !viva && (
            <Button size="sm" className="bg-[#25D366] text-[#111B21] hover:bg-[#20bd5a]" onClick={() => setConectarAberto(true)}>Conectar WhatsApp</Button>
          )}
          {user?.role === "admin" && (
            <Button size="sm" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white" asChild>
              <Link to="/conversas/robo"><Bot className="h-4 w-4 mr-1" /> Robô</Link>
            </Button>
          )}
          {isAdmin && viva && (
            <>
              <Button size="sm" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white" onClick={() => {
                if (window.confirm("Desconectar o WhatsApp da loja do CRM?")) acoes.desconectar().catch((e) => toast.error(e.message));
              }}>
                <Link2Off className="h-4 w-4 mr-1" /> Desconectar
              </Button>
            </>
          )}
        </div>
        {!viva && !isAdmin && (
          <p className="w-full text-xs text-white/80">Peça a um administrador para conectar o WhatsApp da loja.</p>
        )}
      </div>

      <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[320px_minmax(0,1fr)] 2xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className={`flex-col border-r min-h-0 ${atual ? "hidden md:flex" : "flex"}`}>
          <div className="border-b border-[#E9EDEF] bg-white p-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="border-0 bg-[#F0F2F5] pl-8" placeholder="Buscar nome ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
          </div>
          <ul className="flex-1 overflow-y-auto">
            {filtradas.length === 0 && (
              <li className="p-6 text-center text-sm text-muted-foreground">
                {conversas.length === 0 ? "Nenhuma conversa ainda. As conversas do WhatsApp conectado aparecem aqui." : "Nada encontrado."}
              </li>
            )}
            {filtradas.map((c) => (
              <li key={c.id}>
                <button
                  className={`w-full text-left px-3 py-2.5 border-b border-[#E9EDEF] hover:bg-[#F5F6F6] ${c.id === selecionada ? "bg-[#F0F2F5]" : ""}`}
                  onClick={() => setSelecionada(c.id)}
                >
                  <div className="flex items-center gap-3">
                  <FotoContato path={c.foto_path} nome={nomeDaConversa(c)} className="h-11 w-11" />
                  <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium truncate flex-1 text-[#111B21]">{nomeDaConversa(c)}</span>
                    {c.lead?.status_funil && (() => {
                      const etapa = CRM_KANBAN_COLUMNS.find((e) => e.id === c.lead!.status_funil);
                      return etapa ? <span className={`shrink-0 rounded-full border px-1.5 text-[10px] leading-4 ${etapa.colorClass}`}>{etapa.title}</span> : null;
                    })()}
                    <span className="text-[11px] text-muted-foreground shrink-0">{horaCurta(c.ultima_msg_em)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground truncate flex-1">
                      {c.ultimo_autor === "loja" ? "Você: " : ""}{c.ultima_msg_resumo}
                    </span>
                    {c.nao_lidas > 0 && (
                      <span className="min-w-5 h-5 px-1.5 rounded-full bg-[#25D366] text-[#111B21] font-medium text-[11px] flex items-center justify-center">
                        {c.nao_lidas}
                      </span>
                    )}
                  </div>
                  </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className={`relative min-h-0 min-w-0 overflow-hidden ${atual ? "flex" : "hidden md:flex"}`}>
          {atual ? (
            <Conversa
              key={atual.id}
              conversa={atual}
              sinal={sinal}
              podeEnviar={viva}
              onVoltar={() => setSelecionada(null)}
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-2">
              <MessageCircle className="h-10 w-10" />
              <p className="text-sm">Selecione uma conversa</p>
            </div>
          )}
        </section>
      </div>

      <ConectarWhatsappDialog open={conectarAberto} onClose={() => setConectarAberto(false)} conexao={conexao} />
    </div>
  );
}

function Conversa({ conversa, sinal, podeEnviar, onVoltar }: {
  conversa: ReturnType<typeof useWhatsappConversas>["data"] extends (infer T)[] | undefined ? T : never;
  sinal: string | undefined;
  podeEnviar: boolean;
  onVoltar: () => void;
}) {
  const acoes = useWhatsappAcoes();
  const { data: mensagens = [] } = useWhatsappMensagens(conversa.id, sinal);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [clienteAberto, setClienteAberto] = useState(false);
  const [pedidoAgendar, setPedidoAgendar] = useState(0);
  const acoesLead = useAcoesDoLead();
  const etapaAtual = conversa.lead?.status_funil;

  /** Etapa do CRM direto no topo da conversa. "Agendado" pede data e hora: abre o agendamento no painel. */
  const mudarEtapa = async (etapa: CrmFunnelStatus) => {
    if (!conversa.lead_id || etapa === etapaAtual) return;
    if (etapa === "agendado") {
      setClienteAberto(true);
      setPedidoAgendar((n) => n + 1);
      return;
    }
    if (await acoesLead.moverEtapa(conversa.lead_id, etapa)) {
      toast.success(`Movida para ${CRM_KANBAN_COLUMNS.find((c) => c.id === etapa)?.title}`);
    }
  };
  const [catalogoAberto, setCatalogoAberto] = useState(false);
  const [gravando, setGravando] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const previa = useMemo(() => (arquivo && /^(image|audio)\//.test(arquivo.type) ? URL.createObjectURL(arquivo) : null), [arquivo]);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  const escolher = (a: File | null | undefined) => {
    if (!a) return;
    const v = validarArquivo(a);
    if ("erro" in v) { toast.error(v.erro); return; }
    setArquivo(a);
  };
  const fim = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);

  /** Insere o emoji onde está o cursor (ou no fim) e devolve o foco ao campo. */
  const inserirEmoji = (emoji: string) => {
    const el = campo.current;
    const ini = el?.selectionStart ?? texto.length;
    const fimSel = el?.selectionEnd ?? texto.length;
    const novo = (texto.slice(0, ini) + emoji + texto.slice(fimSel)).slice(0, 1000);
    setTexto(novo);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(ini + emoji.length, ini + emoji.length); });
  };

  // Marca como lida ao abrir e sempre que chega mensagem do cliente com a conversa aberta.
  useEffect(() => {
    if (conversa.nao_lidas > 0) acoes.marcarLida(conversa.id).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversa.id, conversa.nao_lidas]);

  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [mensagens.length]);

  /** Texto pronto vindo do painel do cliente (ex.: confirmação de horário): vai para o campo, sem enviar. */
  const sugerirTexto = (sugestao: string) => {
    setTexto((atual) => (atual.trim() ? `${atual.trimEnd()}\n${sugestao}` : sugestao).slice(0, 1000));
    // No celular o painel cobre a conversa: fecha para a mensagem aparecer. No computador ele fica aberto ao lado.
    if (!window.matchMedia("(min-width: 1280px)").matches) setClienteAberto(false);
  };

  const enviar = async () => {
    const t = texto.trim();
    if ((!t && !arquivo) || enviando) return;
    setEnviando(true);
    try {
      if (arquivo?.type.startsWith("audio/")) {
        // áudio no WhatsApp não tem legenda: o texto vai como mensagem logo depois
        await acoes.enviarArquivo(conversa.id, arquivo, "");
        if (t) await acoes.enviar(conversa.id, t);
      } else if (arquivo) await acoes.enviarArquivo(conversa.id, arquivo, t);
      else await acoes.enviar(conversa.id, t);
      setTexto("");
      setArquivo(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível enviar");
    } finally {
      setEnviando(false);
    }
  };

  let diaAnterior = "";
  return (
    <>
      <div className={`min-h-0 min-w-0 flex-1 flex-col ${clienteAberto ? "hidden sm:flex" : "flex"}`}>
      <header className="flex items-center gap-2 border-b border-[#E9EDEF] bg-[#F0F2F5] px-3 py-2">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onVoltar}><ArrowLeft className="h-4 w-4" /></Button>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left text-[#111B21] hover:bg-muted/60" onClick={() => setClienteAberto((v) => !v)} aria-label="Abrir dados do cliente e agendar">
          <FotoContato path={conversa.foto_path} nome={nomeDaConversa(conversa)} className="h-10 w-10" />
          <div className="min-w-0 flex-1">
            <p className="font-medium truncate">{nomeDaConversa(conversa)}</p>
          </div>
        </button>
        {conversa.lead_id && etapaAtual && (
          <Select value={etapaAtual} onValueChange={(v) => void mudarEtapa(v as CrmFunnelStatus)}>
            {/* Mesmas cores das colunas do CRM. */}
            <SelectTrigger
              className={`h-9 w-auto min-w-[10rem] max-w-[14rem] border font-medium ${CRM_KANBAN_COLUMNS.find((c) => c.id === etapaAtual)?.colorClass ?? "bg-white"}`}
              aria-label="Etapa no CRM"
            >
              {/* Texto simples no botão (a pílula colorida fica só na lista). */}
              <SelectValue>{CRM_KANBAN_COLUMNS.find((c) => c.id === etapaAtual)?.title ?? etapaAtual}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {CRM_KANBAN_COLUMNS.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${c.colorClass}`}>{c.title}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button variant={clienteAberto ? "secondary" : "outline"} size="sm" onClick={() => setClienteAberto((v) => !v)} aria-pressed={clienteAberto}>
          <UserRound className="mr-1.5 h-4 w-4" /> Cliente
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto p-3 space-y-1.5 bg-[#EFEAE2]">
        {mensagens.map((m) => {
          const dia = new Date(m.enviada_em).toLocaleDateString("pt-BR");
          const novoDia = dia !== diaAnterior;
          diaAnterior = dia;
          const minha = m.autor === "loja";
          const envio = minha ? estadoDoEnvio(m) : null;
          return (
            <div key={m.id}>
              {novoDia && <p className="my-2 text-center"><span className="rounded-md bg-white px-2.5 py-1 text-[11px] text-[#54656F] shadow-sm">{dia}</span></p>}
              <div className={`flex ${minha ? "justify-end" : "justify-start"}`}>
                <div className={`group relative max-w-[80%] rounded-lg py-1.5 pl-3 pr-7 text-sm whitespace-pre-wrap break-words shadow-sm ${minha ? "bg-[#D9FDD3]" : "bg-white"} text-[#111B21]`}>
                  {m.apagar_status !== "pendente" && <MenuMensagem m={m} onApagar={acoes.apagar} />}
                  {m.do_robo && <span className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-[#008069]"><Bot className="h-3 w-3" /> Robô</span>}
                  {m.apagada_em ? (
                    <span className="flex items-center gap-1.5 italic text-[#667781]">
                      <Ban className="h-3.5 w-3.5" /> {m.apagada_por === "loja" ? "Você apagou esta mensagem" : "O cliente apagou esta mensagem"}
                    </span>
                  ) : (
                    <>
                      {m.anuncio && <CartaoAnuncio anuncio={m.anuncio} />}
                      {m.tipo === "midia" && <MidiaMensagem m={m} />}
                      {m.texto && <span className={m.tipo === "midia" ? "block mt-1" : undefined}>{m.texto}</span>}
                    </>
                  )}
                  <span className="ml-2 inline-flex items-center gap-1 text-[10px] text-muted-foreground align-bottom">
                    {new Date(m.enviada_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                    {minha && (envio?.tipo === "enviando" ? <Clock className="h-3 w-3" aria-label="Enviando" />
                      : envio ? <AlertCircle className="h-3 w-3 text-destructive" aria-label={envio.texto} />
                      : <Check className="h-3 w-3" aria-label="Enviada" />)}
                  </span>
                </div>
              </div>
              {minha && (envio?.tipo === "falhou" || envio?.tipo === "demora") && (
                <p className="mt-0.5 text-right text-[11px] text-destructive">{envio.texto}</p>
              )}
              {m.apagar_status === "pendente" && (
                <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Apagando para todos…</p>
              )}
              {m.apagar_erro && !m.apagada_em && (
                <p className="mt-0.5 text-right text-[11px] text-destructive">Não foi possível apagar: {m.apagar_erro}</p>
              )}
            </div>
          );
        })}
        <div ref={fim} />
      </div>

      <footer className="border-t border-[#E9EDEF] bg-[#F0F2F5]">
        {arquivo && (
          <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
            {previa && arquivo.type.startsWith("image/") ? <img src={previa} alt="" className="h-12 w-12 rounded object-cover" /> : <FileText className="h-8 w-8 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{arquivo.name}</p>
              <p className="text-xs text-muted-foreground">{tamanhoLegivel(arquivo.size)} · {arquivo.type.startsWith("audio/") ? "o texto abaixo vai logo depois do áudio" : "o texto abaixo vai como legenda"}</p>
              {previa && arquivo.type.startsWith("audio/") && <audio src={previa} controls preload="metadata" className="mt-1 h-8 w-60 max-w-full" />}
            </div>
            <Button variant="ghost" size="icon" onClick={() => setArquivo(null)} aria-label="Remover arquivo" disabled={enviando}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <div className="p-2 flex items-end gap-2">
          {!gravando && <>
          <input ref={seletor} type="file" hidden accept={ACEITA_ARQUIVOS}
            onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ""; }} />
          <Button variant="ghost" size="icon" onClick={() => seletor.current?.click()} disabled={!podeEnviar || enviando} aria-label="Anexar arquivo">
            <Paperclip className="h-4 w-4" />
          </Button>
          <EmojiPicker onEscolher={inserirEmoji} disabled={!podeEnviar} />
          <Button variant="ghost" size="icon" onClick={() => setCatalogoAberto(true)} disabled={!podeEnviar || enviando} aria-label="Enviar catálogo" title="Enviar catálogo">
            <Shirt className="h-5 w-5 text-[#54656F]" />
          </Button>
          <Textarea
            ref={campo}
            rows={1}
            className="min-h-10 max-h-32 resize-none border-0 bg-white"
            placeholder={podeEnviar ? (arquivo ? "Legenda (opcional)" : "Digite uma mensagem (Enter envia, Shift+Enter quebra a linha)") : "WhatsApp desconectado"}
            value={texto}
            disabled={!podeEnviar}
            maxLength={1000}
            onChange={(e) => setTexto(e.target.value)}
            onPaste={(e) => {
              const colado = Array.from(e.clipboardData.files)[0];
              if (colado) { e.preventDefault(); escolher(colado); }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(); }
            }}
          />
          </>}
          {(gravando || (!texto.trim() && !arquivo && !enviando)) ? (
            <GravadorAudio disabled={!podeEnviar} onMudarEstado={setGravando}
              onEnviar={(audio) => acoes.enviarArquivo(conversa.id, audio, "")} />
          ) : (
            <Button size="icon" className="bg-[#00A884] text-white hover:bg-[#008f6f]" onClick={enviar} disabled={!podeEnviar || enviando || (!texto.trim() && !arquivo)} aria-label="Enviar">
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          )}
        </div>
      </footer>
      </div>

      <CatalogoDialog open={catalogoAberto} onClose={() => setCatalogoAberto(false)}
        onEnviar={(foto, legenda) => acoes.enviarArquivo(conversa.id, foto, legenda)} />
      {/* Painel do cliente fixo à direita (não é pop-up): a conversa continua
          visível e dá para selecionar e copiar o texto dela enquanto preenche.
          Em telas largas ocupa uma coluna; nas menores fica por cima da lateral
          direita, mas sem escurecer nem bloquear a conversa. */}
      {clienteAberto && (
        <aside className="absolute inset-y-0 right-0 z-20 flex w-full flex-col border-l bg-background shadow-xl sm:w-[24rem] xl:static xl:z-auto xl:w-[22rem] xl:shrink-0 xl:shadow-none 2xl:w-[24rem]">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="text-base font-semibold">Cliente</h2>
            <Button variant="ghost" size="icon" onClick={() => setClienteAberto(false)} aria-label="Fechar painel do cliente">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <ClientePanel leadId={conversa.lead_id} conversaId={conversa.id} nomeContato={conversa.nome} telefone={conversa.telefone} fotoPath={conversa.foto_path} onSugerirTexto={sugerirTexto} pedidoAgendar={pedidoAgendar} />
          </div>
        </aside>
      )}
    </>
  );
}

