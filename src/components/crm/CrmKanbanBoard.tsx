import { DragDropContext, Droppable, Draggable, DropResult } from "@hello-pangea/dnd";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { GripVertical, Phone, Calendar, ArrowRight, Search } from "lucide-react";
import { Lead, CrmFunnelStatus, CRM_KANBAN_COLUMNS } from "@/types/comercial";
import { NovoAgendamentoDialog } from "@/components/agenda/NovoAgendamentoDialog";
import { useMemo, useState } from "react";
import { toast } from "sonner";

interface CrmKanbanBoardProps {
  leads: Lead[];
  onStatusChange: (leadId: string, newStatus: CrmFunnelStatus, extra?: Partial<Lead>) => void;
  onLeadClick: (lead: Lead) => void;
  onEnviarComercial: (leadId: string) => void;
}

/** Próximo horário cheio a partir de agora (sugestão inicial do agendamento). */
const proximaHora = () => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
};

export function CrmKanbanBoard({ leads, onStatusChange, onLeadClick, onEnviarComercial }: CrmKanbanBoardProps) {
  // "Agendado" de verdade é um horário na Agenda: arrastar para lá abre o agendamento
  // e o banco move a cliente quando ele é salvo (trg_agendamento_move_lead).
  const [agendarLead, setAgendarLead] = useState<Lead | null>(null);
  const [busca, setBusca] = useState("");

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return leads;
    const digitos = termo.replace(/\D/g, "");
    return leads.filter((l) =>
      l.nome.toLowerCase().includes(termo) ||
      (digitos.length >= 3 && (l.telefone ?? "").replace(/\D/g, "").includes(digitos)),
    );
  }, [leads, busca]);

  const getLeadsByStatus = (status: CrmFunnelStatus) => visiveis.filter((l) => l.statusFunil === status);

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    const newStatus = result.destination.droppableId as CrmFunnelStatus;
    const leadId = result.draggableId;
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.statusFunil === newStatus) return;

    if (newStatus === "agendado") {
      setAgendarLead(lead);
      return;
    }

    onStatusChange(leadId, newStatus);
  };

  const handleEnviar = (e: React.MouseEvent, lead: Lead) => {
    e.stopPropagation();
    onEnviarComercial(lead.id);
    toast.success(`${lead.nome} enviada para o Comercial!`);
  };

  const getBorderColor = (colorClass: string) => {
    if (colorClass.includes("success")) return "border-l-success";
    if (colorClass.includes("warning")) return "border-l-warning";
    if (colorClass.includes("info")) return "border-l-info";
    if (colorClass.includes("primary")) return "border-l-primary";
    if (colorClass.includes("destructive")) return "border-l-destructive";
    if (colorClass.includes("muted")) return "border-l-border";
    return "border-l-accent-foreground";
  };

  return (
    <>
      <div className="relative mb-3 max-w-xs">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome ou telefone"
          className="pl-8 h-9"
        />
      </div>
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="flex gap-3 overflow-x-auto pb-4 min-h-[60vh]">
          {CRM_KANBAN_COLUMNS.map((col) => {
            const items = getLeadsByStatus(col.id);
            return (
              <div key={col.id} className="min-w-[250px] w-[250px] shrink-0 flex flex-col">
                <div className="flex items-center gap-2 mb-3 px-1">
                  <Badge className={`${col.colorClass} border font-medium text-xs`}>{col.title}</Badge>
                  <span className="text-xs font-medium text-muted-foreground bg-muted rounded-full px-2 py-0.5">
                    {items.length}
                  </span>
                </div>
                <Droppable droppableId={col.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`flex-1 space-y-2 rounded-xl p-2 transition-colors min-h-[100px] ${
                        snapshot.isDraggingOver ? "bg-accent/10 ring-2 ring-accent/30" : "bg-muted/30"
                      }`}
                    >
                      {items.map((item, index) => (
                        <Draggable key={item.id} draggableId={item.id} index={index}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              className={snapshot.isDragging ? "rotate-2 scale-105" : ""}
                            >
                              <Card
                                className={`shadow-sm cursor-pointer hover:shadow-md transition-all border-l-4 ${getBorderColor(col.colorClass)}`}
                                onClick={() => onLeadClick(item)}
                              >
                                <CardContent className="p-3">
                                  <div className="flex items-start gap-2">
                                    <div {...provided.dragHandleProps} className="mt-0.5">
                                      <GripVertical className="h-4 w-4 text-muted-foreground/50" />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-semibold truncate">{item.nome}</p>
                                      <div className="flex items-center gap-1 mt-1 text-muted-foreground">
                                        <Phone className="h-3 w-3" />
                                        <span className="text-xs">{item.telefone}</span>
                                      </div>
                                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                                          {item.tipoEvento}
                                        </Badge>
                                        <span className="flex items-center gap-0.5 text-[10px] text-muted-foreground">
                                          <Calendar className="h-2.5 w-2.5" />
                                          {item.dataEvento ? new Date(item.dataEvento + "T00:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }) : "—"}
                                        </span>
                                      </div>
                                      {item.enviadoComercial ? (
                                        <Badge className="mt-2 text-[10px] bg-primary/15 text-primary border-0">No Comercial</Badge>
                                      ) : (col.id === "em_atendimento" || col.id === "agendado") && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          className="mt-2 w-full text-xs h-7 border-primary/30 text-primary hover:bg-primary hover:text-primary-foreground"
                                          onClick={(e) => handleEnviar(e, item)}
                                        >
                                          <ArrowRight className="h-3 w-3 mr-1" />
                                          Enviar para Comercial
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                </CardContent>
                              </Card>
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                      {items.length === 0 && !snapshot.isDraggingOver && (
                        <p className="text-xs text-muted-foreground/50 text-center py-6">Arraste leads aqui</p>
                      )}
                    </div>
                  )}
                </Droppable>
              </div>
            );
          })}
        </div>
      </DragDropContext>

      {agendarLead && (
        <NovoAgendamentoDialog
          aberto
          onFechar={() => setAgendarLead(null)}
          dataHoraInicial={proximaHora()}
          tipoInicial="visita"
          leadInicial={{ id: agendarLead.id, nome: agendarLead.nome, telefone: agendarLead.telefone, email: agendarLead.email }}
          onSalvo={() => toast.success(`${agendarLead.nome} agendada! O cartão vai para "Agendado".`)}
        />
      )}
    </>
  );
}
