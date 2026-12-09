import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { CATEGORIA_LABELS, STATUS_LABELS, type CategoriaPeca, type VestidoStatus } from "@/types/acervo";

/** Máximo de peças por envio (o WhatsApp tem freio de rajada; muitas fotos seguidas parecem spam). */
const MAX_PECAS = 6;

interface Peca {
  id: string; nome: string; sku: string | null; categoria_peca: CategoriaPeca; cor: string; tamanho: string; comprimento: string;
  preco_aluguel: number; preco_venda: number; status: VestidoStatus; imagem_url: string; imagens_urls: string[] | null;
}

const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const capa = (p: Peca) => p.imagens_urls?.[0] || p.imagem_url || "";

/** Legenda da foto: nome, cor/tamanho e valor de aluguel. */
function legendaDaPeca(p: Pick<Peca, "nome" | "cor" | "tamanho" | "preco_aluguel">): string {
  const detalhes = [p.cor, p.tamanho && `Tam. ${p.tamanho}`].filter(Boolean).join(" · ");
  return [`*${p.nome}*`, detalhes, p.preco_aluguel > 0 ? `Aluguel: ${reais(p.preco_aluguel)}` : ""].filter(Boolean).join("\n");
}

async function baixarFoto(p: Peca): Promise<File> {
  const r = await fetch(capa(p));
  if (!r.ok) throw new Error(`não consegui carregar a foto de ${p.nome}`);
  const blob = await r.blob();
  const tipo = blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  const ext = tipo.split("/")[1]?.replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "jpg";
  return new File([blob], `${p.sku || p.nome}.${ext}`.replace(/\s+/g, "_"), { type: tipo });
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Envia uma foto com legenda para a conversa aberta. */
  onEnviar: (foto: File, legenda: string) => Promise<void>;
}

export function CatalogoDialog({ open, onClose, onEnviar }: Props) {
  const [busca, setBusca] = useState("");
  const [cat, setCat] = useState<CategoriaPeca | "todas">("todas");
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const { data: pecas = [], isLoading } = useQuery({
    queryKey: ["whatsapp-catalogo"],
    enabled: open,
    staleTime: 60_000,
    queryFn: async (): Promise<Peca[]> => {
      const { data, error } = await supabase.from("vestidos")
        .select("id, nome, sku, categoria_peca, cor, tamanho, comprimento, preco_aluguel, preco_venda, status, imagem_url, imagens_urls")
        .neq("status", "inativo").order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as Peca[];
    },
  });

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return pecas.filter((p) =>
      (cat === "todas" || p.categoria_peca === cat) && !!capa(p) &&
      (!q || p.nome.toLowerCase().includes(q) || p.cor.toLowerCase().includes(q) || (p.sku ?? "").toLowerCase().includes(q)));
  }, [pecas, busca, cat]);

  const alternar = (id: string) => setMarcadas((m) => {
    if (m.includes(id)) return m.filter((x) => x !== id);
    if (m.length >= MAX_PECAS) { toast.info(`Envie até ${MAX_PECAS} peças por vez.`); return m; }
    return [...m, id];
  });

  const enviar = async () => {
    const escolhidas = marcadas.map((id) => pecas.find((p) => p.id === id)).filter((p): p is Peca => !!p);
    if (!escolhidas.length || enviando) return;
    setEnviando(true);
    let ok = 0;
    try {
      for (const p of escolhidas) {
        const foto = await baixarFoto(p);
        // A fila do CRM aceita poucos envios por vez ("aguarde: já há mensagens na fila"): espera abrir vaga.
        for (let tentativa = 0; ; tentativa++) {
          try { await onEnviar(foto, legendaDaPeca(p)); break; } catch (e) {
            if (!(e instanceof Error && e.message.includes("aguarde")) || tentativa >= 30) throw e;
            await new Promise((r) => setTimeout(r, 2_000));
          }
        }
        ok++;
      }
      toast.success(ok === 1 ? "Peça enviada" : `${ok} peças enviadas`);
      setMarcadas([]);
      onClose();
    } catch (e) {
      toast.error(`${ok ? `${ok} enviada(s); ` : ""}${e instanceof Error ? e.message : "não foi possível enviar"}`);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !enviando) onClose(); }}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Enviar catálogo</DialogTitle>
          <DialogDescription>Marque até {MAX_PECAS} peças do acervo. Cada uma vai como foto, com nome, cor, tamanho e valor do aluguel.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Buscar por nome, cor ou SKU" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(["todas", ...Object.keys(CATEGORIA_LABELS)] as Array<CategoriaPeca | "todas">).map((c) => (
            <Button key={c} size="sm" variant={cat === c ? "secondary" : "ghost"} onClick={() => setCat(c)}>
              {c === "todas" ? "Todas" : CATEGORIA_LABELS[c]}
            </Button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isLoading ? (
            <div className="flex justify-center p-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : filtradas.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">Nenhuma peça com foto encontrada.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {filtradas.map((p) => {
                const marcada = marcadas.includes(p.id);
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => alternar(p.id)} disabled={enviando}
                      className={`relative w-full overflow-hidden rounded-lg border text-left ${marcada ? "border-[#00A884] ring-2 ring-[#00A884]" : "hover:border-foreground/30"}`}>
                      <img src={capa(p)} alt="" loading="lazy" className="aspect-[3/4] w-full object-cover" />
                      {marcada && (
                        <span className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#00A884] text-white">
                          <Check className="h-4 w-4" />
                        </span>
                      )}
                      <div className="p-2">
                        <p className="truncate text-sm font-medium">{p.nome}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[p.cor, p.tamanho && `Tam. ${p.tamanho}`].filter(Boolean).join(" · ")}
                        </p>
                        <p className="text-xs">{p.preco_aluguel > 0 ? reais(p.preco_aluguel) : "—"}
                          {p.status !== "disponivel" && <span className="ml-1 text-amber-700">· {STATUS_LABELS[p.status]}</span>}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <span className="text-sm text-muted-foreground">{marcadas.length} de {MAX_PECAS} marcada(s)</span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={enviando}>Cancelar</Button>
            <Button className="bg-[#00A884] text-white hover:bg-[#008f6f]" onClick={enviar} disabled={!marcadas.length || enviando}>
              {enviando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Enviar
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
