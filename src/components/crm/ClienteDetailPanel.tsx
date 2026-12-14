import { useState, useEffect } from "react";
import { Lead, MedidasCliente } from "@/types/comercial";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { MessageCircle, Save, User, Ruler, FileText, History, CalendarClock, X, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useVerificarCliente } from "@/hooks/useVerificarCliente";
import { AvisoClienteExistente } from "./AvisoClienteExistente";

interface ClienteDetailPanelProps {
  lead: Lead | null;
  medidas?: MedidasCliente;
  open: boolean;
  onClose: () => void;
  onUpdateLead: (leadId: string, data: Partial<Lead>) => boolean | Promise<boolean | undefined> | undefined;
  onUpdateMedidas: (leadId: string, data: Omit<MedidasCliente, "leadId">) => boolean | Promise<boolean | undefined> | undefined;
  /** Abre outro cadastro (quando o telefone/e-mail/CPF editado já é de outra cliente). */
  onAbrirLead?: (leadId: string) => void;
  /** Abre a conversa do lead na aba Conversas (WhatsApp dentro do CRM). */
  onConversar?: (leadId: string) => void;
  /** Só é passado para admin: mostra o botão Excluir cliente. */
  onExcluirLead?: (leadId: string) => Promise<boolean>;
}

export function ClienteDetailPanel({ lead, medidas, open, onClose, onUpdateLead, onUpdateMedidas, onAbrirLead, onConversar, onExcluirLead }: ClienteDetailPanelProps) {
  const [excluindo, setExcluindo] = useState(false);
  const [activeSection, setActiveSection] = useState<"dados" | "medidas" | "notas" | "historico">("dados");
  const [editData, setEditData] = useState<Partial<Lead>>({});
  const [editMedidas, setEditMedidas] = useState<Omit<MedidasCliente, "leadId">>({
    busto: "", cintura: "", quadril: "", altura: "", salto: "", manequim: "",
  });
  const [notas, setNotas] = useState("");
  const [provaData, setProvaDataLocal] = useState("");
  const [provaHora, setProvaHoraLocal] = useState("");

  useEffect(() => {
    if (lead) {
      setEditData({ nome: lead.nome, telefone: lead.telefone, email: lead.email, cpf: lead.cpf, endereco: lead.endereco });
      setNotas(lead.notasInternas || "");
      setProvaDataLocal(lead.provaData || "");
      setProvaHoraLocal(lead.provaHora || "");
      if (medidas) {
        setEditMedidas({ busto: medidas.busto, cintura: medidas.cintura, quadril: medidas.quadril, altura: medidas.altura, salto: medidas.salto || "", manequim: medidas.manequim });
      } else {
        setEditMedidas({ busto: "", cintura: "", quadril: "", altura: "", salto: "", manequim: "" });
      }
    }
  }, [lead, medidas]);

  // Hooks antes do "return null": avisa se o telefone/e-mail/CPF editado já
  // pertence a outra cliente (ignorando o próprio cadastro).
  const { existentes, bloqueantes } = useVerificarCliente({
    telefone: editData.telefone, email: editData.email, cpf: editData.cpf, ignorarId: lead?.id ?? null,
  });

  if (!lead) return null;

  const whatsappLink = `https://wa.me/55${lead.telefone.replace(/\D/g, "")}`;

  const handleSaveDados = async () => {
    if (bloqueantes.length > 0) {
      toast.error(`Esse dado já pertence a ${bloqueantes[0].nome}. Se for a mesma pessoa, peça a um admin para mesclar os cadastros (CRM → Duplicados).`);
      return;
    }
    const ok = await onUpdateLead(lead.id, editData);
    if (ok === false) return; // erro já avisado pelo hook
    toast.success("Dados atualizados");
  };

  const handleSaveMedidas = async () => {
    const ok = await onUpdateMedidas(lead.id, editMedidas);
    if (ok === false) return;
    toast.success("Medidas salvas");
  };

  const handleSaveNotas = async () => {
    const ok = await onUpdateLead(lead.id, { notasInternas: notas });
    if (ok === false) return;
    toast.success("Notas salvas");
  };

  const handleSaveProva = async () => {
    if (!provaData) {
      toast.error("Informe a data da prova");
      return;
    }
    const ok = await onUpdateLead(lead.id, {
      provaData,
      provaHora: provaHora || undefined,
      statusFunil: "prova_agendada",
    });
    if (ok === false) return;
    toast.success("Prova agendada");
  };

  const handleRemoverProva = async () => {
    const ok = await onUpdateLead(lead.id, {
      provaData: null as unknown as undefined,
      provaHora: null as unknown as undefined,
    });
    if (ok === false) return; // mantém os campos locais como estavam — nada foi removido de verdade
    setProvaDataLocal("");
    setProvaHoraLocal("");
    toast.success("Prova removida");
  };

  const handleExcluir = async () => {
    if (!onExcluirLead) return;
    if (!confirm(`Excluir o cadastro de ${lead.nome}? Somem junto as medidas, negociações em aberto e contratos não assinados. Os agendamentos ficam na agenda, sem cliente ligada. Não dá para desfazer.`)) return;
    setExcluindo(true);
    const ok = await onExcluirLead(lead.id);
    setExcluindo(false);
    if (ok) onClose();
  };

  const sections = [
    { key: "dados" as const, icon: User, label: "Dados" },
    { key: "medidas" as const, icon: Ruler, label: "Medidas" },
    { key: "notas" as const, icon: FileText, label: "Notas" },
    { key: "historico" as const, icon: History, label: "Histórico" },
  ];

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="font-serif text-xl">{lead.nome}</SheetTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">{lead.tipoEvento}</Badge>
            {lead.enviadoComercial && <Badge className="text-xs bg-primary/20 text-primary">No Comercial</Badge>}
          </div>
        </SheetHeader>

        <div className="flex gap-1 mt-4 mb-4">
          {sections.map((s) => (
            <Button
              key={s.key}
              size="sm"
              variant={activeSection === s.key ? "default" : "ghost"}
              onClick={() => setActiveSection(s.key)}
              className="text-xs gap-1"
            >
              <s.icon className="h-3 w-3" />
              {s.label}
            </Button>
          ))}
        </div>

        <Separator className="mb-4" />

        {activeSection === "dados" && (
          <div className="space-y-3">
            <div>
              <Label className="text-xs">Nome</Label>
              <Input value={editData.nome || ""} onChange={(e) => setEditData({ ...editData, nome: e.target.value })} />
            </div>
            <div>
              <Label className="text-xs">Telefone</Label>
              <div className="flex gap-2">
                <Input value={editData.telefone || ""} onChange={(e) => setEditData({ ...editData, telefone: e.target.value })} className="flex-1" />
                <Button size="icon" variant="outline" asChild>
                  <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-4 w-4 text-green-600" />
                  </a>
                </Button>
                {onConversar && (
                  <Button size="sm" variant="outline" onClick={() => onConversar(lead.id)}>
                    Conversar no CRM
                  </Button>
                )}
              </div>
            </div>
            <div>
              <Label className="text-xs">Email</Label>
              <Input value={editData.email || ""} onChange={(e) => setEditData({ ...editData, email: e.target.value })} />
            </div>
            <div>
              <Label className="text-xs">Endereço</Label>
              <Input value={editData.endereco || ""} onChange={(e) => setEditData({ ...editData, endereco: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">CPF</Label>
                <Input value={editData.cpf || ""} onChange={(e) => setEditData({ ...editData, cpf: e.target.value })} placeholder="000.000.000-00" />
              </div>
              <div>
                <Label className="text-xs">Data do Evento</Label>
                <Input value={lead.dataEvento} disabled className="bg-muted" />
              </div>
            </div>
            <AvisoClienteExistente existentes={existentes} onAbrir={onAbrirLead} />
            <Button onClick={handleSaveDados} className="w-full" disabled={bloqueantes.length > 0}>
              <Save className="h-4 w-4 mr-2" /> Salvar Dados
            </Button>

            <Separator />

            <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" />
                <Label className="text-sm font-medium">Agendamento de Prova</Label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs">Data</Label>
                  <Input type="date" value={provaData} onChange={(e) => setProvaDataLocal(e.target.value)} />
                </div>
                <div>
                  <Label className="text-xs">Horário</Label>
                  <Input type="time" value={provaHora} onChange={(e) => setProvaHoraLocal(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2">
                <Button onClick={handleSaveProva} size="sm" className="flex-1">
                  <Save className="h-4 w-4 mr-2" /> {lead.provaData ? "Remarcar" : "Agendar"} Prova
                </Button>
                {lead.provaData && (
                  <Button onClick={handleRemoverProva} size="sm" variant="outline">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {activeSection === "medidas" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {(["busto", "cintura", "quadril", "altura", "salto", "manequim"] as const).map((field) => (
                <div key={field}>
                  <Label className="text-xs capitalize">{field}</Label>
                  <Input
                    value={(editMedidas as Record<string, string>)[field] || ""}
                    onChange={(e) => setEditMedidas({ ...editMedidas, [field]: e.target.value })}
                    placeholder={field === "altura" ? "ex: 1.65" : field === "salto" ? "ex: 10cm" : "cm"}
                  />
                </div>
              ))}
            </div>
            <Button onClick={handleSaveMedidas} className="w-full">
              <Save className="h-4 w-4 mr-2" /> Salvar Medidas
            </Button>
          </div>
        )}

        {activeSection === "notas" && (
          <div className="space-y-3">
            <Textarea
              rows={10}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              placeholder="Anotações sobre o atendimento..."
              className="resize-none"
            />
            <Button onClick={handleSaveNotas} className="w-full">
              <Save className="h-4 w-4 mr-2" /> Salvar Notas
            </Button>
          </div>
        )}

        {activeSection === "historico" && (
          <div className="space-y-3">
            <div className="relative pl-6 border-l-2 border-muted space-y-4">
              <div className="relative">
                <div className="absolute -left-[25px] top-0.5 w-3 h-3 rounded-full bg-primary" />
                <p className="text-sm font-medium">Lead criado</p>
                <p className="text-xs text-muted-foreground">{lead.criadoEm}</p>
              </div>
              {lead.provaData && (
                <div className="relative">
                  <div className="absolute -left-[25px] top-0.5 w-3 h-3 rounded-full bg-info" />
                  <p className="text-sm font-medium">Prova agendada</p>
                  <p className="text-xs text-muted-foreground">{lead.provaData} às {lead.provaHora || "—"}</p>
                </div>
              )}
              {lead.enviadoComercial && (
                <div className="relative">
                  <div className="absolute -left-[25px] top-0.5 w-3 h-3 rounded-full bg-success" />
                  <p className="text-sm font-medium">Enviado para Comercial</p>
                  <p className="text-xs text-muted-foreground">Cliente em negociação</p>
                </div>
              )}
            </div>
            {!lead.provaData && !lead.enviadoComercial && (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhuma atividade registrada</p>
            )}
          </div>
        )}

        {onExcluirLead && (
          <div className="mt-8 border-t pt-4">
            <Button variant="ghost" className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={handleExcluir} disabled={excluindo}>
              <Trash2 className="mr-2 h-4 w-4" /> {excluindo ? "Excluindo..." : "Excluir cliente"}
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
