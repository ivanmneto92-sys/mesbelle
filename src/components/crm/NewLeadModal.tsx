import { useEffect, useState } from "react";
import { Lead } from "@/types/comercial";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { leadSchema, firstZodError } from "@/lib/schemas";
import { useAuth } from "@/contexts/AuthContext";
import { capitalizarPrimeiraLetra } from "@/lib/formatters";
import { useVerificarCliente } from "@/hooks/useVerificarCliente";
import { AvisoClienteExistente } from "./AvisoClienteExistente";
import { ROTULO_CAMPO, type CampoUnico } from "@/lib/telefone";

interface NewLeadModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (lead: Omit<Lead, "id" | "criadoEm" | "statusFunil">) => Lead | Promise<Lead | null>;
  /** Abre o cadastro que já tem o telefone/e-mail/CPF digitado. */
  onAbrirExistente?: (leadId: string) => void;
  /** Dados já conhecidos (ex.: nome e telefone vindos de uma conversa do WhatsApp). */
  inicial?: { nome?: string; telefone?: string };
}

const tiposEvento = ["Casamento", "Formatura", "Gala", "Debutante", "Festa", "Outro"];

const formInicial = (vendedorResponsavel: string) => ({
  nome: "", telefone: "", email: "", cpf: "", endereco: "",
  tipoEvento: "", dataEvento: "", notasInternas: "", vendedorResponsavel,
});

export function NewLeadModal({ open, onClose, onSave, onAbrirExistente, inicial }: NewLeadModalProps) {
  const { user } = useAuth();
  // "Vendedor responsável" é preenchido com quem está logado no momento do
  // cadastro — antes vinha fixo como "Juliana Costa" (nome de exemplo dos
  // dados de demonstração original), então todo lead criado por qualquer
  // pessoa aparecia atribuído à mesma vendedora, independente de quem
  // realmente cadastrou.
  const [form, setForm] = useState(formInicial(user?.name ?? ""));

  // Ao abrir com dados iniciais (conversa do WhatsApp), preenche nome e telefone.
  useEffect(() => {
    if (open && inicial) setForm((f) => ({ ...f, nome: inicial.nome ?? f.nome, telefone: inicial.telefone ?? f.telefone }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, inicial?.nome, inicial?.telefone]);

  const update = (field: string, value: string) => setForm((f) => ({ ...f, [field]: value }));

  // Telefone, e-mail e CPF são únicos na loja: avisa enquanto digita e não
  // deixa criar um segundo cadastro da mesma cliente.
  const { existentes, bloqueantes } = useVerificarCliente({ telefone: form.telefone, email: form.email, cpf: form.cpf });

  const handleSave = async () => {
    if (bloqueantes.length > 0) {
      const campos = [...new Set(bloqueantes.map((b) => ROTULO_CAMPO[b.campo as CampoUnico]))].join(" e ");
      toast.error(`Esse ${campos} já pertence a ${bloqueantes[0].nome}. Use o cadastro dela em vez de criar outro.`);
      return;
    }
    const parsed = leadSchema.safeParse(form);
    if (!parsed.success) {
      toast.error(firstZodError(parsed.error));
      return;
    }
    try {
      const salvo = await onSave(parsed.data as Omit<Lead, "id" | "criadoEm" | "statusFunil">);
      // addLead já mostrou o motivo (ex.: telefone já cadastrado) — mantém o
      // formulário aberto para corrigir em vez de anunciar sucesso.
      if (!salvo) return;
      toast.success("Lead cadastrado com sucesso!");
      setForm(formInicial(user?.name ?? ""));
      onClose();
    } catch {
      toast.error("Erro ao salvar lead");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-serif">Novo Lead / Cliente</DialogTitle>
          <DialogDescription>Preencha os dados do novo lead para iniciar o atendimento.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 mt-2">
          <div>
            <Label>Nome *</Label>
            <Input value={form.nome} onChange={(e) => update("nome", capitalizarPrimeiraLetra(e.target.value))} placeholder="Nome completo" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Telefone *</Label>
              <Input value={form.telefone} onChange={(e) => update("telefone", e.target.value)} placeholder="(11) 99999-9999" />
            </div>
            <div>
              <Label>CPF</Label>
              <Input value={form.cpf} onChange={(e) => update("cpf", e.target.value)} placeholder="000.000.000-00" />
            </div>
          </div>
          <div>
            <Label>Email</Label>
            <Input value={form.email} onChange={(e) => update("email", e.target.value)} placeholder="email@exemplo.com" />
          </div>
          <AvisoClienteExistente
            existentes={existentes}
            onAbrir={onAbrirExistente ? (id) => { onClose(); onAbrirExistente(id); } : undefined}
          />
          <div>
            <Label>Endereço</Label>
            <Input value={form.endereco} onChange={(e) => update("endereco", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Tipo de Evento</Label>
              <Select value={form.tipoEvento} onValueChange={(v) => update("tipoEvento", v)}>
                <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                <SelectContent>
                  {tiposEvento.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Data do Evento</Label>
              <Input type="date" value={form.dataEvento} onChange={(e) => update("dataEvento", e.target.value)} />
            </div>
          </div>
          <Button onClick={handleSave} disabled={bloqueantes.length > 0}>Cadastrar Lead</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
