import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ReactFlow, ReactFlowProvider, Background, BackgroundVariant, Controls, Handle, Position, MarkerType,
  addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection, type Edge, type FinalConnectionState, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle, ArrowLeft, Bot, CheckCircle2, ChevronRight, Columns3, Copy, Filter, Flag, Headset, HelpCircle,
  LayoutGrid, ListOrdered, Loader2, MessageCircle, MessageSquare, MoreVertical, Pencil, Play, Plus, RotateCcw,
  Save, Send, Smartphone, Trash2, X, Zap,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CRM_KANBAN_COLUMNS } from "@/types/comercial";
import {
  INFO_NO, LIMITE_TEXTO, ROTULO_CAMPO_LEAD, ROTULO_REGRA, estadoInicial, noPadrao, novoId, organizar, saidasDoNo,
  simularMensagem, textoDoMenu, validarFluxo,
  type CampoLead, type ContextoSimulacao, type DadosNo, type EstadoSimulacao, type Fluxo, type NoFluxo,
  type RegraCondicao, type TipoNo,
} from "@/lib/roboFluxo";

const ICONE: Record<TipoNo, typeof Play> = {
  inicio: Zap, mensagem: MessageSquare, menu: ListOrdered, pergunta: HelpCircle,
  condicao: Filter, etapa: Columns3, atendente: Headset, fim: Flag,
};

/** Nome que aparece no bloco: "Enviar Mensagem #2", "Menu #1"… */
const NOME_PASSO: Record<TipoNo, string> = {
  inicio: "Quando…", mensagem: "Enviar Mensagem", menu: "Menu", pergunta: "Pergunta",
  condicao: "Condição", etapa: "Mover no CRM", atendente: "Passar para a equipe", fim: "Encerrar",
};
const NUMERADOS: TipoNo[] = ["mensagem", "menu", "pergunta", "condicao"];
const tituloDoNo = (no: NoFluxo, todos: NoFluxo[]) => {
  if (!NUMERADOS.includes(no.tipo)) return NOME_PASSO[no.tipo];
  const n = todos.filter((x) => x.tipo === no.tipo).findIndex((x) => x.id === no.id) + 1;
  return `${NOME_PASSO[no.tipo]} #${n}`;
};

type DadosBloco = { no: NoFluxo; titulo: string };
type Bloco = Node<DadosBloco, "bloco">;

const VERDE = "#10b981";
const VERMELHO = "#ef4444";
const CINZA = "#9ca3af";
const corDaSaida = (saida?: string | null) => (saida === "sim" ? VERDE : saida === "nao" ? VERMELHO : CINZA);

const etapaCrm = (id?: string) => CRM_KANBAN_COLUMNS.find((c) => c.id === id);

// ── Bloco no desenho ─────────────────────────────────────────────────────────

/** Ponto de saída na borda direita do bloco (cheio = botão/opção, vazado = próximo passo). */
function Saida({ id, cheio, cor }: { id: string; cheio?: boolean; cor?: string }) {
  return (
    <Handle
      id={id}
      type="source"
      position={Position.Right}
      className="!h-3 !w-3 !border-2"
      style={cheio
        ? { background: cor ?? VERDE, borderColor: "#fff", boxShadow: "0 0 0 1px rgba(0,0,0,.06)" }
        : { background: "#fff", borderColor: cor ?? CINZA }}
    />
  );
}

function Balao({ texto, vazio }: { texto?: string; vazio?: string }) {
  const t = (texto ?? "").trim();
  return (
    <div className={`whitespace-pre-line break-words rounded-xl px-3 py-2 text-[12px] leading-snug line-clamp-[8] ${t ? "bg-slate-100 text-slate-700" : "border border-dashed border-slate-300 text-slate-400"}`}>
      {t || vazio || "Sem texto"}
    </div>
  );
}

