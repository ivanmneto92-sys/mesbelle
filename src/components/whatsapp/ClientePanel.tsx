import { useEffect, useState } from "react";
import { addDays, format, setHours, setMinutes, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarPlus, Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NovoAgendamentoDialog } from "@/components/agenda/NovoAgendamentoDialog";
import { NewLeadModal } from "@/components/crm/NewLeadModal";
import { useAcoesDoLead, useCriarLeadDaConversa, useLeadDaConversa, useProximosAgendamentos } from "@/hooks/useWhatsappLead";
import { formatarTelefone } from "@/lib/whatsapp";
import { TIPO_CONFIG, type TipoAgendamento } from "@/types/agenda";
import { CRM_KANBAN_COLUMNS, type CrmFunnelStatus } from "@/types/comercial";
import { FotoContato } from "./FotoContato";

interface Props {
  leadId: string | null;
  /** conversa aberta (para ligar o lead criado a ela) e nome do contato no WhatsApp */
  conversaId: string;
  nomeContato?: string | null;
  telefone: string;
  /** foto de perfil do contato (caminho no bucket) */
  fotoPath?: string | null;
  /** Texto pronto (ex.: confirmação do horário) que vai para o campo de mensagem, para revisar e enviar. */
  onSugerirTexto: (texto: string) => void;
  /** Muda a cada pedido de agendar vindo de fora (etapa "Agendado" escolhida no topo da conversa). */
  pedidoAgendar?: number;
}

const primeiroNome = (n: string) => n.trim().split(/\s+/)[0] ?? "";
const quando = (d: Date) => format(d, "EEEE, dd/MM 'às' HH:mm", { locale: ptBR });

/** Sugestão de horário: amanhã às 10h. */
const horarioSugerido = () => setMinutes(setHours(startOfDay(addDays(new Date(), 1)), 10), 0);

export function ClientePanel({ leadId, conversaId, nomeContato, telefone, fotoPath, onSugerirTexto, pedidoAgendar }: Props) {
  const { data: lead, isLoading } = useLeadDaConversa(leadId);
  const { data: proximos = [] } = useProximosAgendamentos(leadId);
  const acoes = useAcoesDoLead();
  const criarLead = useCriarLeadDaConversa();
  const [criarAberto, setCriarAberto] = useState(false);
  const [agendar, setAgendar] = useState<{ tipo: TipoAgendamento; inicial: Date } | null>(null);
  useEffect(() => {
    if (pedidoAgendar) setAgendar({ tipo: "visita", inicial: horarioSugerido() });
  }, [pedidoAgendar]);

  if (!leadId) {
    // O cadastro abre aqui mesmo, na coluna lateral (sem pop-up), para dar
    // para copiar nome, e-mail e dados do evento da conversa.
    if (criarAberto) {
      return (
        <NewLeadModal
          open
          embutido
          onClose={() => setCriarAberto(false)}
          inicial={{ nome: nomeContato ?? "", telefone: formatarTelefone(telefone) }}
          onSave={async (dados) => {
            await criarLead(conversaId, dados);
            return null;
          }}
        />
      );
    }
    return (
      <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-muted-foreground">
        <FotoContato path={fotoPath} nome={nomeContato || "Contato"} className="h-16 w-16" />
        <p className="font-medium text-foreground">{nomeContato || "Contato sem nome"}</p>
        <p>Esta conversa ainda não é de um cliente do CRM.</p>
        <Button onClick={() => setCriarAberto(true)}>
          <UserPlus className="mr-1.5 h-4 w-4" /> Criar lead
        </Button>
      </div>
    );
  }
  if (isLoading) {
    return <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }
  if (!lead) return <p className="p-6 text-center text-sm text-muted-foreground">Cliente não encontrado ou sem acesso.</p>;

  const mudarEtapa = async (etapa: CrmFunnelStatus) => {
    if (etapa === lead.status_funil) return;
    // "Agendado" precisa de data e hora (igual ao CRM): abre o agendamento em vez de só trocar.
    if (etapa === "agendado") { setAgendar({ tipo: "visita", inicial: horarioSugerido() }); return; }
    if (await acoes.moverEtapa(lead.id, etapa)) {
      toast.success(`${primeiroNome(lead.nome)} movida para ${CRM_KANBAN_COLUMNS.find((c) => c.id === etapa)?.title}`);
    }
  };

  const aoAgendar = async (dataHora: Date, tipo: TipoAgendamento) => {
    // Visita e prova levam o cliente para "Agendado" (com data/hora, como no painel do CRM).
    if (tipo === "visita" || tipo === "prova") await acoes.marcarProvaAgendada(lead.id, dataHora);
    onSugerirTexto(
      `Olá, ${primeiroNome(lead.nome)}! Seu horário está confirmado: ${TIPO_CONFIG[tipo].label.toLowerCase()} em ${quando(dataHora)}. Te esperamos no ateliê Més Belle! 💛`,
    );
    toast.success("Agendado! A mensagem de confirmação está pronta no campo de texto: revise e envie.");
  };

  // O agendamento abre aqui mesmo, na coluna lateral (sem pop-up), para dar
  // para copiar dados da conversa enquanto preenche.
  if (agendar) {
    return (
      <NovoAgendamentoDialog
        aberto
        embutido
        onFechar={() => setAgendar(null)}
        dataHoraInicial={agendar.inicial}
        tipoInicial={agendar.tipo}
        leadInicial={{ id: lead.id, nome: lead.nome, telefone: lead.telefone || telefone, email: lead.email }}
        onSalvo={(d, t) => void aoAgendar(d, t)}
      />
    );
  }

  return (
    <div className="space-y-5 p-4">
      <div className="flex items-center gap-3">
        <FotoContato path={fotoPath} nome={lead.nome} className="h-14 w-14" />
        <div className="min-w-0">
        <p className="font-medium leading-tight">{lead.nome}</p>
        </div>
      </div>
      <div>
        {(lead.tipo_evento || lead.data_evento) && (
          <p className="mt-1 text-xs text-muted-foreground">
            {[lead.tipo_evento, lead.data_evento && format(new Date(`${lead.data_evento}T12:00:00`), "dd/MM/yyyy")].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Etapa do funil</p>
        <Select value={lead.status_funil} onValueChange={(v) => void mudarEtapa(v as CrmFunnelStatus)}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            {CRM_KANBAN_COLUMNS.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Agenda</p>
        {proximos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum horário marcado.</p>
        ) : (
          <ul className="space-y-1.5">
            {proximos.map((a) => (
              <li key={a.id} className="rounded-md border px-2.5 py-1.5 text-sm">
                <span className="font-medium">{TIPO_CONFIG[a.tipo]?.label ?? a.tipo}</span>
                <span className="block text-xs capitalize text-muted-foreground">{quando(new Date(a.data_hora))}</span>
              </li>
            ))}
          </ul>
        )}
        <Button className="w-full" variant="outline" onClick={() => setAgendar({ tipo: "visita", inicial: horarioSugerido() })}>
          <CalendarPlus className="mr-2 h-4 w-4" /> Agendar horário
        </Button>
      </div>

    </div>
  );
}
