import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Bot, Loader2, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { SEO } from "@/components/SEO";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FluxoEditor } from "@/components/robo/FluxoEditor";
import { fluxoDoMenu, type Fluxo } from "@/lib/roboFluxo";
import {
  listaDeOpcoes, useRoboAcoes, useRoboAtividade, useRoboConfig, type ConfigRobo, type OpcaoRobo,
} from "@/hooks/useWhatsappRobo";

const DIAS = [
  { n: 1, rotulo: "Seg" }, { n: 2, rotulo: "Ter" }, { n: 3, rotulo: "Qua" }, { n: 4, rotulo: "Qui" },
  { n: 5, rotulo: "Sex" }, { n: 6, rotulo: "Sáb" }, { n: 7, rotulo: "Dom" },
];
const MAX_MSG = 1000;

/** Mesma regra do banco (whatsapp_robo_no_expediente), no fuso de São Paulo. */
function noExpediente(cfg: Pick<ConfigRobo, "expediente_dias" | "expediente_inicio" | "expediente_fim">): boolean {
  const partes = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(new Date());
  const dia = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(partes.find((p) => p.type === "weekday")?.value ?? "") + 1;
  const hora = `${partes.find((p) => p.type === "hour")?.value}:${partes.find((p) => p.type === "minute")?.value}`;
  return cfg.expediente_dias.includes(dia) && hora >= cfg.expediente_inicio.slice(0, 5) && hora < cfg.expediente_fim.slice(0, 5);
}
const hhmm = (t: string) => t.slice(0, 5);

function Contador({ n, max }: { n: number; max: number }) {
  return <span className={`text-[11px] ${n > max ? "text-destructive" : "text-muted-foreground"}`}>{n}/{max}</span>;
}

