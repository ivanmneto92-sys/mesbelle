import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Plus, Users, FileSignature, Pencil, Search, X } from "lucide-react";
import { useMeusLeads } from "@/hooks/useMeusLeads";
import { NewLeadModal } from "@/components/crm/NewLeadModal";
import { ClienteDetailPanel } from "@/components/crm/ClienteDetailPanel";

const STATUS_LABELS: Record<string, string> = {
  novo_lead: "Novo Lead",
  em_atendimento: "Em Atendimento",
  prova_agendada: "Prova Agendada",
  agendado: "Agendado",
  compareceu_alugou: "Compareceu e Alugou",
  compareceu_nao_alugou: "Compareceu e Não Alugou",
  reagendada: "Reagendada",
  cancelada: "Cancelada",
  no_show: "No-Show",
};

const StatusFunilBadge = ({ status }: { status?: string | null }) => (
  <Badge variant="outline" className="text-[10px]">
    {STATUS_LABELS[status ?? ""] ?? status ?? "—"}
  </Badge>
);

const normalizar = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const MeusLeads = () => {
  const { leads, addLead, updateLead, updateMedidas, getMedidas } = useMeusLeads();
  const [formOpen, setFormOpen] = useState(false);
  const [leadEditarId, setLeadEditarId] = useState<string | null>(null);
  const navigate = useNavigate();

  const leadEditar = useMemo(
    () => leads.find((l) => l.id === leadEditarId) ?? null,
    [leads, leadEditarId],
  );

  const [busca, setBusca] = useState("");

  // Busca por nome (sem acento/maiúsculas) ou telefone (só dígitos).
  const leadsFiltrados = useMemo(() => {
    const termo = normalizar(busca);
    if (!termo) return leads;
    const digitos = termo.replace(/\D/g, "");
    return leads.filter(
      (l) =>
        normalizar(l.nome ?? "").includes(termo) ||
        (digitos.length > 0 && (l.telefone ?? "").replace(/\D/g, "").includes(digitos)),
    );
  }, [leads, busca]);

  const novos = leads.filter((l) => l.statusFunil === "novo_lead").length;
  const fechados = leads.filter((l) => l.enviadoComercial).length;

  return (
    <>
      <SEO title="Meus Leads — Més Belle" description="Clientes que você cadastrou e está atendendo." path="/meus-leads" />
      <div className="space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <PageHeader icon={Users} title="Meus Leads" description="Clientes que você cadastrou e está atendendo" />
          <Button onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4 mr-2" /> Cadastrar Lead
          </Button>
        </div>

        <div className="flex gap-3 flex-wrap">
          <Badge variant="outline">{leads.length} leads total</Badge>
          <Badge variant="secondary">{novos} novos</Badge>
          <Badge>{fechados} fechados</Badge>
        </div>

        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por nome ou telefone"
            className="pl-9 pr-9"
          />
          {busca && (
            <button
              type="button"
              onClick={() => setBusca("")}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <Card className="shadow-sm">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Tipo Evento</TableHead>
                  <TableHead>Data Evento</TableHead>
                  <TableHead>Status Funil</TableHead>
                  <TableHead>Comprou?</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leadsFiltrados.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-medium text-sm">{l.nome}</TableCell>
                    <TableCell className="text-sm">{l.telefone}</TableCell>
                    <TableCell className="text-xs">{l.tipoEvento || "—"}</TableCell>
                    <TableCell className="text-xs">
                      {l.dataEvento ? new Date(l.dataEvento + "T00:00:00").toLocaleDateString("pt-BR") : "—"}
                    </TableCell>
                    <TableCell><StatusFunilBadge status={l.statusFunil} /></TableCell>
                    <TableCell>
                      {l.enviadoComercial
                        ? <Badge className="text-xs">Comprou</Badge>
                        : <Badge variant="outline" className="text-xs">Não ainda</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex gap-1 justify-end">
                        <Button size="sm" variant="outline" className="text-xs h-7" onClick={() => setLeadEditarId(l.id)}>
                          <Pencil className="h-3 w-3 mr-1" /> Editar
                        </Button>
                        {!l.enviadoComercial && (
                          <Button size="sm" variant="outline" className="text-xs h-7" onClick={() => navigate(`/meu-contrato?leadId=${l.id}`)}>
                            <FileSignature className="h-3 w-3 mr-1" /> Gerar Contrato
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {leadsFiltrados.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                      {leads.length === 0 ? (
                        <>
                          Nenhum lead cadastrado ainda.{" "}
                          <button className="underline" onClick={() => setFormOpen(true)}>Cadastrar agora</button>
                        </>
                      ) : (
                        "Nenhum lead encontrado para essa busca."
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <NewLeadModal open={formOpen} onClose={() => setFormOpen(false)} onSave={addLead} />

      <ClienteDetailPanel
        lead={leadEditar}
        medidas={leadEditar ? getMedidas(leadEditar.id) : undefined}
        open={!!leadEditarId}
        onClose={() => setLeadEditarId(null)}
        onUpdateLead={updateLead}
        onUpdateMedidas={updateMedidas}
      />
    </>
  );
};

export default MeusLeads;
