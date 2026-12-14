import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SEO } from "@/components/SEO";
import { FluxoEditor } from "@/components/robo/FluxoEditor";
import { rotaDoFluxo } from "@/lib/roboFluxo";
import { noExpediente, useRoboAcoes, useRoboConfig, useRoboModelos } from "@/hooks/useWhatsappRobo";

/** Editor de um fluxo do robô em tela cheia (/conversas/robo/fluxo/:id). */
const RoboFluxoEditor = () => {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: cfg, isLoading: carregandoCfg } = useRoboConfig();
  const { data: modelos, isLoading: carregandoModelos } = useRoboModelos();
  const acoes = useRoboAcoes();
  const [mudou, setMudou] = useState(false);
  const aoMudar = useCallback((v: boolean) => setMudou(v), []);

  const modelo = modelos?.find((m) => m.id === id);
  const contexto = useMemo(() => cfg && {
    noExpediente: noExpediente(cfg), naoEntendi: cfg.nao_entendi, transferencia: cfg.transferencia,
  }, [cfg]);

  // Avisa antes de fechar a aba com alterações não salvas.
  useEffect(() => {
    if (!mudou) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [mudou]);

  const sair = () => navigate("/conversas/robo");

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <SEO title={modelo ? `${modelo.nome} · Robô` : "Fluxo do robô"} description="Editor de fluxo do robô de atendimento" />
      {carregandoCfg || carregandoModelos ? (
        <div className="flex flex-1 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : !modelo || !cfg || !contexto ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <p>Este fluxo não existe mais.</p>
          <Link to="/conversas/robo" className="font-medium text-primary hover:underline">Voltar ao Robô de Atendimento</Link>
        </div>
      ) : (
        <FluxoEditor
          key={modelo.id}
          nome={modelo.nome}
          fluxo={modelo.fluxo}
          emUso={cfg.modo === "fluxo" && cfg.modelo_ativo === modelo.id}
          contexto={contexto}
          onMudou={aoMudar}
          onSalvar={async (nome, fluxo) => { await acoes.salvarModelo(modelo.id, nome, fluxo); }}
          onUsar={() => acoes.usarModelo(modelo.id)}
          onParar={() => acoes.usarModelo(null)}
          onDuplicar={async () => {
            if (mudou && !confirm("Há alterações não salvas. A cópia usa a versão salva. Continuar?")) return;
            const novo = await acoes.salvarModelo(null, `${modelo.nome} (cópia)`.slice(0, 60), modelo.fluxo);
            toast.success("Fluxo duplicado");
            navigate(rotaDoFluxo(novo));
          }}
          onExcluir={async () => {
            await acoes.excluirModelo(modelo.id);
            toast.success("Fluxo excluído");
            sair();
          }}
        />
      )}
    </div>
  );
};

export default RoboFluxoEditor;
