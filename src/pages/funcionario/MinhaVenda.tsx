import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { SEO } from "@/components/SEO";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { format, parseISO, subDays } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAcervo } from "@/hooks/useAcervo";
import { useMeusLeads } from "@/hooks/useMeusLeads";
import { useDisponibilidade } from "@/hooks/useDisponibilidade";
import { useCriarVenda, TipoNegocio, DuplicidadeVendaError } from "@/hooks/useCriarVenda";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTaxasCartao } from "@/hooks/useTaxasCartao";
import { formatBRL, capitalizarPrimeiraLetra } from "@/lib/formatters";
import type { Vestido, CategoriaPeca } from "@/types/acervo";
import { CATEGORIA_LABELS } from "@/types/acervo";
import { ItemCarrinho, DadosPagamento, FormaPagamento, BandeiraCartao, ResumoPedido } from "@/types/venda";
import {
  Search, Plus, Trash2, Tag, CalendarRange, CreditCard,
  CheckCircle, AlertTriangle, Loader2, ShoppingBag, Receipt,
  User, Package, Sparkles, Scissors, Check, ChevronsUpDown, ArrowRight,
} from "lucide-react";

const FORMAS_PAGAMENTO: { value: FormaPagamento; label: string; icon: string }[] = [
  { value: "pix", label: "PIX", icon: "⚡" },
  { value: "dinheiro", label: "Dinheiro", icon: "💵" },
  { value: "credito", label: "Cartão de Crédito", icon: "💳" },
  { value: "debito", label: "Cartão de Débito", icon: "💳" },
  { value: "boleto", label: "Boleto", icon: "📄" },
  { value: "misto", label: "Misto (PIX + Cartão)", icon: "🔀" },
];

const OPCOES_PARCELAS = Array.from({ length: 5 }, (_, i) => i + 1);

const BANDEIRAS: { value: BandeiraCartao; label: string }[] = [
  { value: "visa_master", label: "Visa / Master" },
  { value: "elo", label: "Elo" },
];

