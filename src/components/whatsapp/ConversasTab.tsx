import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, ArrowLeft, Check, Clock, FileText, Link2Off, Shirt, Loader2, MessageCircle, Paperclip, Search, Send, UserRound, Wifi, WifiOff, X } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CRM_KANBAN_COLUMNS } from "@/types/comercial";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  useWhatsappAcoes, useWhatsappConexao, useWhatsappConversas, useWhatsappMensagens, useWhatsappSinal,
} from "@/hooks/useWhatsapp";
import { ACEITA_ARQUIVOS, conexaoViva, estadoDoEnvio, horaCurta, nomeDaConversa, tamanhoLegivel, validarArquivo } from "@/lib/whatsapp";
import { MidiaMensagem } from "./MidiaMensagem";
import { FotoContato } from "./FotoContato";
import { EmojiPicker } from "./EmojiPicker";
import { CatalogoDialog } from "./CatalogoDialog";
import { ClientePanel } from "./ClientePanel";
import { ConectarWhatsappDialog } from "./ConectarWhatsappDialog";
import { LiberadosDialog } from "./LiberadosDialog";

interface Props {
  /** Lead cuja conversa deve abrir (botão "Conversar" do painel do cliente). */
  abrirLeadId?: string | null;
  onLeadAberto?: () => void;
}

export function ConversasTab({ abrirLeadId, onLeadAberto }: Props) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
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
  const [liberadosAberto, setLiberadosAberto] = useState(false);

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
        {conexao?.pausado && <Badge variant="destructive">Pausado</Badge>}
        {conexao?.modo_gravacao === "liberados" && <Badge className="border-0 bg-white/20 text-white hover:bg-white/20">Só números liberados</Badge>}
        <div className="ml-auto flex gap-2">
          {isAdmin && <Button size="sm" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white" onClick={() => setLiberadosAberto(true)}>Números liberados</Button>}
          {isAdmin && !viva && (
            <Button size="sm" className="bg-[#25D366] text-[#111B21] hover:bg-[#20bd5a]" onClick={() => setConectarAberto(true)}>Conectar WhatsApp</Button>
          )}
          {isAdmin && viva && (
            <>
              <Button size="sm" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white" onClick={() => acoes.pausar(!conexao?.pausado).catch((e) => toast.error(e.message))}>
                {conexao?.pausado ? "Retomar" : "Pausar"}
              </Button>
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

      <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-[320px_1fr] lg:grid-cols-[360px_1fr]">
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
                {conversas.length === 0 ? "Nenhuma conversa ainda. Com \"Só números liberados\", aparecem aqui as conversas dos números da lista; com \"Todos\", qualquer conversa do WhatsApp conectado." : "Nada encontrado."}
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

        <section className={`min-h-0 ${atual ? "flex" : "hidden md:flex"}`}>
          {atual ? (
            <Conversa
              key={atual.id}
              conversa={atual}
              sinal={sinal}
              podeEnviar={viva && !conexao?.pausado}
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

      <LiberadosDialog open={liberadosAberto} onClose={() => setLiberadosAberto(false)} modo={conexao?.modo_gravacao ?? "liberados"} />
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
  const [catalogoAberto, setCatalogoAberto] = useState(false);
  const seletor = useRef<HTMLInputElement>(null);
  const previa = useMemo(() => (arquivo && arquivo.type.startsWith("image/") ? URL.createObjectURL(arquivo) : null), [arquivo]);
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
    setClienteAberto(false);
  };

  const enviar = async () => {
    const t = texto.trim();
    if ((!t && !arquivo) || enviando) return;
    setEnviando(true);
    try {
      if (arquivo) await acoes.enviarArquivo(conversa.id, arquivo, t);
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
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-[#E9EDEF] bg-[#F0F2F5] px-3 py-2">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onVoltar}><ArrowLeft className="h-4 w-4" /></Button>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left text-[#111B21] hover:bg-muted/60" onClick={() => setClienteAberto(true)} aria-label="Abrir dados do cliente e agendar">
          <FotoContato path={conversa.foto_path} nome={nomeDaConversa(conversa)} className="h-10 w-10" />
          <div className="min-w-0 flex-1">
            <p className="font-medium truncate">{nomeDaConversa(conversa)}</p>
          </div>
        </button>
        <Button variant="outline" size="sm" onClick={() => setClienteAberto(true)}>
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
                <div className={`max-w-[80%] rounded-lg px-3 py-1.5 text-sm whitespace-pre-wrap break-words shadow-sm ${minha ? "bg-[#D9FDD3]" : "bg-white"} text-[#111B21]`}>
                  {m.tipo === "midia" && <MidiaMensagem m={m} />}
                  {m.texto && <span className={m.tipo === "midia" ? "block mt-1" : undefined}>{m.texto}</span>}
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
            </div>
          );
        })}
        <div ref={fim} />
      </div>

      <footer className="border-t border-[#E9EDEF] bg-[#F0F2F5]">
        {arquivo && (
          <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
            {previa ? <img src={previa} alt="" className="h-12 w-12 rounded object-cover" /> : <FileText className="h-8 w-8 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{arquivo.name}</p>
              <p className="text-xs text-muted-foreground">{tamanhoLegivel(arquivo.size)} · o texto abaixo vai como legenda</p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setArquivo(null)} aria-label="Remover arquivo" disabled={enviando}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <div className="p-2 flex items-end gap-2">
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
            placeholder={podeEnviar ? (arquivo ? "Legenda (opcional)" : "Digite uma mensagem (Enter envia, Shift+Enter quebra a linha)") : "WhatsApp desconectado ou pausado"}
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
          <Button size="icon" className="bg-[#00A884] text-white hover:bg-[#008f6f]" onClick={enviar} disabled={!podeEnviar || enviando || (!texto.trim() && !arquivo)} aria-label="Enviar">
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </footer>
      </div>

      <CatalogoDialog open={catalogoAberto} onClose={() => setCatalogoAberto(false)}
        onEnviar={(foto, legenda) => acoes.enviarArquivo(conversa.id, foto, legenda)} />
      <Sheet open={clienteAberto} onOpenChange={setClienteAberto}>
        <SheetContent className="w-[22rem] max-w-full overflow-y-auto p-0">
          <SheetHeader className="border-b p-4"><SheetTitle>Cliente</SheetTitle></SheetHeader>
          <ClientePanel leadId={conversa.lead_id} conversaId={conversa.id} nomeContato={conversa.nome} telefone={conversa.telefone} fotoPath={conversa.foto_path} onSugerirTexto={sugerirTexto} />
        </SheetContent>
      </Sheet>
    </>
  );
}