function Balao({ texto }: { texto: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[90%] rounded-lg bg-[#D9FDD3] px-3 py-1.5 text-sm text-[#111B21] whitespace-pre-wrap break-words shadow-sm">
        <span className="mb-0.5 flex items-center gap-1 text-[11px] font-medium text-[#008069]"><Bot className="h-3 w-3" /> Robô</span>
        {texto}
      </div>
    </div>
  );
}

const RoboAtendimento = () => {
  const { data: salvo, isLoading, error } = useRoboConfig();
  const { data: atividade } = useRoboAtividade();
  const acoes = useRoboAcoes();
  const [cfg, setCfg] = useState<ConfigRobo | null>(null);
  const [telefonesTexto, setTelefonesTexto] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [aba, setAba] = useState("fluxo");

  // Fluxo salvo; se ainda não existe, começa com o menu simples convertido em blocos.
  const fluxoInicial = useMemo<Fluxo | null>(() => {
    if (!salvo) return null;
    return salvo.fluxo?.nos?.length ? salvo.fluxo : fluxoDoMenu(salvo);
  }, [salvo]);

  useEffect(() => {
    if (salvo) {
      setCfg({ ...salvo, expediente_inicio: hhmm(salvo.expediente_inicio), expediente_fim: hhmm(salvo.expediente_fim) });
      setTelefonesTexto(salvo.telefones_teste.join(", "));
    }
  }, [salvo]);

  const contextoSimulacao = useMemo(() => salvo && {
    noExpediente: noExpediente(salvo), naoEntendi: salvo.nao_entendi, transferencia: salvo.transferencia,
  }, [salvo]);

  const menu = useMemo(() => (cfg ? `${cfg.boas_vindas.trim()}\n\n${listaDeOpcoes(cfg.opcoes)}` : ""), [cfg]);
  const tamanhoMaior = cfg ? `${cfg.fora_expediente.trim()}\n\n${menu}`.length : 0;

  if (isLoading) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (error || !cfg) {
    return <p className="p-6 text-sm text-destructive">{error instanceof Error ? error.message : "Não foi possível carregar o robô."}</p>;
  }

  const set = <K extends keyof ConfigRobo>(k: K, v: ConfigRobo[K]) => setCfg({ ...cfg, [k]: v });
  const setOpcao = (i: number, mudar: Partial<OpcaoRobo>) =>
    set("opcoes", cfg.opcoes.map((o, j) => (j === i ? { ...o, ...mudar } : o)));
  const moverOpcao = (i: number, d: -1 | 1) => {
    const lista = [...cfg.opcoes];
    [lista[i], lista[i + d]] = [lista[i + d], lista[i]];
    set("opcoes", lista);
  };

  const telefones = telefonesTexto.split(/[,;\n]+/).map((t) => t.replace(/\D/g, "")).filter(Boolean);
  const mudou = JSON.stringify({ ...cfg, telefones_teste: telefones })
    !== JSON.stringify(salvo && { ...salvo, expediente_inicio: hhmm(salvo.expediente_inicio), expediente_fim: hhmm(salvo.expediente_fim) });

  const salvar = async (extra?: Partial<ConfigRobo>) => {
    setSalvando(true);
    try {
      await acoes.salvar({ ...cfg, telefones_teste: telefones, ...extra });
      toast.success("Robô salvo");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSalvando(false);
    }
  };

  const ligar = async (ativo: boolean) => {
    // Com alterações pendentes, salva tudo junto; senão só liga/desliga.
    if (mudou) return salvar({ ativo });
    setSalvando(true);
    try {
      await acoes.ligar(ativo);
      toast.success(ativo ? "Robô ligado" : "Robô desligado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível alterar");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <SEO title="Robô de Atendimento — Més Belle" description="Respostas automáticas do WhatsApp da loja." path="/conversas/robo" />
      <div className="space-y-6 pb-20">
        <PageHeader
          icon={Bot}
          eyebrow="Conversas"
          title="Robô de Atendimento"
          description="Atende quem escreve no WhatsApp da loja com um fluxo de blocos (ou um menu simples) e passa a conversa para a equipe."
          actions={<Button variant="outline" asChild><Link to="/conversas">Voltar às conversas</Link></Button>}
        />

        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 p-4">
            <Switch checked={salvo?.ativo ?? false} onCheckedChange={ligar} disabled={salvando} aria-label="Ligar robô" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {salvo?.ativo ? "Robô ligado" : "Robô desligado"}
                {salvo?.ativo && salvo.modo_teste && <Badge variant="secondary" className="ml-2">modo teste</Badge>}
              </p>
              <p className="text-sm text-muted-foreground">
                {!salvo?.ativo ? "Ninguém recebe resposta automática."
                  : salvo.modo_teste ? `Responde só aos números de teste (${salvo.telefones_teste.length}).`
                  : salvo.publico === "novos" ? "Responde a contatos novos (sem lead ou em Novo Lead)." : "Responde a todos os contatos."}
              </p>
            </div>
            {atividade && (
              <div className="flex gap-4 text-center text-sm">
                <div><p className="text-xl font-bold">{atividade.respostas_hoje}</p><p className="text-xs text-muted-foreground">respostas hoje</p></div>
                <div><p className="text-xl font-bold">{atividade.conversas_hoje}</p><p className="text-xs text-muted-foreground">conversas</p></div>
                <div><p className="text-xl font-bold">{atividade.transferidas_hoje}</p><p className="text-xs text-muted-foreground">passadas à equipe</p></div>
                {atividade.falhas_hoje > 0 && <div><p className="text-xl font-bold text-destructive">{atividade.falhas_hoje}</p><p className="text-xs text-muted-foreground">falhas</p></div>}
              </div>
            )}
          </CardContent>
        </Card>

        <Tabs value={aba} onValueChange={setAba}>
          <TabsList>
            <TabsTrigger value="fluxo">Fluxo em nós</TabsTrigger>
            <TabsTrigger value="config">Configurações e menu simples</TabsTrigger>
          </TabsList>
          <TabsContent value="fluxo" className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">
              Monte o atendimento ligando blocos: mensagens, menus, perguntas, condições e mudança de etapa no CRM.
              Quem recebe resposta, expediente e limites ficam na aba <b>Configurações</b> e valem para os dois modos.
              {salvo?.modo === "fluxo" ? " O robô está usando o fluxo." : " O robô ainda está usando o menu simples: ligue \"Robô usa este fluxo\" e salve."}
            </p>
            {fluxoInicial && contextoSimulacao && (
              <FluxoEditor
                fluxo={fluxoInicial}
                modoFluxo={salvo?.modo === "fluxo"}
                contexto={contextoSimulacao}
                onSalvar={(f, usar) => acoes.salvarFluxo(f, usar ? "fluxo" : "menu")}
              />
            )}
          </TabsContent>
          <TabsContent value="config" className="mt-4">
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Quem recebe resposta</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-3">
                  <Switch checked={cfg.modo_teste} onCheckedChange={(v) => set("modo_teste", v)} id="teste" />
                  <div className="flex-1 space-y-2">
                    <Label htmlFor="teste">Modo teste</Label>
                    <p className="text-xs text-muted-foreground">Só responde aos números abaixo. Use para testar antes de liberar para as clientes.</p>
                    <Input value={telefonesTexto} onChange={(e) => setTelefonesTexto(e.target.value)}
                      placeholder="(11) 99999-9999, (11) 98888-8888" disabled={!cfg.modo_teste} />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Contatos</Label>
                    <Select value={cfg.publico} onValueChange={(v) => set("publico", v as ConfigRobo["publico"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="novos">Só contatos novos (sem lead ou em Novo Lead)</SelectItem>
                        <SelectItem value="todos">Todos os contatos</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Quando</Label>
                    <Select value={cfg.horario} onValueChange={(v) => set("horario", v as ConfigRobo["horario"])}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sempre">O tempo todo</SelectItem>
                        <SelectItem value="fora_expediente">Só fora do expediente</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label>Expediente</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {DIAS.map((d) => {
                      const on = cfg.expediente_dias.includes(d.n);
                      return (
                        <Button key={d.n} type="button" size="sm" variant={on ? "default" : "outline"} className="h-8 w-12"
                          onClick={() => set("expediente_dias", on ? cfg.expediente_dias.filter((x) => x !== d.n) : [...cfg.expediente_dias, d.n].sort())}>
                          {d.rotulo}
                        </Button>
                      );
                    })}
                    <Input type="time" className="w-28" value={cfg.expediente_inicio} onChange={(e) => set("expediente_inicio", e.target.value)} />
                    <span className="text-sm text-muted-foreground">às</span>
                    <Input type="time" className="w-28" value={cfg.expediente_fim} onChange={(e) => set("expediente_fim", e.target.value)} />
                  </div>
                  <p className="text-xs text-muted-foreground">Fora desse horário, o robô avisa que a loja está fechada antes do menu.</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Mensagens</CardTitle>
                <CardDescription>A cliente responde com o número da opção. Opções marcadas com "passa para a equipe" encerram o robô naquela conversa.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between"><Label>Boas-vindas</Label><Contador n={cfg.boas_vindas.length} max={600} /></div>
                  <Textarea rows={3} value={cfg.boas_vindas} onChange={(e) => set("boas_vindas", e.target.value)} />
                </div>

                <div className="space-y-3">
                  <Label>Opções do menu</Label>
                  {cfg.opcoes.map((o, i) => (
                    <div key={i} className="space-y-2 rounded-lg border p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#008069] text-sm font-semibold text-white">{i + 1}</span>
                        <Input value={o.titulo} maxLength={60} placeholder="Título da opção" onChange={(e) => setOpcao(i, { titulo: e.target.value })} />
                        <Button variant="ghost" size="icon" disabled={i === 0} onClick={() => moverOpcao(i, -1)} aria-label="Subir"><ArrowUp className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" disabled={i === cfg.opcoes.length - 1} onClick={() => moverOpcao(i, 1)} aria-label="Descer"><ArrowDown className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" disabled={cfg.opcoes.length <= 1}
                          onClick={() => set("opcoes", cfg.opcoes.filter((_, j) => j !== i))} aria-label="Remover opção">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      <Textarea rows={2} value={o.resposta} placeholder="Resposta do robô" onChange={(e) => setOpcao(i, { resposta: e.target.value })} />
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-2 text-sm">
                          <Switch checked={o.atendente} onCheckedChange={(v) => setOpcao(i, { atendente: v })} />
                          Passa para a equipe
                        </label>
                        <Contador n={o.resposta.length} max={700} />
                      </div>
                    </div>
                  ))}
                  {cfg.opcoes.length < 9 && (
                    <Button variant="outline" size="sm" onClick={() => set("opcoes", [...cfg.opcoes, { titulo: "", resposta: "", atendente: true }])}>
                      <Plus className="mr-1.5 h-4 w-4" /> Adicionar opção
                    </Button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between"><Label>Quando não entende a resposta</Label><Contador n={cfg.nao_entendi.length} max={300} /></div>
                  <Textarea rows={2} value={cfg.nao_entendi} onChange={(e) => set("nao_entendi", e.target.value)} />
                  <p className="text-xs text-muted-foreground">Na segunda vez que não entende, o robô passa a conversa para a equipe com a mensagem abaixo.</p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between"><Label>Passando para a equipe</Label><Contador n={cfg.transferencia.length} max={500} /></div>
                  <Textarea rows={2} value={cfg.transferencia} onChange={(e) => set("transferencia", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between"><Label>Aviso de fora do expediente</Label><Contador n={cfg.fora_expediente.length} max={400} /></div>
                  <Textarea rows={2} value={cfg.fora_expediente} onChange={(e) => set("fora_expediente", e.target.value)} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" /> Limites de segurança</CardTitle>
                <CardDescription>Protegem o número da loja contra bloqueio e contra quem tenta abusar do robô.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Respostas por número, por hora</Label>
                  <Input type="number" min={1} max={20} value={cfg.limite_por_numero_hora} onChange={(e) => set("limite_por_numero_hora", Number(e.target.value))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Respostas no total, por hora</Label>
                  <Input type="number" min={1} max={200} value={cfg.limite_global_hora} onChange={(e) => set("limite_global_hora", Number(e.target.value))} />
                </div>
                <div className="space-y-1.5">
                  <Label>Silêncio após resposta da equipe (horas)</Label>
                  <Input type="number" min={1} max={720} value={cfg.reinicio_horas} onChange={(e) => set("reinicio_horas", Number(e.target.value))} />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-3">
                  O robô nunca responde em grupos e fica quieto enquanto alguém da equipe estiver conversando (pelo CRM ou pelo celular).
                  Ele também respeita a pausa geral e o limite diário de envios do WhatsApp.
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="lg:sticky lg:top-4">
              <CardHeader>
                <CardTitle className="text-base">Prévia</CardTitle>
                <CardDescription>Primeira mensagem que a cliente recebe.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 rounded-b-lg bg-[#EFEAE2] p-3">
                <Balao texto={menu} />
                <p className={`text-right text-[11px] ${tamanhoMaior > MAX_MSG ? "text-destructive" : "text-muted-foreground"}`}>
                  {tamanhoMaior > MAX_MSG ? `Longa demais com o aviso de fora do expediente (${tamanhoMaior}/${MAX_MSG})` : `${menu.length} caracteres`}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Últimas respostas</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {!atividade?.recentes.length && <p className="text-sm text-muted-foreground">Nenhuma resposta ainda.</p>}
                {atividade?.recentes.map((r, i) => (
                  <div key={i} className="border-b pb-2 text-sm last:border-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{r.nome}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {new Date(r.criada_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{r.texto}</p>
                    {r.status === "falhou" && <p className="text-[11px] text-destructive">não enviada</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>
          </TabsContent>
        </Tabs>

        {mudou && aba === "config" && (
          <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 p-3 backdrop-blur">
            <div className="mx-auto flex max-w-5xl items-center justify-end gap-2">
              <span className="mr-auto text-sm text-muted-foreground">Alterações não salvas</span>
              <Button variant="outline" onClick={() => { if (salvo) { setCfg({ ...salvo, expediente_inicio: hhmm(salvo.expediente_inicio), expediente_fim: hhmm(salvo.expediente_fim) }); setTelefonesTexto(salvo.telefones_teste.join(", ")); } }}>
                Descartar
              </Button>
              <Button onClick={() => salvar()} disabled={salvando}>
                {salvando && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Salvar
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default RoboAtendimento;