function BlocoNo({ data, selected }: NodeProps<Bloco>) {
  const { no, titulo } = data;
  const d = no.dados;
  const Icone = ICONE[no.tipo];
  const cor = INFO_NO[no.tipo].cor;
  const borda = selected ? "border-emerald-500 ring-4 ring-emerald-500/15" : no.tipo === "inicio" ? "border-emerald-400" : "border-slate-200";

  return (
    <div className={`w-[264px] rounded-2xl border-2 bg-white shadow-[0_1px_4px_rgba(15,23,42,.08)] ${borda}`}>
      {no.tipo !== "inicio" && (
        // Entrada: faixa invisível no topo da borda esquerda; a seta chega na altura do título.
        <Handle type="target" position={Position.Left} isConnectableStart={false}
          className="!left-0 !top-0 !h-14 !w-5 !translate-x-0 !translate-y-0 !rounded-none !border-0 !bg-transparent" />
      )}

      {no.tipo === "condicao" ? (
        <div className="flex items-center gap-2 rounded-t-[14px] bg-teal-100 px-4 py-2.5">
          <Filter className="h-4 w-4 text-teal-700" />
          <p className="text-[13px] font-semibold text-slate-800">{titulo}</p>
        </div>
      ) : (
        <div className="flex items-center gap-2.5 px-4 pb-2 pt-3">
          {no.tipo === "inicio" ? (
            <Zap className="h-4 w-4 text-slate-700" />
          ) : (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white" style={{ background: no.tipo === "mensagem" || no.tipo === "menu" || no.tipo === "pergunta" ? "#25D366" : cor }}>
              {no.tipo === "mensagem" || no.tipo === "menu" || no.tipo === "pergunta" ? <MessageCircle className="h-3.5 w-3.5" /> : <Icone className="h-3.5 w-3.5" />}
            </span>
          )}
          <div className="min-w-0">
            {no.tipo !== "inicio" && <p className="text-[10px] leading-none text-slate-400">{["mensagem", "menu", "pergunta"].includes(no.tipo) ? "WhatsApp" : "Ação"}</p>}
            <p className="truncate text-[13px] font-semibold text-slate-800">{titulo}</p>
          </div>
        </div>
      )}

      <div className="space-y-2 px-3 pb-2">
        {no.tipo === "inicio" && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12px] text-slate-700">
            <p className="flex items-center gap-1.5 font-medium"><MessageCircle className="h-3.5 w-3.5 text-[#25D366]" /> A cliente manda mensagem no WhatsApp</p>
            <p className="mt-0.5 text-[11px] text-slate-500">Seguindo quem recebe, expediente e limites das Configurações.</p>
          </div>
        )}
        {["mensagem", "menu", "pergunta"].includes(no.tipo) && <Balao texto={d.texto} />}
        {no.tipo === "pergunta" && (
          <p className="rounded-lg bg-pink-50 px-2.5 py-1.5 text-[11px] text-pink-800">
            Guarda em <b>{`{${d.variavel || "?"}}`}</b>{d.campo_lead ? ` e em ${ROTULO_CAMPO_LEAD[d.campo_lead]} da cliente` : ""}
          </p>
        )}
        {no.tipo === "condicao" && (
          <p className="px-1 pt-1 text-[12px] leading-snug text-slate-700">
            {d.regra === "palavra" ? <>A mensagem tem: <b>{d.palavras || "—"}</b></>
              : d.regra === "etapa" ? <>A cliente está em <b>{etapaCrm(d.etapa)?.title ?? "—"}</b></>
              : d.regra ? ROTULO_REGRA[d.regra] : <span className="text-slate-400">Escolha a regra</span>}
          </p>
        )}
        {no.tipo === "etapa" && (
          etapaCrm(d.etapa)
            ? <span className={`inline-block rounded-full border px-2.5 py-1 text-[12px] font-medium ${etapaCrm(d.etapa)!.colorClass}`}>→ {etapaCrm(d.etapa)!.title}</span>
            : <p className="text-[12px] text-slate-400">Escolha a etapa</p>
        )}
        {(no.tipo === "atendente" || no.tipo === "fim") && (
          <>
            {(d.texto ?? "").trim() && <Balao texto={d.texto} />}
            <p className={`rounded-lg px-2.5 py-1.5 text-[11px] ${no.tipo === "atendente" ? "bg-red-50 text-red-800" : "bg-slate-100 text-slate-600"}`}>
              {no.tipo === "atendente" ? "O robô para e a equipe continua a conversa" : "Fim do fluxo"}
            </p>
          </>
        )}
      </div>

      {/* Saídas */}
      {no.tipo === "menu" && (
        <div className="space-y-1.5 pb-1">
          {(d.opcoes ?? []).map((o, i) => (
            <div key={o.id} className="relative px-3">
              <div className="truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-[12px] font-medium text-slate-700">
                {i + 1}. {o.titulo || "Opção"}
              </div>
              <Saida id={o.id} cheio />
            </div>
          ))}
        </div>
      )}
      {no.tipo === "condicao" && (
        <div className="border-t border-slate-100 py-1">
          <div className="relative py-1 pr-5 text-right text-[11px] text-slate-600">Sim<Saida id="sim" cheio cor={VERDE} /></div>
          <div className="relative py-1 pr-5 text-right text-[11px] text-slate-600">Caso contrário<Saida id="nao" cheio cor={VERMELHO} /></div>
        </div>
      )}
      {["inicio", "mensagem", "pergunta", "etapa"].includes(no.tipo) && (
        <div className="relative py-2 pr-5 text-right text-[11px] text-slate-400">
          {no.tipo === "inicio" ? "Então" : "Próximo passo"}<Saida id="proximo" />
        </div>
      )}
      {no.tipo === "menu" && (
        <div className="relative pb-2 pr-5 pt-1 text-right text-[11px] text-slate-400">Não entendeu<Saida id="invalida" /></div>
      )}
      {(no.tipo === "atendente" || no.tipo === "fim") && <div className="h-1" />}
    </div>
  );
}

