import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Texto da confirmação de exclusão, o mesmo em todas as telas. */
export const confirmarExclusaoLead = (nome: string) =>
  confirm(`Excluir o cadastro de ${nome}? Somem junto as medidas, negociações em aberto e contratos não assinados. Os agendamentos ficam na agenda, sem cliente ligada. Não dá para desfazer.`);

/** Lixeira na linha da lista de clientes (só é mostrada para admin). Não abre o cadastro ao clicar. */
export function BotaoExcluirLead({ lead, onExcluir }: { lead: { id: string; nome: string }; onExcluir: (leadId: string) => Promise<boolean> }) {
  const [excluindo, setExcluindo] = useState(false);
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
      aria-label={`Excluir ${lead.nome}`}
      title="Excluir cliente"
      disabled={excluindo}
      onClick={async (e) => {
        e.stopPropagation();
        if (!confirmarExclusaoLead(lead.nome)) return;
        setExcluindo(true);
        await onExcluir(lead.id);
        setExcluindo(false);
      }}
    >
      {excluindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
    </Button>
  );
}
