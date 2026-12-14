import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bot, CheckCircle2, Copy, Loader2, MoreHorizontal, Pencil, Plus, Trash2, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MODELOS_EXEMPLO, fluxoDoMenu, rotaDoFluxo, validarFluxo, type Fluxo } from "@/lib/roboFluxo";
import { useRoboAcoes, useRoboModelos, type ConfigRobo } from "@/hooks/useWhatsappRobo";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Lista de fluxos (modelos) do robô. Abrir um fluxo leva ao editor em tela cheia. */
export function RoboFluxos({ cfg }: { cfg: ConfigRobo }) {
  const { data: modelos = [], isLoading } = useRoboModelos();
  const acoes = useRoboAcoes();
  const navigate = useNavigate();
  const [novoAberto, setNovoAberto] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const usandoFluxo = cfg.modo === "fluxo";
  const emUsoId = usandoFluxo ? cfg.modelo_ativo : null;
  const emUso = modelos.find((m) => m.id === emUsoId);

  // Exemplos prontos + o menu simples atual da loja convertido em blocos.
  const exemplos = useMemo(() => [
    { id: "menu_atual", nome: "Menu atual da loja", descricao: "O menu simples que o robô usa hoje, já em blocos.", criar: () => fluxoDoMenu(cfg) },
    ...MODELOS_EXEMPLO,
  ], [cfg]);

  const executar = async (fn: () => Promise<void>) => {
    setOcupado(true);
    try { await fn(); } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível concluir"); }
    finally { setOcupado(false); }
  };

  const criar = (nome: string, fluxo: Fluxo) => executar(async () => {
    const id = await acoes.salvarModelo(null, nome, fluxo);
    setNovoAberto(false);
    navigate(rotaDoFluxo(id));
  });

  const usar = (id: string, nome: string, fluxo: Fluxo) => executar(async () => {
    const erros = validarFluxo(fluxo);
    if (erros.length > 0) { toast.error(`Abra o fluxo e corrija: ${erros[0]}`); return; }
    await acoes.usarModelo(id);
    toast.success(`O robô agora usa "${nome}"`);
  });

  const excluir = (id: string, nome: string) => {
    if (!confirm(`Excluir o fluxo "${nome}"? Não dá para desfazer.`)) return;
    void executar(async () => { await acoes.excluirModelo(id); toast.success("Fluxo excluído"); });
  };

  const voltarAoMenu = () => {
    if (!confirm("O robô volta a usar o menu simples (aba Configurações). Os fluxos continuam guardados. Continuar?")) return;
    void executar(async () => { await acoes.usarModelo(null); toast.success("O robô voltou para o menu simples"); });
  };

  return (
    <div className="space-y-4">
      {/* O que o robô está usando agora */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Bot className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1 text-sm">
          {usandoFluxo ? (
            <p>O robô está usando o fluxo <b>{emUso?.nome ?? "salvo"}</b>.</p>
          ) : (
            <p>O robô está usando o <b>menu simples</b> (aba Configurações). Escolha um fluxo e clique em <b>Usar no robô</b>.</p>
          )}
          <p className="text-xs text-muted-foreground">Quem recebe resposta, expediente e limites ficam em Configurações e valem para todos os fluxos.</p>
        </div>
        {usandoFluxo && <Button variant="outline" size="sm" onClick={voltarAoMenu} disabled={ocupado}>Voltar ao menu simples</Button>}
        <Popover open={novoAberto} onOpenChange={setNovoAberto}>
          <PopoverTrigger asChild>
            <Button size="sm" className="bg-emerald-500 text-white hover:bg-emerald-600" disabled={ocupado}>
              {ocupado ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />} Novo fluxo
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-1">
            <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Começar a partir de</p>
            {exemplos.map((ex) => (
              <button key={ex.id} type="button" disabled={ocupado} onClick={() => void criar(ex.nome, ex.criar())}
                className="w-full rounded-md px-2 py-2 text-left hover:bg-muted disabled:opacity-50">
                <span className="block text-sm font-medium">{ex.nome}</span>
                <span className="block text-xs text-muted-foreground">{ex.descricao}</span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      </div>

      {isLoading && <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}

      {!isLoading && modelos.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center text-sm text-muted-foreground">
          <Workflow className="h-10 w-10" />
          <p>Nenhum fluxo ainda. Crie o primeiro a partir de um exemplo.</p>
          <Button onClick={() => setNovoAberto(true)}><Plus className="mr-1.5 h-4 w-4" /> Novo fluxo</Button>
        </div>
      )}

      {modelos.length > 0 && (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="hidden grid-cols-[1fr_8rem_10rem_2.5rem] gap-4 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground sm:grid">
            <span>Nome</span><span>Blocos</span><span>Alterado em</span><span />
          </div>
          <ul className="divide-y">
            {modelos.map((m) => (
              <li key={m.id} className="grid grid-cols-[1fr_2.5rem] items-center gap-4 px-4 py-3 hover:bg-muted/30 sm:grid-cols-[1fr_8rem_10rem_2.5rem]">
                <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => navigate(rotaDoFluxo(m.id))}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600"><Workflow className="h-4 w-4" /></span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground hover:underline">{m.nome}</span>
                      {m.id === emUsoId && (
                        <span className="flex shrink-0 items-center gap-1 rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                          <span className="h-1.5 w-1.5 rounded-full bg-white" /> EM USO
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground sm:hidden">{m.fluxo.nos.length} blocos · {quando(m.atualizado_em)}</span>
                  </span>
                </button>
                <span className="hidden text-sm text-muted-foreground sm:block">{m.fluxo.nos.length}</span>
                <span className="hidden text-sm text-muted-foreground sm:block">{quando(m.atualizado_em)}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Ações do fluxo ${m.nome}`} disabled={ocupado}>
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => navigate(rotaDoFluxo(m.id))}><Pencil className="mr-2 h-4 w-4" /> Abrir</DropdownMenuItem>
                    {m.id !== emUsoId && (
                      <DropdownMenuItem onClick={() => void usar(m.id, m.nome, m.fluxo)}><CheckCircle2 className="mr-2 h-4 w-4" /> Usar no robô</DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => void criar(`${m.nome} (cópia)`.slice(0, 60), m.fluxo)}><Copy className="mr-2 h-4 w-4" /> Duplicar</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={m.id === emUsoId} onClick={() => excluir(m.id, m.nome)}>
                      <Trash2 className="mr-2 h-4 w-4" /> Excluir
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