const MinhaVenda = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const { vestidos } = useAcervo();
  const { leads } = useMeusLeads();
  const { verificar } = useDisponibilidade();
  const criarVenda = useCriarVenda();
  const { getTaxa } = useTaxasCartao();

  const [tipoNegocio, setTipoNegocio] = useState<TipoNegocio | "">("");
  const [leadId, setLeadId] = useState<string>("");
  const [leadPopoverAberto, setLeadPopoverAberto] = useState(false);
  const [locataria, setLocataria] = useState({ nome: "", cpf: "", telefone: "", email: "" });
  const [buscaPeca, setBuscaPeca] = useState("");
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([]);
  const [pagamento, setPagamento] = useState<DadosPagamento>({
    forma: "pix", parcelas: 1, bandeira: null, descontoGeral: 0, observacoes: "",
  });
  // Primeiro Aluguel: só mostra a seção de Pagamento depois que a vendedora
  // clica em "Ir para pagamento" — antes disso, o carrinho pode receber
  // quantas peças sob medida forem necessárias.
  const [avancarPagamentoPrimeiroAluguel, setAvancarPagamentoPrimeiroAluguel] = useState(false);

  // Formulário da peça nova (Primeiro Aluguel) — vestido que ainda não
  // existe no Acervo, feito sob medida pra essa cliente.
  const [novaPeca, setNovaPeca] = useState({
    categoria: "vestido" as CategoriaPeca, cor: "", tamanho: "", comprimento: "",
    valor: 0, descricao: "", dataRetirada: "", dataDevolucao: "",
  });
  const [criandoPeca, setCriandoPeca] = useState(false);

  const handleSelecionarTipo = (tipo: TipoNegocio) => {
    setTipoNegocio(tipo);
    setCarrinho([]);
    setAvancarPagamentoPrimeiroAluguel(false);
  };

  const adicionarPecaNova = async () => {
    const valor = novaPeca.valor;
    if (!valor || valor <= 0 || !novaPeca.dataRetirada || !novaPeca.dataDevolucao) {
      toast.error("Preencha o valor e as datas da peça.");
      return;
    }
    if (novaPeca.dataRetirada >= novaPeca.dataDevolucao) {
      toast.error("A data de devolução precisa ser depois da retirada.");
      return;
    }
    setCriandoPeca(true);
    try {
      // Nome gerado a partir da categoria + cor (ex: "Vestido Azul") — a
      // vendedora não precisa mais digitar uma descrição curta à parte,
      // já tem categoria e cor no formulário.
      const nomeGerado = [CATEGORIA_LABELS[novaPeca.categoria], novaPeca.cor.trim()].filter(Boolean).join(" ");
      const { data: vestidoId, error } = await supabase.rpc("fn_criar_vestido_primeiro_aluguel", {
        p_nome: nomeGerado,
        p_categoria: novaPeca.categoria,
        p_cor: novaPeca.cor,
        p_tamanho: novaPeca.tamanho,
        p_comprimento: novaPeca.comprimento,
        p_preco_aluguel: valor,
        p_descricao: novaPeca.descricao,
      });
      if (error || !vestidoId) throw new Error(error?.message || "Erro ao criar a peça");

      const item: ItemCarrinho = {
        id: crypto.randomUUID(),
        vestidoId: vestidoId as string,
        nome: nomeGerado,
        sku: "",
        fotoUrl: null,
        categoria: novaPeca.categoria,
        valorOriginal: valor,
        desconto: 0,
        valorFinal: valor,
        dataRetirada: novaPeca.dataRetirada,
        dataDevolucao: novaPeca.dataDevolucao,
        disponivel: true,
        verificando: false,
      };
      setCarrinho((prev) => [...prev, item]);
      toast.success("Peça adicionada — ela vai entrar em Produção ao confirmar o aluguel.");
      // Limpa o formulário pra próxima peça (mantém só a categoria fixa em
      // "vestido") — sem isso os campos ficariam com os dados da peça
      // anterior, fácil de confundir ou reenviar sem querer.
      setNovaPeca({ categoria: "vestido" as CategoriaPeca, cor: "", tamanho: "", comprimento: "", valor: 0, descricao: "", dataRetirada: "", dataDevolucao: "" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar a peça");
    } finally {
      setCriandoPeca(false);
    }
  };

  const pecasFiltradas = vestidos.filter((v) => {
    if (!buscaPeca.trim()) return false;
    const termo = buscaPeca.toLowerCase();
    return v.nome?.toLowerCase().includes(termo) || v.sku?.toLowerCase().includes(termo);
  });

  const adicionarPeca = (peca: Vestido) => {
    if (carrinho.some((i) => i.vestidoId === peca.id)) {
      toast.info("Esta peça já foi adicionada ao carrinho.");
      return;
    }
    const novo: ItemCarrinho = {
      id: crypto.randomUUID(),
      vestidoId: peca.id,
      nome: peca.nome ?? "",
      sku: peca.sku ?? "",
      fotoUrl: peca.imagemUrl || null,
      categoria: peca.categoriaPeca ?? "vestido",
      valorOriginal: Number(peca.precoAluguel ?? 0),
      desconto: 0,
      valorFinal: Number(peca.precoAluguel ?? 0),
      dataRetirada: null,
      dataDevolucao: null,
      disponivel: null,
      verificando: false,
    };
    setCarrinho((prev) => [...prev, novo]);
    setBuscaPeca("");
  };

  const removerItem = (id: string) => {
    setCarrinho((prev) => prev.filter((i) => i.id !== id));
  };

  const atualizarItem = (id: string, campo: Partial<ItemCarrinho>) => {
    setCarrinho((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i;
        const atualizado = { ...i, ...campo };
        atualizado.valorFinal = Math.max(0, atualizado.valorOriginal - atualizado.desconto);
        return atualizado;
      }),
    );
  };

  const verificarDisponibilidade = useCallback(
    async (id: string, vestidoId: string, retirada: string, devolucao: string) => {
      if (!retirada || !devolucao || retirada >= devolucao) return;
      atualizarItem(id, { verificando: true, disponivel: null });
      try {
        const ok = await verificar(vestidoId, retirada, devolucao);
        atualizarItem(id, { verificando: false, disponivel: ok });
      } catch {
        atualizarItem(id, { verificando: false, disponivel: null });
      }
    },
    [verificar],
  );

  const resumo: ResumoPedido = (() => {
    const subtotal = carrinho.reduce((s, i) => s + i.valorOriginal, 0);
    const descontoItens = carrinho.reduce((s, i) => s + i.desconto, 0);
    const descontoGeral = pagamento.descontoGeral;
    const total = Math.max(0, subtotal - descontoItens - descontoGeral);
    return { subtotal, descontoItens, descontoGeral, total };
  })();

  const handleSelecionarLead = (id: string) => {
    setLeadId(id);
    const lead = leads.find((l) => l.id === id);
    if (lead) {
      setLocataria({
        nome: lead.nome ?? "",
        cpf: lead.cpf ?? "",
        telefone: lead.telefone ?? "",
        email: lead.email ?? "",
      });
    }
  };

  const podeConcluir =
    !!tipoNegocio &&
    !!leadId &&
    !!locataria.nome.trim() &&
    !!locataria.cpf.trim() &&
    carrinho.length > 0 &&
    carrinho.every((i) => i.dataRetirada && i.dataDevolucao && i.disponivel !== false) &&
    !!pagamento.forma &&
    ((pagamento.forma !== "credito" && pagamento.forma !== "debito") || !!pagamento.bandeira);

  // Com várias peças sob medida na mesma venda, cada uma tem seu próprio
  // prazo de produção — mostra o mais próximo (o primeiro que a vendedora
  // precisa acompanhar).
  const prazosProducao = carrinho
    .map((i) => i.dataRetirada)
    .filter((d): d is string => !!d)
    .map((d) => subDays(parseISO(d), 3));
  const prazoProducaoEstimado = prazosProducao.length > 0
    ? format(prazosProducao.reduce((min, d) => (d < min ? d : min)), "dd/MM/yyyy")
    : null;

  // Confirmar o aluguel cria a pré-venda (peça reservada por 48h + contrato
  // com link) e leva direto para a assinatura. A venda só fecha — e só aí
  // entra no financeiro, na comissão e na Produção — quando a cliente assina.
  const [duplicidadeAviso, setDuplicidadeAviso] = useState<string | null>(null);

  const handleConfirmar = async (confirmarDuplicidade = false) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!podeConcluir || !lead || !tipoNegocio) return;
    let result;
    try {
      result = await criarVenda.mutateAsync({
        lead, locataria, itens: carrinho, pagamento, resumo, tipoNegocio, confirmarDuplicidade,
      });
    } catch (e) {
      if (e instanceof DuplicidadeVendaError) setDuplicidadeAviso(e.message);
      return;
    }
    if (!result?.contratoIds?.length) return;
    if (tipoNegocio === "primeiro_aluguel" && prazoProducaoEstimado) {
      toast.info(`A Produção começa assim que o contrato for assinado — prazo estimado até ${prazoProducaoEstimado}.`);
    }
    const contratoId = result.contratoIds[0];
    navigate(
      isAdmin ? "/comercial/contratos" : `/meu-contrato?leadId=${leadId}&contratoId=${contratoId}`,
      { state: { autoOpenContratoId: contratoId } },
    );
  };

  return (
    <>
      <SEO title="Novo Aluguel — Més Belle" description="Registre o aluguel de peças e o pagamento da cliente." path="/minha-venda" />
      <div className="space-y-6 max-w-4xl mx-auto">

        <PageHeader
          icon={ShoppingBag}
          title="Novo Aluguel"
          description="Registre o aluguel de peças e o pagamento da cliente"
        />

        {/* SEÇÃO 0: Tipo de Locação */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-base flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" /> Tipo de Locação
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleSelecionarTipo("aluguel")}
                className={`text-left p-4 rounded-lg border-2 transition-colors ${
                  tipoNegocio === "aluguel" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                }`}
              >
                <p className="font-medium flex items-center gap-2"><Package className="h-4 w-4 text-primary" /> Aluguel</p>
                <p className="text-xs text-muted-foreground mt-1">Peça já existe no Acervo, pronta para alugar.</p>
              </button>
              <button
                type="button"
                onClick={() => handleSelecionarTipo("primeiro_aluguel")}
                className={`text-left p-4 rounded-lg border-2 transition-colors ${
                  tipoNegocio === "primeiro_aluguel" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
                }`}
              >
                <p className="font-medium flex items-center gap-2"><Scissors className="h-4 w-4 text-primary" /> Primeiro Aluguel</p>
                <p className="text-xs text-muted-foreground mt-1">Vestido feito do zero — ainda não existe no estoque.</p>
              </button>
            </div>
          </CardContent>
        </Card>

        {tipoNegocio && (
        <>

        {/* SEÇÃO 1: Cliente */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-base flex items-center gap-2">
              <User className="h-4 w-4 text-primary" /> 1. Cliente
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Popover open={leadPopoverAberto} onOpenChange={setLeadPopoverAberto}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  role="combobox"
                  aria-expanded={leadPopoverAberto}
                  className="w-full justify-between font-normal"
                >
                  {leadId ? leads.find((l) => l.id === leadId)?.nome ?? "Cliente selecionado" : "Buscar cliente pelo nome..."}
                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                <Command>
                  <CommandInput placeholder="Buscar por nome..." />
                  <CommandList>
                    <CommandEmpty>Nenhum lead encontrado.</CommandEmpty>
                    <CommandGroup>
                      {leads.map((l) => (
                        <CommandItem
                          key={l.id}
                          value={l.nome}
                          onSelect={() => { handleSelecionarLead(l.id); setLeadPopoverAberto(false); }}
                        >
                          <Check className={cn("mr-2 h-4 w-4", leadId === l.id ? "opacity-100" : "opacity-0")} />
                          <span className="font-medium">{l.nome}</span>
                          {l.telefone && (
                            <span className="text-muted-foreground text-xs ml-2">{l.telefone}</span>
                          )}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {leads.length === 0 && (
              <p className="text-xs text-muted-foreground mt-2">
                Nenhum lead cadastrado.{" "}
                <button className="underline" onClick={() => navigate(isAdmin ? "/crm" : "/meus-leads")}>
                  Cadastrar cliente →
                </button>
              </p>
            )}

            {leadId && (
              <div className="space-y-3 pt-2 border-t">
                <p className="text-xs text-muted-foreground">
                  Dados da locatária no contrato — edite se o contrato for em nome de outra pessoa.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Nome da locatária *</Label>
                    <Input
                      value={locataria.nome}
                      onChange={(e) => setLocataria((p) => ({ ...p, nome: capitalizarPrimeiraLetra(e.target.value) }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">CPF *</Label>
                    <Input
                      value={locataria.cpf}
                      onChange={(e) => setLocataria((p) => ({ ...p, cpf: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Celular</Label>
                    <Input
                      value={locataria.telefone}
                      onChange={(e) => setLocataria((p) => ({ ...p, telefone: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">E-mail</Label>
                    <Input
                      type="email"
                      value={locataria.email}
                      onChange={(e) => setLocataria((p) => ({ ...p, email: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* SEÇÃO 2: Peças */}
        <Card className="shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="font-serif text-base flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" /> 2. Peças
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">

            {tipoNegocio === "aluguel" && (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Buscar peça por nome ou SKU..."
                    value={buscaPeca}
                    onChange={(e) => setBuscaPeca(e.target.value)}
                  />
                  {buscaPeca.trim() && (
                    <div className="absolute z-10 mt-1 w-full bg-background border rounded-lg shadow-lg max-h-64 overflow-y-auto">
                      {pecasFiltradas.length === 0 && (
                        <div className="p-3 text-sm text-muted-foreground">
                          Nenhuma peça encontrada para "{buscaPeca}"
                        </div>
                      )}
                      {pecasFiltradas.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => adicionarPeca(p)}
                          className="w-full flex items-center gap-3 p-3 hover:bg-muted/50 text-left transition-colors"
                        >
                          {p.imagemUrl ? (
                            <img src={p.imagemUrl} alt={p.nome} className="h-10 w-8 object-cover rounded" />
                          ) : (
                            <div className="h-10 w-8 bg-muted rounded flex items-center justify-center">
                              <Package className="h-4 w-4 text-muted-foreground" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{p.nome}</p>
                            <p className="text-xs text-muted-foreground">
                              {p.sku} · {formatBRL(Number(p.precoAluguel ?? 0))}
                            </p>
                          </div>
                          {p.status !== "disponivel" && (
                            <Badge variant="outline" className="text-xs text-yellow-600 border-yellow-300 shrink-0">
                              {p.status}
                            </Badge>
                          )}
                          <Plus className="h-4 w-4 text-primary shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {carrinho.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground border-2 border-dashed rounded-lg">
                    <Package className="h-8 w-8 mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Nenhuma peça adicionada ainda</p>
                    <p className="text-xs">Use a busca acima para adicionar vestidos ou acessórios</p>
                  </div>
                )}
              </>
            )}

            {tipoNegocio === "primeiro_aluguel" && !avancarPagamentoPrimeiroAluguel && (
              <div className="space-y-4">
                <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <Scissors className="h-3.5 w-3.5 shrink-0" />
                  Vestido feito sob medida — essas informações vão para o contrato e para a Produção.
                  {carrinho.length > 0 && " Dá pra adicionar mais de uma peça antes de ir pro pagamento."}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Valor do aluguel *</Label>
                    <CurrencyInput
                      value={novaPeca.valor}
                      onChange={(v) => setNovaPeca((p) => ({ ...p, valor: v }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Cor</Label>
                    <Input
                      value={novaPeca.cor}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, cor: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Tamanho</Label>
                    <Input
                      value={novaPeca.tamanho}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, tamanho: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Comprimento</Label>
                    <Input
                      value={novaPeca.comprimento}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, comprimento: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-2">
                    <Label className="text-xs text-muted-foreground">Detalhes para a Produção (opcional)</Label>
                    <Textarea
                      value={novaPeca.descricao}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, descricao: e.target.value }))}
                      placeholder="Ex: tecido, bordado, referências combinadas com a cliente..."
                      rows={2}
                      className="resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground flex items-center gap-1">
                      <CalendarRange className="h-3 w-3" /> Retirada (entrega prevista) *
                    </Label>
                    <Input
                      type="date"
                      value={novaPeca.dataRetirada}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, dataRetirada: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground flex items-center gap-1">
                      <CalendarRange className="h-3 w-3" /> Devolução *
                    </Label>
                    <Input
                      type="date"
                      min={novaPeca.dataRetirada}
                      value={novaPeca.dataDevolucao}
                      onChange={(e) => setNovaPeca((p) => ({ ...p, dataDevolucao: e.target.value }))}
                      className="h-9 text-sm"
                    />
                  </div>
                </div>
                {novaPeca.dataRetirada && (
                  <p className="text-xs text-muted-foreground">
                    Prazo estimado para a Produção terminar: até{" "}
                    <span className="font-medium text-foreground">
                      {format(subDays(parseISO(novaPeca.dataRetirada), 3), "dd/MM/yyyy")}
                    </span>{" "}
                    (72h antes da retirada).
                  </p>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={criandoPeca}
                  onClick={adicionarPecaNova}
                >
                  {criandoPeca ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Criando peça...</>
                  ) : (
                    <><Plus className="h-4 w-4 mr-2" /> Adicionar peça</>
                  )}
                </Button>
              </div>
            )}

            {carrinho.map((item) => (
              <ItemCarrinhoCard
                key={item.id}
                item={item}
                onRemover={() => removerItem(item.id)}
                onAtualizar={(campo) => atualizarItem(item.id, campo)}
                onVerificarDisponibilidade={(retirada, devolucao) =>
                  verificarDisponibilidade(item.id, item.vestidoId, retirada, devolucao)
                }
              />
            ))}

            {tipoNegocio === "primeiro_aluguel" && carrinho.length > 0 && !avancarPagamentoPrimeiroAluguel && (
              <Button className="w-full" onClick={() => setAvancarPagamentoPrimeiroAluguel(true)}>
                Ir para pagamento <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            )}
          </CardContent>
        </Card>

        {/* SEÇÃO 3: Pagamento */}
        {(tipoNegocio === "primeiro_aluguel" ? avancarPagamentoPrimeiroAluguel : carrinho.length > 0) && (
          <Card className="shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="font-serif text-base flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" /> 3. Pagamento
                </CardTitle>
                {tipoNegocio === "primeiro_aluguel" && (
                  <Button variant="ghost" size="sm" onClick={() => setAvancarPagamentoPrimeiroAluguel(false)}>
                    ← Voltar pras peças
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">

              <div className="space-y-2">
                <Label className="text-sm font-medium">Forma de pagamento *</Label>
                <div className="grid grid-cols-3 gap-2">
                  {FORMAS_PAGAMENTO.map((f) => (
                    <button
                      key={f.value}
                      type="button"
                      onClick={() => setPagamento((p) => ({ ...p, forma: f.value, parcelas: 1, bandeira: null }))}
                      className={`flex items-center gap-2 p-3 rounded-lg border text-sm transition-colors ${
                        pagamento.forma === f.value
                          ? "border-primary bg-primary/5 text-primary font-medium"
                          : "border-border hover:bg-muted/50"
                      }`}
                    >
                      <span>{f.icon}</span> {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {(pagamento.forma === "credito" || pagamento.forma === "debito") && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Bandeira do cartão *</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {BANDEIRAS.map((b) => (
                      <button
                        key={b.value}
                        type="button"
                        onClick={() => setPagamento((p) => ({ ...p, bandeira: b.value }))}
                        className={`p-3 rounded-lg border text-sm transition-colors ${
                          pagamento.bandeira === b.value
                            ? "border-primary bg-primary/5 text-primary font-medium"
                            : "border-border hover:bg-muted/50"
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {pagamento.forma === "credito" && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Número de parcelas</Label>
                  <div className="flex flex-wrap gap-2">
                    {OPCOES_PARCELAS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setPagamento((p) => ({ ...p, parcelas: n }))}
                        className={`px-3 py-1.5 rounded-md border text-sm transition-colors ${
                          pagamento.parcelas === n
                            ? "border-primary bg-primary/5 text-primary font-medium"
                            : "border-border hover:bg-muted/50"
                        }`}
                      >
                        {n === 1 ? "À vista" : `${n}x`}
                        {n > 1 && (
                          <span className="text-xs text-muted-foreground ml-1">
                            {formatBRL(resumo.total / n)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(pagamento.forma === "credito" || pagamento.forma === "debito") && pagamento.bandeira && (() => {
                const parcelasLookup = pagamento.forma === "debito" ? 0 : pagamento.parcelas;
                const taxaPct = getTaxa(pagamento.bandeira, parcelasLookup);
                if (taxaPct === null) return null;
                const recebe = resumo.total * (1 - taxaPct / 100);
                return (
                  <div className="flex items-center justify-between text-xs bg-muted/50 rounded-lg px-3 py-2">
                    <span className="text-muted-foreground">
                      Taxa da operadora: <span className="font-medium text-foreground">{taxaPct.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</span>
                    </span>
                    <span>A loja recebe <span className="font-medium text-foreground">{formatBRL(recebe)}</span></span>
                  </div>
                );
              })()}

              <div className="space-y-2">
                <Label className="text-sm font-medium">Observações (opcional)</Label>
                <Textarea
                  placeholder="Ex: pagamento em duas vezes, sinal pago..."
                  value={pagamento.observacoes}
                  onChange={(e) => setPagamento((p) => ({ ...p, observacoes: capitalizarPrimeiraLetra(e.target.value) }))}
                  rows={2}
                  className="resize-none"
                />
              </div>
            </CardContent>
          </Card>
        )}

        {/* RESUMO E CONFIRMAÇÃO */}
        {carrinho.length > 0 && (
          <Card className="shadow-sm border-primary/20 bg-primary/5">
            <CardContent className="p-5 space-y-3">
              <h3 className="font-serif font-semibold text-base flex items-center gap-2">
                <Receipt className="h-4 w-4 text-primary" /> Resumo da venda
              </h3>

              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal ({carrinho.length} peça{carrinho.length > 1 ? "s" : ""})</span>
                  <span>{formatBRL(resumo.subtotal)}</span>
                </div>
                {resumo.descontoItens > 0 && (
                  <div className="flex justify-between text-green-600">
                    <span>Descontos por peça</span>
                    <span>− {formatBRL(resumo.descontoItens)}</span>
                  </div>
                )}
                <Separator />
                <div className="flex justify-between font-bold text-lg">
                  <span>Total</span>
                  <span className="text-primary">{formatBRL(resumo.total)}</span>
                </div>
                {pagamento.forma === "credito" && pagamento.parcelas > 1 && (
                  <p className="text-xs text-muted-foreground text-right">
                    {pagamento.parcelas}× de {formatBRL(resumo.total / pagamento.parcelas)}
                  </p>
                )}
              </div>

              {!leadId && (
                <p className="text-xs text-yellow-600 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" /> Selecione a cliente
                </p>
              )}
              {carrinho.some((i) => !i.dataRetirada || !i.dataDevolucao) && (
                <p className="text-xs text-yellow-600 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" /> Informe as datas de retirada e devolução em todas as peças
                </p>
              )}
              {carrinho.some((i) => i.disponivel === false) && (
                <p className="text-xs text-red-600 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" /> Uma ou mais peças não estão disponíveis nas datas escolhidas
                </p>
              )}

              <p className="text-xs text-muted-foreground rounded-md bg-muted/50 p-2">
                A venda só é fechada com o <strong>contrato assinado</strong> pela cliente. Ao confirmar, a peça fica
                reservada por 48h e você segue para a assinatura (no iPad ou por link). Receba o pagamento depois da assinatura.
              </p>
              <Button
                className="w-full"
                size="lg"
                disabled={!podeConcluir || criarVenda.isPending}
                onClick={() => handleConfirmar()}
              >
                {criarVenda.isPending ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Registrando...</>
                ) : (
                  <><CheckCircle className="h-4 w-4 mr-2" /> Confirmar e seguir para assinatura</>
                )}
              </Button>
            </CardContent>
          </Card>
        )}

        </>
        )}

      </div>

      <AlertDialog open={!!duplicidadeAviso} onOpenChange={(o) => !o && setDuplicidadeAviso(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Essa cliente já tem uma venda recente</AlertDialogTitle>
            <AlertDialogDescription>
              {duplicidadeAviso} Confira em Contratos antes de continuar — registrar a mesma venda duas vezes duplica
              o financeiro e a comissão. Se for mesmo uma venda nova, pode seguir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar e conferir</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setDuplicidadeAviso(null); void handleConfirmar(true); }}>
              É uma venda nova, continuar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

const ItemCarrinhoCard = ({
  item,
  onRemover,
  onAtualizar,
  onVerificarDisponibilidade,
}: {
  item: ItemCarrinho;
  onRemover: () => void;
  onAtualizar: (campo: Partial<ItemCarrinho>) => void;
  onVerificarDisponibilidade: (retirada: string, devolucao: string) => void;
}) => {
  // % digitado fica em texto local pra permitir "12," / "12.5" no meio da
  // digitação; ressincroniza quando o desconto muda pelo campo em R$.
  const pctDoDesconto = (desconto: number) =>
    item.valorOriginal > 0 ? Math.round((desconto / item.valorOriginal) * 10000) / 100 : 0;
  const [pctTexto, setPctTexto] = useState(() => String(pctDoDesconto(item.desconto)));
  useEffect(() => {
    if (Math.abs(Number(pctTexto.replace(",", ".")) - pctDoDesconto(item.desconto)) > 0.01) {
      setPctTexto(String(pctDoDesconto(item.desconto)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.desconto, item.valorOriginal]);

  const handlePctChange = (texto: string) => {
    setPctTexto(texto);
    const pct = Math.max(0, Math.min(100, Number(texto.replace(",", ".")) || 0));
    onAtualizar({ desconto: Math.round(item.valorOriginal * pct) / 100 });
  };

  const handleValorDescontoChange = (valor: number) => {
    const desconto = Math.max(0, Math.min(item.valorOriginal, valor));
    onAtualizar({ desconto });
  };

  const handleDataChange = (campo: "dataRetirada" | "dataDevolucao", valor: string) => {
    onAtualizar({ [campo]: valor, disponivel: null });
    const nova = { ...item, [campo]: valor };
    if (nova.dataRetirada && nova.dataDevolucao && nova.dataRetirada < nova.dataDevolucao) {
      onVerificarDisponibilidade(nova.dataRetirada, nova.dataDevolucao);
    }
  };

  return (
    <div className="border rounded-lg p-4 space-y-3">
      <div className="flex items-start gap-3">
        {item.fotoUrl ? (
          <img src={item.fotoUrl} alt={item.nome} className="h-16 w-12 object-cover rounded" />
        ) : (
          <div className="h-16 w-12 bg-muted rounded flex items-center justify-center shrink-0">
            <Package className="h-5 w-5 text-muted-foreground" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm leading-tight">{item.nome}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{item.sku}</p>
          <p className="text-sm font-semibold text-primary mt-1">{formatBRL(item.valorOriginal)}</p>
        </div>
        <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={onRemover}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground flex items-center gap-1">
            <CalendarRange className="h-3 w-3" /> Retirada *
          </Label>
          <Input
            type="date"
            value={item.dataRetirada ?? ""}
            onChange={(e) => handleDataChange("dataRetirada", e.target.value)}
            className="h-8 text-sm"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground flex items-center gap-1">
            <CalendarRange className="h-3 w-3" /> Devolução *
          </Label>
          <Input
            type="date"
            value={item.dataDevolucao ?? ""}
            min={item.dataRetirada ?? ""}
            onChange={(e) => handleDataChange("dataDevolucao", e.target.value)}
            className="h-8 text-sm"
          />
        </div>
      </div>

      {item.verificando && (
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <Loader2 className="h-3 w-3 animate-spin" /> Verificando disponibilidade...
        </p>
      )}
      {!item.verificando && item.disponivel === true && (
        <p className="text-xs text-green-600 flex items-center gap-1">
          <CheckCircle className="h-3 w-3" /> Disponível para as datas selecionadas
        </p>
      )}
      {!item.verificando && item.disponivel === false && (
        <p className="text-xs text-red-600 flex items-center gap-1">
          <AlertTriangle className="h-3 w-3" /> Peça indisponível neste período — escolha outras datas
        </p>
      )}

      <div className="flex items-center gap-3">
        <Label className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
          <Tag className="h-3 w-3" /> Desconto
        </Label>
        <div className="relative w-20">
          <Input
            type="text"
            inputMode="decimal"
            className="h-8 text-sm pr-7"
            value={pctTexto}
            onChange={(e) => handlePctChange(e.target.value.replace(/[^\d.,]/g, ""))}
          />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
        </div>
        <span className="text-xs text-muted-foreground">ou</span>
        <div className="w-32">
          <CurrencyInput
            className="h-8 text-sm"
            value={item.desconto}
            onChange={handleValorDescontoChange}
          />
        </div>
        {item.desconto > 0 && (
          <span className="text-sm font-semibold text-primary">
            = {formatBRL(item.valorFinal)}
          </span>
        )}
      </div>
    </div>
  );
};

export default MinhaVenda;
