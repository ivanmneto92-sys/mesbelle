import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, MarkerType,
  addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle, Bot, Columns3, Flag, GitBranch, Headset, HelpCircle, ListOrdered, Loader2, MessageSquare,
  CheckCircle2, LayoutGrid, Play, Plus, RotateCcw, Save, Send, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CRM_KANBAN_COLUMNS } from "@/types/comercial";
import {
  INFO_NO, LIMITE_TEXTO, ROTULO_CAMPO_LEAD, ROTULO_REGRA, estadoInicial, noPadrao, novoId, organizar, saidasDoNo,
  simularMensagem, textoDoMenu, validarFluxo,
  type CampoLead, type ContextoSimulacao, type DadosNo, type EstadoSimulacao, type Fluxo, type NoFluxo,
  type RegraCondicao, type TipoNo,
} from "@/lib/roboFluxo";

const ICONE: Record<TipoNo, typeof Play> = {
  inicio: Play, mensagem: MessageSquare, menu: ListOrdered, pergunta: HelpCircle,
  condicao: GitBranch, etapa: Columns3, atendente: Headset, fim: Flag,
};

type DadosBloco = { no: NoFluxo };
type Bloco = Node<DadosBloco, "bloco">;

const tituloEtapa = (id?: string) => CRM_KANBAN_COLUMNS.find((c) => c.id === id)?.title ?? "—";

/** Resumo de uma linha que aparece dentro do bloco no desenho. */
function resumo(no: NoFluxo): string {
  const d = no.dados;
  switch (no.tipo) {
    case "inicio": return "Cliente manda mensagem";
    case "condicao":
      return d.regra === "palavra" ? `Palavras: ${d.palavras || "—"}`
        : d.regra === "etapa" ? `Etapa: ${tituloEtapa(d.etapa)}`
        : d.regra ? ROTULO_REGRA[d.regra] : "Escolha a regra";
    case "etapa": return `Para: ${tituloEtapa(d.etapa)}`;
    case "pergunta": return `${d.texto || ""}  → {${d.variavel || "?"}}`;
    default: return d.texto || (no.tipo === "atendente" ? "Passa para a equipe" : no.tipo === "fim" ? "Termina aqui" : "");
  }
}