const tiposDeNo = { bloco: BlocoNo };

const estilo = (saida?: string | null) => ({
  markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: corDaSaida(saida) },
  style: { strokeWidth: 2, stroke: corDaSaida(saida) },
});

const paraNos = (f: Fluxo): Bloco[] => f.nos.map((n) => ({
  id: n.id, type: "bloco", position: { x: n.x, y: n.y }, data: { no: n, titulo: tituloDoNo(n, f.nos) }, deletable: n.tipo !== "inicio",
}));
const paraLigacoes = (f: Fluxo): Edge[] => f.ligacoes.map((l) => ({
  id: `${l.de}:${l.saida}`, source: l.de, sourceHandle: l.saida, target: l.para, ...estilo(l.saida),
}));
const paraFluxo = (nos: Bloco[], ligacoes: Edge[]): Fluxo => ({
  nos: nos.map((n) => ({ ...n.data.no, x: Math.round(n.position.x), y: Math.round(n.position.y) })),
  ligacoes: ligacoes.map((e) => ({ de: e.source, saida: e.sourceHandle ?? "proximo", para: e.target })),
});

// ── Escolher o próximo passo ─────────────────────────────────────────────────

const GRUPOS: { titulo: string; tipos: TipoNo[] }[] = [
  { titulo: "Conteúdo", tipos: ["mensagem", "menu", "pergunta"] },
  { titulo: "Lógica", tipos: ["condicao", "etapa"] },
  { titulo: "Final", tipos: ["atendente", "fim"] },
];

