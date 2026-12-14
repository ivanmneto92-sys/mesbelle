import { useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { podeApagarParaTodos, type MensagemWhatsapp } from "@/lib/whatsapp";

type Escolha = "todos" | "crm";

/** Setinha no canto do balão (aparece ao passar o mouse; no celular fica sempre visível) com as opções de apagar. */
export function MenuMensagem({ m, onApagar }: {
  m: MensagemWhatsapp;
  onApagar: (mensagemId: number, paraTodos: boolean) => Promise<void>;
}) {
  const [escolha, setEscolha] = useState<Escolha | null>(null);
  const [apagando, setApagando] = useState(false);
  const paraTodos = podeApagarParaTodos(m);

  const confirmar = async () => {
    if (!escolha) return;
    setApagando(true);
    try {
      await onApagar(m.id, escolha === "todos");
      if (escolha === "crm") toast.success("Mensagem apagada do CRM.");
      setEscolha(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível apagar");
    } finally {
      setApagando(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="absolute right-1 top-1 rounded-full bg-inherit p-0.5 text-[#54656F] opacity-100 shadow-sm md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          aria-label="Opções da mensagem">
          <ChevronDown className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {paraTodos && <DropdownMenuItem onSelect={() => setEscolha("todos")}>Apagar para todos</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => setEscolha("crm")}>Apagar só no CRM</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={escolha !== null} onOpenChange={(aberto) => { if (!aberto && !apagando) setEscolha(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{escolha === "todos" ? "Apagar para todos?" : "Apagar só no CRM?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {escolha === "todos"
                ? "A mensagem some do WhatsApp do cliente e do celular da loja. No lugar dela aparece \"Esta mensagem foi apagada\". Não dá para desfazer."
                : "A mensagem some desta conversa no CRM, para toda a equipe. O cliente continua vendo a mensagem no WhatsApp dele."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={apagando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={apagando}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => { e.preventDefault(); void confirmar(); }}>
              {apagando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Apagar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