function BlocoNo({ data, selected }: NodeProps<Bloco>) {
  const no = data.no;
  const info = INFO_NO[no.tipo];
  const Icone = ICONE[no.tipo];
  const saidas = saidasDoNo(no);
  return (
    <div
      className={`w-60 rounded-xl border-2 bg-white shadow-sm transition-shadow ${selected ? "shadow-lg" : ""}`}
      style={{ borderColor: selected ? info.cor : `${info.cor}55` }}
    >
      {no.tipo !== "inicio" && (
        // Faixa invisível na borda esquerda inteira: fica fácil soltar a ligação e a ponta
        // da seta encosta na borda do bloco (antes ficava em cima de um conector escuro).
        <Handle
          type="target"
          position={Position.Left}
          isConnectableStart={false}
          className="!left-0 !top-0 !h-full !w-4 !translate-x-0 !translate-y-0 !rounded-none !border-0 !bg-transparent"
        />
      )}
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: info.cor }}>
          <Icone className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800">{info.titulo}</p>
          <p className="line-clamp-2 text-[11px] leading-tight text-slate-500">{resumo(no)}</p>
        </div>
      </div>
      {saidas.length > 0 && (
        <div className="py-1">
          {saidas.map((s) => (
            <div key={s.id} className="relative flex h-6 items-center justify-end pr-4 text-[11px] text-slate-600">
              <span className="truncate pl-3">{s.rotulo || "próximo"}</span>
              <Handle
                id={s.id}
                type="source"
                position={Position.Right}
                className="!h-3 !w-3 !border-2 !border-white"
                style={{ background: s.id === "nao" || s.id === "invalida" ? "#94a3b8" : info.cor }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const tiposDeNo = { bloco: BlocoNo };
const COR_LIGACAO = "#94a3b8";
const estiloLigacao = {
  markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: COR_LIGACAO },
  style: { strokeWidth: 2, stroke: COR_LIGACAO },
};

const paraNos = (f: Fluxo): Bloco[] => f.nos.map((n) => ({
  id: n.id, type: "bloco", position: { x: n.x, y: n.y }, data: { no: n }, deletable: n.tipo !== "inicio",
}));
const paraLigacoes = (f: Fluxo): Edge[] => f.ligacoes.map((l) => ({
  id: `${l.de}:${l.saida}`, source: l.de, sourceHandle: l.saida, target: l.para, ...estiloLigacao,
}));
const paraFluxo = (nos: Bloco[], ligacoes: Edge[]): Fluxo => ({
  nos: nos.map((n) => ({ ...n.data.no, x: Math.round(n.position.x), y: Math.round(n.position.y) })),
  ligacoes: ligacoes.map((e) => ({ de: e.source, saida: e.sourceHandle ?? "proximo", para: e.target })),
});

interface Props {
  nome: string;
  fluxo: Fluxo;
  /** Este modelo é o que o robô está usando agora. */
  emUso: boolean;
  /** Para o simulador (mesmas mensagens e expediente do robô). */
  contexto: Omit<ContextoSimulacao, "nome" | "telefone" | "etapaCrm" | "temAgendamento">;
  onSalvar: (nome: string, fluxo: Fluxo) => Promise<void>;
  /** Robô passa a usar este modelo (salva antes, se tiver mudança). */
  onUsar: () => Promise<void>;
  /** Avisa o painel de modelos que há alteração não salva (para perguntar antes de trocar). */
  onMudou?: (mudou: boolean) => void;
}

export function FluxoEditor(props: Props) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ nome: nomeSalvo, fluxo, emUso, contexto, onSalvar, onUsar, onMudou }: Props) {
  const [nos, setNos, aoMudarNos] = useNodesState<Bloco>(paraNos(fluxo));
  const [ligacoes, setLigacoes, aoMudarLigacoes] = useEdgesState<Edge>(paraLigacoes(fluxo));
  const [nome, setNome] = useState(nomeSalvo);
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [adicionarAberto, setAdicionarAberto] = useState(false);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const area = useRef<HTMLDivElement>(null);
  const assinatura = (f: Fluxo, n: string) => JSON.stringify({ f: paraFluxo(paraNos(f), paraLigacoes(f)), n: n.trim() });
  const salvoRef = useRef(assinatura(fluxo, nomeSalvo));

  // Quando o servidor devolve o modelo salvo (depois de salvar ou recarregar), recomeça dele.
  useEffect(() => {
    setNos(paraNos(fluxo));
    setLigacoes(paraLigacoes(fluxo));
    setNome(nomeSalvo);
    salvoRef.current = assinatura(fluxo, nomeSalvo);
  }, [fluxo, nomeSalvo, setNos, setLigacoes]);

  const atual = useMemo(() => paraFluxo(nos, ligacoes), [nos, ligacoes]);
  // Para usar no robô o Início precisa estar ligado; para só guardar o modelo, não.
  const erros = useMemo(() => validarFluxo(atual), [atual]);
  const errosParaSalvar = emUso ? erros : erros.filter((e) => !/Ligue o bloco Início/.test(e));
  const mudou = JSON.stringify({ f: atual, n: nome.trim() }) !== salvoRef.current;
  useEffect(() => { onMudou?.(mudou); }, [mudou, onMudou]);
  const noSel = nos.find((n) => n.id === selecionado)?.data.no ?? null;

  const aoLigar = useCallback((c: Connection) => {
    if (!c.source || !c.target || c.source === c.target) return;
    // Cada saída vai para um bloco só: ligar de novo troca o destino.
    setLigacoes((ls) => addEdge({ ...c, id: `${c.source}:${c.sourceHandle ?? "proximo"}`, ...estiloLigacao },
      ls.filter((l) => !(l.source === c.source && (l.sourceHandle ?? "proximo") === (c.sourceHandle ?? "proximo")))));
  }, [setLigacoes]);

  const mudarNo = (id: string, mudar: (no: NoFluxo) => NoFluxo) => {
    setNos((ns) => ns.map((n) => (n.id === id ? { ...n, data: { no: mudar(n.data.no) } } : n)));
  };
  const mudarDados = (id: string, d: Partial<DadosNo>) => {
    mudarNo(id, (no) => ({ ...no, dados: { ...no.dados, ...d } }));
    // Opção de menu removida: a ligação dela sai junto.
    if (d.opcoes) {
      const validas = new Set([...d.opcoes.map((o) => o.id), "invalida"]);
      setLigacoes((ls) => ls.filter((l) => l.source !== id || validas.has(l.sourceHandle ?? "")));
    }
  };

  const adicionar = (tipo: TipoNo) => {
    const r = area.current?.getBoundingClientRect();
    const centro = screenToFlowPosition({ x: (r?.left ?? 0) + (r?.width ?? 600) / 2, y: (r?.top ?? 0) + (r?.height ?? 400) / 2 });
    const no = noPadrao(tipo, centro.x - 120 + Math.random() * 40, centro.y - 40 + Math.random() * 40);
    setNos((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...paraNos({ nos: [no], ligacoes: [] })[0], selected: true }]);
    setSelecionado(no.id);
    setAdicionarAberto(false);
  };

  const excluir = (id: string) => {
    setNos((ns) => ns.filter((n) => n.id !== id));
    setLigacoes((ls) => ls.filter((l) => l.source !== id && l.target !== id));
    setSelecionado(null);
  };

  const salvar = async (): Promise<boolean> => {
    if (!nome.trim()) { toast.error("Dê um nome ao modelo."); return false; }
    if (errosParaSalvar.length > 0) { toast.error(errosParaSalvar[0]); return false; }
    setSalvando(true);
    try {
      await onSalvar(nome.trim(), atual);
      toast.success(emUso ? "Modelo salvo: o robô já usa esta versão" : "Modelo salvo");
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o modelo");
      return false;
    } finally {
      setSalvando(false);
    }
  };

  const usar = async () => {
    if (erros.length > 0) { toast.error(erros[0]); return; }
    if (mudou && !(await salvar())) return;
    setSalvando(true);
    try {
      await onUsar();
      toast.success(`O robô agora usa o modelo "${nome.trim()}"`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível usar este modelo");
    } finally {
      setSalvando(false);
    }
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
    requestAnimationFrame(() => fitView({ padding: 0.15, duration: 300 }));
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Input value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} aria-label="Nome do modelo"
          className="h-9 w-64 font-medium" placeholder="Nome do modelo" />
        {emUso ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" /> Em uso pelo robô
          </span>
        ) : null}
        <span className={`text-sm font-medium ${mudou ? "text-destructive" : "text-muted-foreground"}`}>
          {mudou ? "Não salvo!" : "Salvo"}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {mudou && (
            <Button variant="ghost" size="sm" onClick={descartar}><RotateCcw className="mr-1.5 h-4 w-4" /> Descartar</Button>
          )}
          <Button variant="outline" size="sm" onClick={arrumar}><LayoutGrid className="mr-1.5 h-4 w-4" /> Organizar</Button>
          <Button variant="outline" size="sm" onClick={() => setTestando((v) => !v)}>
            <Play className="mr-1.5 h-4 w-4" /> Testar fluxo
          </Button>
          {!emUso && (
            <Button variant="outline" size="sm" onClick={usar} disabled={salvando}>
              <CheckCircle2 className="mr-1.5 h-4 w-4" /> Usar no robô
            </Button>
          )}
          <Button size="sm" onClick={() => void salvar()} disabled={salvando || !mudou}>
            {salvando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Salvar
          </Button>
        </div>
      </div>

      {errosParaSalvar.length > 0 && (
        <div className="flex items-start gap-2 border-b bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <ul className="space-y-0.5">{errosParaSalvar.slice(0, 4).map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      <div className="flex h-[72vh] min-h-[520px]">
        <div ref={area} className="relative min-w-0 flex-1">
          <ReactFlow
            nodes={nos}
            edges={ligacoes}
            nodeTypes={tiposDeNo}
            onNodesChange={aoMudarNos}
            onEdgesChange={aoMudarLigacoes}
            onConnect={aoLigar}
            onNodeClick={(_, n) => setSelecionado(n.id)}
            onPaneClick={() => setSelecionado(null)}
            onNodesDelete={(ds) => { if (ds.some((d) => d.id === selecionado)) setSelecionado(null); }}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.2}
            deleteKeyCode={["Delete", "Backspace"]}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1.5} />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap pannable zoomable position="bottom-right" nodeColor={(n) => INFO_NO[(n.data as DadosBloco).no.tipo].cor} />
          </ReactFlow>

          <Popover open={adicionarAberto} onOpenChange={setAdicionarAberto}>
            <PopoverTrigger asChild>
              <Button size="icon" className="absolute right-4 top-4 z-10 h-12 w-12 rounded-full shadow-lg" aria-label="Adicionar bloco">
                <Plus className="h-6 w-6" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-1">
              {(Object.keys(INFO_NO) as TipoNo[]).filter((t) => t !== "inicio").map((t) => {
                const Icone = ICONE[t];
                return (
                  <button key={t} type="button" onClick={() => adicionar(t)}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-muted">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: INFO_NO[t].cor }}>
                      <Icone className="h-4 w-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-medium">{INFO_NO[t].titulo}</span>
                      <span className="block text-xs text-muted-foreground">{INFO_NO[t].descricao}</span>
                    </span>
                  </button>
                );
              })}
            </PopoverContent>
          </Popover>
          {nos.length <= 1 && (
            <p className="pointer-events-none absolute inset-x-0 top-6 text-center text-sm text-muted-foreground">
              Clique em <b>+</b> para adicionar blocos e arraste das bolinhas para ligar um bloco no outro.
            </p>
          )}
        </div>

        {testando ? (
          <Simulador fluxo={atual} contexto={contexto} onFechar={() => setTestando(false)} />
        ) : noSel ? (
          <PainelNo key={noSel.id} no={noSel} onMudar={(d) => mudarDados(noSel.id, d)} onExcluir={() => excluir(noSel.id)} onFechar={() => setSelecionado(null)} />
        ) : null}
      </div>
    </div>
  );
}

function Contador({ n, max = LIMITE_TEXTO }: { n: number; max?: number }) {
  return <span className={`text-[11px] ${n > max ? "text-destructive" : "text-muted-foreground"}`}>{n}/{max}</span>;
}

function PainelNo({ no, onMudar, onExcluir, onFechar }: {
  no: NoFluxo; onMudar: (d: Partial<DadosNo>) => void; onExcluir: () => void; onFechar: () => void;
}) {
  const d = no.dados;
  const info = INFO_NO[no.tipo];
  const Icone = ICONE[no.tipo];
  const temTexto = ["mensagem", "menu", "pergunta", "atendente", "fim"].includes(no.tipo);
  const opcoes = d.opcoes ?? [];

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l">
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg text-white" style={{ background: info.cor }}><Icone className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{info.titulo}</p>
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
  fluxo: Fluxo; contexto: Props["contexto"]; onFechar: () => void;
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
    <aside className="flex w-96 shrink-0 flex-col border-l">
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