function ListaPassos({ onEscolher }: { onEscolher: (t: TipoNo) => void }) {
  return (
    <div className="space-y-2">
      {GRUPOS.map((g) => (
        <div key={g.titulo}>
          <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">{g.titulo}</p>
          {g.tipos.map((t) => {
            const Icone = ICONE[t];
            return (
              <button key={t} type="button" onClick={() => onEscolher(t)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-100">
                <Icone className="h-4 w-4" style={{ color: INFO_NO[t].cor }} /> {INFO_NO[t].titulo}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── Editor ───────────────────────────────────────────────────────────────────

export interface FluxoEditorProps {
  nome: string;
  fluxo: Fluxo;
  /** Este modelo é o que o robô está usando agora. */
  emUso: boolean;
  /** Para o simulador (mesmas mensagens e expediente do robô). */
  contexto: Omit<ContextoSimulacao, "nome" | "telefone" | "etapaCrm" | "temAgendamento">;
  onSalvar: (nome: string, fluxo: Fluxo) => Promise<void>;
  /** Robô passa a usar este modelo. */
  onUsar: () => Promise<void>;
  /** Robô volta ao menu simples. */
  onParar: () => Promise<void>;
  onDuplicar: () => Promise<void>;
  onExcluir: () => Promise<void>;
  /** Avisa que há alteração não salva (para perguntar antes de sair). */
  onMudou?: (mudou: boolean) => void;
}

export function FluxoEditor(props: FluxoEditorProps) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ nome: nomeSalvo, fluxo, emUso, contexto, onSalvar, onUsar, onParar, onDuplicar, onExcluir, onMudou }: FluxoEditorProps) {
  const [nos, setNos, aoMudarNos] = useNodesState<Bloco>(paraNos(fluxo));
  const [ligacoes, setLigacoes, aoMudarLigacoes] = useEdgesState<Edge>(paraLigacoes(fluxo));
  const [nome, setNome] = useState(nomeSalvo);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  // Menu "escolha o próximo passo": aberto pelo + ou ao soltar uma ligação no vazio.
  const [escolha, setEscolha] = useState<{ x: number; y: number; de?: string; saida?: string } | null>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const area = useRef<HTMLDivElement>(null);
  const assinatura = (f: Fluxo, n: string) => JSON.stringify({ f: paraFluxo(paraNos(f), paraLigacoes(f)), n: n.trim() });
  const salvoRef = useRef(assinatura(fluxo, nomeSalvo));

  useEffect(() => {
    setNos(paraNos(fluxo));
    setLigacoes(paraLigacoes(fluxo));
    setNome(nomeSalvo);
    salvoRef.current = assinatura(fluxo, nomeSalvo);
  }, [fluxo, nomeSalvo, setNos, setLigacoes]);

  const atual = useMemo(() => paraFluxo(nos, ligacoes), [nos, ligacoes]);
  const erros = useMemo(() => validarFluxo(atual), [atual]);
  // Para só guardar o modelo o Início pode ficar solto; para o robô usar, não.
  const errosParaSalvar = emUso ? erros : erros.filter((e) => !/Ligue o bloco Início/.test(e));
  const mudou = JSON.stringify({ f: atual, n: nome.trim() }) !== salvoRef.current;
  useEffect(() => { onMudou?.(mudou); }, [mudou, onMudou]);

  // Títulos numerados ("Enviar Mensagem #2") acompanham a lista de blocos.
  useEffect(() => {
    setNos((ns) => {
      const todos = ns.map((n) => n.data.no);
      let mudouTitulo = false;
      const novos = ns.map((n) => {
        const titulo = tituloDoNo(n.data.no, todos);
        if (titulo === n.data.titulo) return n;
        mudouTitulo = true;
        return { ...n, data: { ...n.data, titulo } };
      });
      return mudouTitulo ? novos : ns;
    });
  }, [nos.length, setNos]);

  const noSel = nos.find((n) => n.id === selecionado)?.data ?? null;

  const ligar = useCallback((de: string, saida: string, para: string) => {
    setLigacoes((ls) => addEdge({ id: `${de}:${saida}`, source: de, sourceHandle: saida, target: para, ...estilo(saida) },
      ls.filter((l) => !(l.source === de && (l.sourceHandle ?? "proximo") === saida))));
  }, [setLigacoes]);

  const aoLigar = useCallback((c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    ligar(c.source, c.sourceHandle ?? "proximo", c.target);
  }, [ligar]);

  // Soltou a ligação no vazio: abre o menu para criar o próximo passo ali.
  const aoSoltar = useCallback((ev: MouseEvent | TouchEvent, estado: FinalConnectionState) => {
    if (estado.isValid || !estado.fromNode || estado.fromHandle?.type !== "source") return;
    const p = "changedTouches" in ev ? ev.changedTouches[0] : ev;
    setEscolha({ x: p.clientX, y: p.clientY, de: estado.fromNode.id, saida: estado.fromHandle.id ?? "proximo" });
  }, []);

  const criarPasso = (tipo: TipoNo) => {
    if (!escolha) return;
    const r = area.current?.getBoundingClientRect();
    const ponto = escolha.de ? { x: escolha.x + 40, y: escolha.y - 30 }
      : { x: (r?.left ?? 0) + (r?.width ?? 800) / 2 - 130, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 - 60 };
    const pos = screenToFlowPosition(ponto);
    const no = noPadrao(tipo, pos.x, pos.y);
    setNos((ns) => {
      const todos = [...ns.map((n) => n.data.no), no];
      return [...ns.map((n) => ({ ...n, selected: false })), { ...paraNos({ nos: todos, ligacoes: [] }).at(-1)!, selected: true }];
    });
    if (escolha.de) ligar(escolha.de, escolha.saida ?? "proximo", no.id);
    setSelecionado(no.id);
    setEscolha(null);
  };

  const mudarDados = (id: string, d: Partial<DadosNo>) => {
    setNos((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, no: { ...n.data.no, dados: { ...n.data.no.dados, ...d } } } } : n)));
    if (d.opcoes) {
      const validas = new Set([...d.opcoes.map((o) => o.id), "invalida"]);
      setLigacoes((ls) => ls.filter((l) => l.source !== id || validas.has(l.sourceHandle ?? "")));
    }
  };

  const excluirBloco = (id: string) => {
    setNos((ns) => ns.filter((n) => n.id !== id));
    setLigacoes((ls) => ls.filter((l) => l.source !== id && l.target !== id));
    setSelecionado(null);
  };

  const salvar = async (): Promise<boolean> => {
    if (!nome.trim()) { toast.error("Dê um nome ao fluxo."); return false; }
    if (errosParaSalvar.length > 0) { toast.error(errosParaSalvar[0]); return false; }
    setSalvando(true);
    try {
      await onSalvar(nome.trim(), atual);
      toast.success(emUso ? "Salvo: o robô já usa esta versão" : "Fluxo salvo");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar");
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const acao = async (fn: () => Promise<void>, ok?: string) => {
    setSalvando(true);
    try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível concluir"); }
    finally { setSalvando(false); }
  };

  const usar = async () => {
    if (erros.length > 0) { toast.error(erros[0]); return; }
    if (mudou && !(await salvar())) return;
    await acao(onUsar, `O robô agora usa "${nome.trim()}"`);
  };

  const descartar = () => {
    setNos(paraNos(fluxo));
    setLigacoes(paraLigacoes(fluxo));
    setNome(nomeSalvo);
    setSelecionado(null);
  };

  const arrumar = () => {
    const f = organizar(atual);
    setNos((ns) => ns.map((n) => {
      const no = f.nos.find((x) => x.id === n.id);
      return no ? { ...n, position: { x: no.x, y: no.y } } : n;
    }));
    requestAnimationFrame(() => fitView({ padding: 0.2, duration: 300, maxZoom: 1 }));
  };

  return (
    <div className="fluxo-mb flex h-full flex-col bg-white">
      <style>{`
        .fluxo-mb .react-flow__edge.selected .react-flow__edge-path,
        .fluxo-mb .react-flow__edge:hover .react-flow__edge-path { stroke-width: 3px !important; filter: brightness(.8); }
        .fluxo-mb .react-flow__controls { box-shadow: none; gap: 8px; display: flex; flex-direction: column; }
        .fluxo-mb .react-flow__controls-button { width: 36px; height: 36px; border-radius: 10px; border: 1px solid #e2e8f0; background: #fff; box-shadow: 0 1px 2px rgba(15,23,42,.06); }
        .fluxo-mb .react-flow__controls-button svg { max-width: 14px; max-height: 14px; }
      `}</style>

      {/* Barra do topo */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <Link to="/conversas/robo" className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
          onClick={(e) => { if (mudou && !confirm("Há alterações não salvas. Sair mesmo assim?")) e.preventDefault(); }}>
          <ArrowLeft className="h-4 w-4" /> Robô
        </Link>
        <ChevronRight className="h-4 w-4 text-slate-300" />
        <label className="group flex min-w-0 items-center gap-1.5">
          <input value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} aria-label="Nome do fluxo"
            className="w-56 min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold text-slate-800 outline-none hover:border-slate-200 focus:border-slate-300 sm:w-72" />
          <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-slate-600" />
        </label>
        {emUso && <span className="flex shrink-0 items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-[11px] font-semibold text-white"><span className="h-1.5 w-1.5 rounded-full bg-white" /> EM USO</span>}

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1.5 text-sm text-slate-500 sm:flex">
            <span className={`h-2 w-2 rounded-full ${mudou ? "bg-amber-500" : "bg-emerald-500"}`} /> {mudou ? "Não salvo" : "Salvo"}
          </span>
          {mudou && <Button variant="ghost" size="sm" onClick={descartar}><RotateCcw className="mr-1.5 h-4 w-4" /> Descartar</Button>}
          <Button variant="outline" size="sm" onClick={arrumar} title="Organizar os blocos"><LayoutGrid className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Organizar</span></Button>
          <Button variant="outline" size="sm" onClick={() => setTestando((v) => !v)}><Smartphone className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Testar</span></Button>
          <Button size="sm" className="bg-emerald-500 text-white hover:bg-emerald-600" onClick={() => void salvar()} disabled={salvando || !mudou}>
            {salvando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Salvar
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Mais ações"><MoreVertical className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {emUso
                ? <DropdownMenuItem onClick={() => void acao(onParar, "O robô voltou para o menu simples")}><Bot className="mr-2 h-4 w-4" /> Voltar ao menu simples</DropdownMenuItem>
                : <DropdownMenuItem onClick={() => void usar()}><CheckCircle2 className="mr-2 h-4 w-4" /> Usar no robô</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => void acao(onDuplicar)}><Copy className="mr-2 h-4 w-4" /> Duplicar</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={emUso}
                onClick={() => { if (confirm(`Excluir o fluxo "${nomeSalvo}"? Não dá para desfazer.`)) void acao(onExcluir); }}>
                <Trash2 className="mr-2 h-4 w-4" /> Excluir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* Barra lateral: edita o passo escolhido; sem passo, mostra o resumo do fluxo. No celular, abre por cima do desenho. */}
        <aside className={`w-[340px] max-w-[92vw] shrink-0 overflow-y-auto border-r bg-white ${noSel ? "absolute inset-y-0 left-0 z-30 shadow-xl md:static md:shadow-none" : "hidden md:block"}`}>
          {noSel ? (
            <PainelNo key={noSel.no.id} no={noSel.no} titulo={noSel.titulo}
              onMudar={(d) => mudarDados(noSel.no.id, d)} onExcluir={() => excluirBloco(noSel.no.id)} onFechar={() => setSelecionado(null)} />
          ) : (
            <div className="space-y-6 p-5">
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><span className="flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-[11px]">1</span> Quando a cliente…</p>
                <div className="rounded-xl border bg-slate-50 p-3 text-[13px] text-slate-600">
                  manda mensagem no WhatsApp da loja. Quem recebe resposta, expediente e limites ficam em <Link to="/conversas/robo" className="font-medium text-primary hover:underline">Configurações</Link>.
                </div>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><span className="flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-[11px]">2</span> Adicionar passo</p>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(INFO_NO) as TipoNo[]).filter((t) => t !== "inicio").map((t) => {
                    const Icone = ICONE[t];
                    return (
                      <button key={t} type="button" onClick={() => criarPassoDireto(t)}
                        className="flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left text-[13px] text-slate-700 hover:border-slate-400 hover:bg-slate-50">
                        <Icone className="h-4 w-4 shrink-0" style={{ color: INFO_NO[t].cor }} /> {INFO_NO[t].titulo}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><span className="flex h-5 w-5 items-center justify-center rounded bg-slate-100 text-[11px]">3</span> Verificação</p>
                {errosParaSalvar.length === 0 ? (
                  <p className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-[13px] text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Tudo certo para salvar.</p>
                ) : (
                  <ul className="space-y-1.5 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-900">
                    {errosParaSalvar.map((e) => <li key={e} className="flex gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{e}</li>)}
                  </ul>
                )}
              </div>
            </div>
          )}
        </aside>

        {/* Desenho */}
        <div ref={area} className="relative min-w-0 flex-1 bg-[#f6f7f9]">
          <ReactFlow
            nodes={nos}
            edges={ligacoes}
            nodeTypes={tiposDeNo}
            onNodesChange={aoMudarNos}
            onEdgesChange={aoMudarLigacoes}
            onConnect={aoLigar}
            onConnectEnd={aoSoltar}
            onNodeClick={(_, n) => setSelecionado(n.id)}
            onPaneClick={() => { setSelecionado(null); setEscolha(null); }}
            onNodesDelete={(ds) => { if (ds.some((d) => d.id === selecionado)) setSelecionado(null); }}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
            minZoom={0.2}
            maxZoom={1.5}
            connectionRadius={40}
            connectionLineStyle={{ stroke: CINZA, strokeWidth: 2 }}
            deleteKeyCode={["Delete", "Backspace"]}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1.6} color="#cfd5dd" />
            <Controls showInteractive={false} position="bottom-right" />
          </ReactFlow>

          <p className="pointer-events-none absolute left-1/2 top-3 z-10 hidden -translate-x-1/2 rounded-lg border bg-white/95 px-3 py-1.5 text-[12px] text-slate-600 shadow-sm lg:block">
            👆 Clique num passo para editar. Arraste a bolinha de um botão até outro bloco para ligar, ou solte no vazio para criar.
          </p>

          <Button size="icon" aria-label="Adicionar passo"
            className="absolute right-5 top-5 z-10 h-12 w-12 rounded-full bg-emerald-500 text-white shadow-lg hover:bg-emerald-600"
            onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setEscolha((v) => (v && !v.de ? null : { x: r.right, y: r.bottom })); }}>
            <Plus className="h-6 w-6" />
          </Button>

          {escolha && (escolha.x > 0 || escolha.y > 0) && (() => {
            const r = area.current?.getBoundingClientRect();
            const esquerda = escolha.de ? escolha.x - (r?.left ?? 0) + 12 : (r?.width ?? 0) - 240 - 20;
            const topo = escolha.de ? escolha.y - (r?.top ?? 0) - 20 : 72;
            return (
              <div className="absolute z-30 w-60 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-3 shadow-xl"
                style={{ left: Math.max(8, Math.min(esquerda, (r?.width ?? 0) - 248)), top: Math.max(8, Math.min(topo, (r?.height ?? 0) - 330)) }}>
                <div className="mb-1 flex items-center justify-between px-2">
                  <p className="text-sm font-semibold text-slate-800">{escolha.de ? "Escolha o próximo passo 👇" : "Adicionar passo"}</p>
                  <button type="button" onClick={() => setEscolha(null)} aria-label="Fechar"><X className="h-4 w-4 text-slate-400" /></button>
                </div>
                <ListaPassos onEscolher={criarPasso} />
              </div>
            );
          })()}

          {testando && <Simulador fluxo={atual} contexto={contexto} onFechar={() => setTestando(false)} />}
        </div>
      </div>
    </div>
  );

  /** Botões da barra lateral: cria o passo no meio do desenho, sem ligação. */
  function criarPassoDireto(tipo: TipoNo) {
    const r = area.current?.getBoundingClientRect();
    const pos = screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 800) / 2 - 130, y: (r?.top ?? 0) + (r?.height ?? 600) / 2 - 60 });
    const no = noPadrao(tipo, pos.x + Math.random() * 30, pos.y + Math.random() * 30);
    setNos((ns) => {
      const todos = [...ns.map((n) => n.data.no), no];
      return [...ns.map((n) => ({ ...n, selected: false })), { ...paraNos({ nos: todos, ligacoes: [] }).at(-1)!, selected: true }];
    });
    setSelecionado(no.id);
    setEscolha(null);
  }
}

function Contador({ n, max = LIMITE_TEXTO }: { n: number; max?: number }) {
  return <span className={`text-[11px] ${n > max ? "text-destructive" : "text-muted-foreground"}`}>{n}/{max}</span>;
}

function PainelNo({ no, titulo, onMudar, onExcluir, onFechar }: {
  no: NoFluxo; titulo: string; onMudar: (d: Partial<DadosNo>) => void; onExcluir: () => void; onFechar: () => void;
}) {
  const d = no.dados;
  const info = INFO_NO[no.tipo];
  const Icone = ICONE[no.tipo];
  const temTexto = ["mensagem", "menu", "pergunta", "atendente", "fim"].includes(no.tipo);
  const opcoes = d.opcoes ?? [];

  return (
    <aside className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg text-white" style={{ background: info.cor }}><Icone className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{titulo}</p>
          <p className="text-xs text-muted-foreground">{info.descricao}</p>
        </div>
        <Button variant="ghost" size="icon" onClick={onFechar} aria-label="Fechar"><X className="h-4 w-4" /></Button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {no.tipo === "inicio" && (
          <p className="text-sm text-muted-foreground">
            O fluxo começa aqui quando a cliente manda a primeira mensagem, ou quando volta a escrever depois do tempo de silêncio configurado nos limites.
          </p>
        )}

        {temTexto && (
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <Label>{no.tipo === "pergunta" ? "Pergunta" : no.tipo === "menu" ? "Texto antes das opções" : "Mensagem"}{["atendente", "fim"].includes(no.tipo) ? " (opcional)" : ""}</Label>
              <Contador n={(no.tipo === "menu" ? textoDoMenu(no) : d.texto ?? "").length} />
            </div>
            <Textarea rows={5} value={d.texto ?? ""} onChange={(e) => onMudar({ texto: e.target.value })} />
            <p className="text-[11px] text-muted-foreground">Variáveis: {"{nome}"}, {"{nome_completo}"}, {"{telefone}"} e as das perguntas.</p>
          </div>
        )}

        {no.tipo === "menu" && (
          <div className="space-y-2">
            <Label>Opções (a cliente responde com o número)</Label>
            {opcoes.map((o, i) => (
              <div key={o.id} className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#7c3aed] text-xs font-semibold text-white">{i + 1}</span>
                <Input value={o.titulo} maxLength={60} placeholder="Título da opção"
                  onChange={(e) => onMudar({ opcoes: opcoes.map((x) => (x.id === o.id ? { ...x, titulo: e.target.value } : x)) })} />
                <Button variant="ghost" size="icon" disabled={opcoes.length <= 1} aria-label="Remover opção"
                  onClick={() => onMudar({ opcoes: opcoes.filter((x) => x.id !== o.id) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {opcoes.length < 9 && (
              <Button variant="outline" size="sm" onClick={() => onMudar({ opcoes: [...opcoes, { id: novoId("o"), titulo: "" }] })}>
                <Plus className="mr-1.5 h-4 w-4" /> Adicionar opção
              </Button>
            )}
            <p className="text-[11px] text-muted-foreground">
              Cada opção vira uma saída no bloco. Se "Não entendeu" ficar sem ligação, o robô repete o menu uma vez e depois passa para a equipe.
            </p>
          </div>
        )}

        {no.tipo === "pergunta" && (
          <>
            <div className="space-y-1.5">
              <Label>Guardar a resposta na variável</Label>
              <Input value={d.variavel ?? ""} placeholder="data_evento"
                onChange={(e) => onMudar({ variavel: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 30) })} />
              <p className="text-[11px] text-muted-foreground">Use depois como {`{${d.variavel || "variavel"}}`} em outros textos.</p>
            </div>
            <div className="space-y-1.5">
              <Label>Salvar também no cadastro da cliente</Label>
              <Select value={d.campo_lead || "nada"} onValueChange={(v) => onMudar({ campo_lead: (v === "nada" ? "" : v) as CampoLead })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="nada">Não salvar no cadastro</SelectItem>
                  {Object.entries(ROTULO_CAMPO_LEAD).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">A resposta também fica nas notas da cliente no CRM.</p>
            </div>
          </>
        )}

        {no.tipo === "condicao" && (
          <>
            <div className="space-y-1.5">
              <Label>Regra</Label>
              <Select value={d.regra ?? ""} onValueChange={(v) => onMudar({ regra: v as RegraCondicao })}>
                <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>
                  {Object.entries(ROTULO_REGRA).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {d.regra === "palavra" && (
              <div className="space-y-1.5">
                <Label>Palavras (separadas por vírgula)</Label>
                <Input value={d.palavras ?? ""} placeholder="preço, valor, quanto custa" maxLength={300} onChange={(e) => onMudar({ palavras: e.target.value })} />
                <p className="text-[11px] text-muted-foreground">Sem diferença de maiúsculas e acentos.</p>
              </div>
            )}
            {d.regra === "etapa" && <SeletorEtapa valor={d.etapa} onMudar={(etapa) => onMudar({ etapa })} />}
            <p className="text-[11px] text-muted-foreground">O bloco tem duas saídas: Sim e Não.</p>
          </>
        )}

        {no.tipo === "etapa" && (
          <>
            <SeletorEtapa valor={d.etapa} onMudar={(etapa) => onMudar({ etapa })} />
            <p className="text-[11px] text-muted-foreground">Só muda se a conversa já tiver cliente no CRM. Contrato assinado nunca volta atrás.</p>
          </>
        )}

        {no.tipo === "atendente" && (
          <p className="text-[11px] text-muted-foreground">Depois deste bloco o robô fica quieto nessa conversa e a equipe continua.</p>
        )}
        {no.tipo === "fim" && (
          <p className="text-[11px] text-muted-foreground">O robô fica quieto até o tempo de silêncio passar; depois, recomeça do Início.</p>
        )}
      </div>
      {no.tipo !== "inicio" && (
        <div className="border-t p-3">
          <Button variant="ghost" className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onExcluir}>
            <Trash2 className="mr-2 h-4 w-4" /> Excluir bloco
          </Button>
        </div>
      )}
    </aside>
  );
}

function SeletorEtapa({ valor, onMudar }: { valor?: string; onMudar: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label>Etapa do CRM</Label>
      <Select value={valor ?? ""} onValueChange={onMudar}>
        <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
        <SelectContent>
          {CRM_KANBAN_COLUMNS.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

interface Linha { de: "cliente" | "robo" | "evento"; texto: string }

function Simulador({ fluxo, contexto, onFechar }: {
  fluxo: Fluxo; contexto: FluxoEditorProps["contexto"]; onFechar: () => void;
}) {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [texto, setTexto] = useState("");
  const [noExpediente, setNoExpediente] = useState(contexto.noExpediente);
  const [temAgendamento, setTemAgendamento] = useState(false);
  const [etapaInicial, setEtapaInicial] = useState("novo_lead");
  const [estado, setEstado] = useState<EstadoSimulacao>(estadoInicial("novo_lead"));
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: "end" }); }, [linhas.length]);

  const reiniciar = () => { setLinhas([]); setEstado(estadoInicial(etapaInicial)); };

  const enviar = () => {
    const t = texto.trim();
    if (!t) return;
    const ctx: ContextoSimulacao = { ...contexto, nome: "Ana Souza", telefone: "(31) 99999-0000", noExpediente, temAgendamento, etapaCrm: estado.etapaCrm };
    const r = simularMensagem(fluxo, ctx, estado, t);
    setLinhas((ls) => [
      ...ls, { de: "cliente", texto: t },
      ...r.envios.map((e) => ({ de: "robo" as const, texto: e })),
      ...r.eventos.map((e) => ({ de: "evento" as const, texto: e })),
    ]);
    setEstado(r.estado);
    setTexto("");
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-20 flex w-96 max-w-full flex-col border-l bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <Bot className="h-4 w-4 text-[#008069]" />
        <p className="flex-1 text-sm font-semibold">Testar fluxo</p>
        <Button variant="ghost" size="sm" onClick={reiniciar}><RotateCcw className="mr-1 h-3.5 w-3.5" /> Recomeçar</Button>
        <Button variant="ghost" size="icon" onClick={onFechar} aria-label="Fechar"><X className="h-4 w-4" /></Button>
      </div>
      <div className="space-y-2 border-b px-4 py-3 text-xs">
        <p className="text-muted-foreground">Simula uma cliente chamada "Ana Souza". Nada é enviado no WhatsApp.</p>
        <label className="flex items-center gap-2"><Switch checked={noExpediente} onCheckedChange={setNoExpediente} /> Dentro do expediente</label>
        <label className="flex items-center gap-2"><Switch checked={temAgendamento} onCheckedChange={setTemAgendamento} /> Cliente tem horário marcado</label>
        <div className="flex items-center gap-2">
          <span className="shrink-0">Etapa no CRM:</span>
          <Select value={etapaInicial} onValueChange={(v) => { setEtapaInicial(v); setEstado({ ...estadoInicial(v) }); setLinhas([]); }}>
            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
            <SelectContent>{CRM_KANBAN_COLUMNS.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto bg-[#EFEAE2] p-3">
        {linhas.length === 0 && <p className="mt-6 text-center text-xs text-muted-foreground">Escreva como se fosse a cliente, por exemplo "Oi".</p>}
        {linhas.map((l, i) => l.de === "evento" ? (
          <p key={i} className="text-center"><span className="rounded bg-white/80 px-2 py-0.5 text-[11px] text-slate-600">{l.texto}</span></p>
        ) : (
          <div key={i} className={`flex ${l.de === "robo" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-1.5 text-sm shadow-sm ${l.de === "robo" ? "bg-[#D9FDD3]" : "bg-white"}`}>
              {l.de === "robo" && <span className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-[#008069]"><Bot className="h-3 w-3" /> Robô</span>}
              {l.texto}
            </div>
          </div>
        ))}
        <div ref={fim} />
      </div>
      <div className="flex gap-2 border-t p-2">
        <Input value={texto} placeholder="Mensagem da cliente" onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); enviar(); } }} />
        <Button size="icon" className="bg-[#00A884] hover:bg-[#008f6f]" onClick={enviar} aria-label="Enviar"><Send className="h-4 w-4" /></Button>
      </div>
    </aside>
  );
}
