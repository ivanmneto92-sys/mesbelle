import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useWhatsappAcoes, useWhatsappLiberados } from "@/hooks/useWhatsapp";
import { formatarTelefone } from "@/lib/whatsapp";

interface Props {
  open: boolean;
  onClose: () => void;
  modo: "liberados" | "todos";
}

export function LiberadosDialog({ open, onClose, modo }: Props) {
  const acoes = useWhatsappAcoes();
  const { data: liberados = [] } = useWhatsappLiberados(open);
  const [telefone, setTelefone] = useState("");
  const [nome, setNome] = useState("");

  const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : "Não foi possível salvar");

  const adicionar = async () => {
    try {
      await acoes.liberar(telefone, nome);
      setTelefone(""); setNome("");
    } catch (e) { erro(e); }
  };

  const trocarModo = async () => {
    if (modo === "liberados" && !window.confirm(
      "Liberar TODAS as conversas individuais do WhatsApp conectado? Qualquer número que escrever vira lead e as conversas pessoais passam a ser gravadas.")) return;
    try { await acoes.definirModo(modo === "liberados" ? "todos" : "liberados"); } catch (e) { erro(e); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Números liberados</DialogTitle>
          <DialogDescription>
            No modo "Só números liberados", o conector ignora qualquer conversa fora desta lista: ela não é gravada nem
            sai do servidor da VPS. Use para testar com o seu número sem expor o resto.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between rounded-md border p-2.5 text-sm">
          <span>Modo atual: <strong>{modo === "liberados" ? "Só números liberados" : "Todos"}</strong></span>
          <Button size="sm" variant="outline" onClick={trocarModo}>
            {modo === "liberados" ? "Liberar todos" : "Voltar para só liberados"}
          </Button>
        </div>

        <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
          <div className="space-y-1"><Label htmlFor="lib-tel" className="text-xs">Telefone (com DDD)</Label>
            <Input id="lib-tel" inputMode="tel" value={telefone} onChange={(e) => setTelefone(e.target.value)} placeholder="(11) 98888-7777" /></div>
          <div className="space-y-1"><Label htmlFor="lib-nome" className="text-xs">Nome (opcional)</Label>
            <Input id="lib-nome" value={nome} onChange={(e) => setNome(e.target.value)} /></div>
          <Button onClick={adicionar} disabled={telefone.replace(/\D/g, "").length < 10}>Liberar</Button>
        </div>

        <ul className="max-h-56 overflow-y-auto divide-y rounded-md border">
          {liberados.length === 0 && <li className="p-3 text-sm text-muted-foreground text-center">Nenhum número liberado ainda.</li>}
          {liberados.map((n) => (
            <li key={n.chave} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="flex-1 truncate">{n.nome ? `${n.nome} · ` : ""}{formatarTelefone(n.telefone)}</span>
              <Button size="icon" variant="ghost" aria-label="Remover" onClick={() => acoes.removerLiberado(n.chave).catch(erro)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
