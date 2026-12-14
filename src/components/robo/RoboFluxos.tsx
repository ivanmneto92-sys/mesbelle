import { useCallback, useMemo, useState } from "react";
import { CheckCircle2, Copy, Loader2, MoreHorizontal, Plus, Trash2, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MODELOS_EXEMPLO, fluxoDoMenu, type Fluxo } from "@/lib/roboFluxo";
import { useRoboAcoes, useRoboModelos, type ConfigRobo } from "@/hooks/useWhatsappRobo";
import { FluxoEditor } from "./FluxoEditor";

interface Props {
  cfg: ConfigRobo;
  contexto: { noExpediente: boolean; naoEntendi: string; transferencia: string };
}

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Painel de modelos (à esquerda) + editor do modelo aberto. */
export function RoboFluxos({ cfg, contexto }: Props) {
  const { data: modelos = [], isLoading } = useRoboModelos();
  const acoes = useRoboAcoes();
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [novoAberto, setNovoAberto] = useState(false);
  const [criando, setCriando] = useState(false);
  const [mudou, setMudou] = useState(false);
  const aoMudar = useCallback((v: boolean) => setMudou(v), []);

  const usandoFluxo = cfg.modo === "fluxo";
  const emUsoId = usandoFluxo ? cfg.modelo_ativo : null;
  const aberto = modelos.find((m) => m.id === abertoId) ?? modelos.find((m) => m.id === emUsoId) ?? modelos[0] ?? null;

  // Exemplos prontos + o menu simples atual da loja convertido em blocos.
  const exemplos = useMemo(() => [
    { id: "menu_atual", nome: "Menu atual da loja", descricao: "O menu simples que o robô usa hoje, já em blocos.", criar: () => fluxoDoMenu(cfg) },
    ...MODELOS_EXEMPLO,
  ], [cfg]);

  const podeTrocar = () => !mudou || confirm("Há alterações não salvas neste modelo. Descartar e continuar?");

  const abrir = (id: string) => {
    if (id === aberto?.id || !podeTrocar()) return;
    setMudou(false);
    setAbertoId(id);
  };

  const criar = async (nome: string, fluxo: Fluxo) => {
    if (!podeTrocar()) return;
    setCriando(true);
    try {
      const id = await acoes.salvarModelo(null, nome, fluxo);
      setMudou(false);
      setAbertoId(id);
      setNovoAberto(false);
      toast.success(`Modelo "${nome}" criado`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível criar o modelo");
    } finally {
      setCriando(false);
    }
  };

  const excluir = async (id: string, nome: string) => {
    if (!confirm(`Excluir o modelo "${nome}"? Não dá para desfazer.`)) return;
    try {
      await acoes.excluirModelo(id);
      if (id === aberto?.id) { setMudou(false); setAbertoId(null); }
      toast.success("Modelo excluído");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível excluir");
    }
  };

  const voltarAoMenu = async () => {
    if (!confirm("O robô volta a usar o menu simples (aba Configurações). Os modelos continuam guardados. Continuar?")) return;
    try {
      await acoes.usarModelo(null);
      toast.success("O robô voltou para o menu simples");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível alterar");
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[17rem_1fr]">
      <aside className="flex flex-col rounded-xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="flex items-center gap-2 text-sm font-semibold"><Workflow className="h-4 w-4" /> Modelos</p>
          <Popover open={novoAberto} onOpenChange={setNovoAberto}>
            <PopoverTrigger asChild>
              <Button size="sm" disabled={criando}>
                {criando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />} Novo
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-1">
              <p className="px-2 py-1.5 text-xs font-medium text-muted-foreground">Começar a partir de</p>
              {exemplos.map((ex) => (
                <button key={ex.id} type="button" disabled={criando} onClick={() => void criar(ex.nome, ex.criar())}
                  className="w-full rounded-md px-2 py-2 text-left hover:bg-muted disabled:opacity-50">
                  <span className="block text-sm font-medium">{ex.nome}</span>
                  <span className="block text-xs text-muted-foreground">{ex.descricao}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto p-2 xl:max-h-[72vh]">
          {isLoading && <li className="flex justify-center p-4"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></li>}
          {!isLoading && modelos.length === 0 && (
            <li className="p-3 text-sm text-muted-foreground">Nenhum modelo ainda. Clique em <b>Novo</b> e escolha um exemplo para começar.</li>
          )}
          {modelos.map((m) => {
            const ativo = m.id === aberto?.id;
            return (
              <li key={m.id}>
                <div className={`group flex items-center gap-1 rounded-lg border px-2 py-2 ${ativo ? "border-primary/40 bg-primary/5" : "border-transparent hover:bg-muted"}`}>
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => abrir(m.id)}>
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-medium">{m.nome}</span>
                      {m.id === emUsoId && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Em uso" />}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {m.id === emUsoId ? "Em uso pelo robô · " : ""}{m.fluxo.nos.length} blocos · {quando(m.atualizado_em)}
                    </span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={`Ações do modelo ${m.nome}`}>
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => void criar(`${m.nome} (cópia)`.slice(0, 60), m.fluxo)}>
                        <Copy className="mr-2 h-4 w-4" /> Duplicar
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={m.id === emUsoId}
                        onClick={() => void excluir(m.id, m.nome)}>
                        <Trash2 className="mr-2 h-4 w-4" /> Excluir
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="border-t px-4 py-3 text-xs text-muted-foreground">
          {usandoFluxo ? (
            <>
              <p>O robô usa: <b className="text-foreground">{modelos.find((m) => m.id === emUsoId)?.nome ?? "fluxo salvo"}</b></p>
              <button type="button" className="mt-1 text-primary underline-offset-2 hover:underline" onClick={() => void voltarAoMenu()}>
                Voltar ao menu simples
              </button>
            </>
          ) : (
            <p>O robô usa o <b className="text-foreground">menu simples</b>. Abra um modelo e clique em <b>Usar no robô</b>.</p>
          )}
        </div>
      </aside>

      <div className="min-w-0">
        {aberto ? (
          <FluxoEditor
            key={aberto.id}
            nome={aberto.nome}
            fluxo={aberto.fluxo}
            emUso={aberto.id === emUsoId}
            contexto={contexto}
            onMudou={aoMudar}
            onSalvar={async (nome, fluxo) => { await acoes.salvarModelo(aberto.id, nome, fluxo); }}
            onUsar={() => acoes.usarModelo(aberto.id)}
          />
        ) : (
          <div className="flex h-[60vh] flex-col items-center justify-center gap-3 rounded-xl border border-dashed text-center text-sm text-muted-foreground">
            <Workflow className="h-10 w-10" />
            <p>Crie um modelo para montar o fluxo do robô.</p>
            <Button onClick={() => setNovoAberto(true)}><Plus className="mr-1.5 h-4 w-4" /> Novo modelo</Button>
          </div>
        )}
      </div>
    </div>
  );
}
