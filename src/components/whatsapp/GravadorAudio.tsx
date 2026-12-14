import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PREFIXO_MENSAGEM_DE_VOZ, duracaoLegivel, formatoDeGravacao } from "@/lib/whatsapp";

/** Até 5 minutos por mensagem de voz (o arquivo fica bem abaixo dos 20 MB). */
const MAX_SEGUNDOS = 5 * 60;

type Estado = "parado" | "gravando" | "enviando";

/**
 * Botão de microfone do WhatsApp: clica para gravar; enquanto grava, a barra mostra o tempo,
 * a lixeira (descarta) e o enviar. O arquivo sai como "mensagem-de-voz.<ext>" e o conector
 * o entrega como mensagem de voz.
 */
export function GravadorAudio({ disabled, onEnviar, onMudarEstado }: {
  disabled?: boolean;
  onEnviar: (arquivo: File) => Promise<void>;
  /** avisa o pai para esconder o campo de texto enquanto grava */
  onMudarEstado?: (gravando: boolean) => void;
}) {
  const [estado, setEstado] = useState<Estado>("parado");
  const [segundos, setSegundos] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const descartar = useRef(false);
  const relogio = useRef<number | null>(null);
  const inicio = useRef(0);

  const pararRelogio = () => {
    if (relogio.current !== null) window.clearInterval(relogio.current);
    relogio.current = null;
  };
  const soltarMicrofone = () => gravador.current?.stream.getTracks().forEach((t) => t.stop());

  // Saiu da conversa no meio da gravação: descarta e solta o microfone.
  useEffect(() => () => {
    descartar.current = true;
    pararRelogio();
    if (gravador.current?.state === "recording") gravador.current.stop();
    soltarMicrofone();
  }, []);

  useEffect(() => { onMudarEstado?.(estado !== "parado"); }, [estado, onMudarEstado]);

  const terminar = (enviar: boolean) => {
    descartar.current = !enviar;
    pararRelogio();
    if (gravador.current?.state === "recording") gravador.current.stop();
    else setEstado("parado");
  };

  const comecar = async () => {
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      toast.error("Este navegador não grava áudio. Use o Chrome, Edge, Firefox ou Safari atualizado.");
      return;
    }
    const formato = formatoDeGravacao((m) => MediaRecorder.isTypeSupported(m));
    if (!formato) { toast.error("Este navegador não grava áudio em um formato aceito."); return; }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const negado = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      toast.error(negado
        ? "O microfone está bloqueado. Libere o acesso ao microfone no cadeado da barra de endereço e tente de novo."
        : "Não foi possível usar o microfone.");
      return;
    }

    const opcoesTipo = MediaRecorder.isTypeSupported(`${formato.mime};codecs=opus`) ? `${formato.mime};codecs=opus` : formato.mime;
    const r = new MediaRecorder(stream, { mimeType: opcoesTipo, audioBitsPerSecond: 32_000 });
    pedacos.current = [];
    descartar.current = false;
    r.ondataavailable = (ev) => { if (ev.data.size > 0) pedacos.current.push(ev.data); };
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const duracao = (Date.now() - inicio.current) / 1000;
      if (descartar.current) { setEstado("parado"); return; }
      if (duracao < 1) { toast.info("Áudio curto demais. Segure a fala por pelo menos 1 segundo."); setEstado("parado"); return; }
      const arquivo = new File(pedacos.current, `${PREFIXO_MENSAGEM_DE_VOZ}.${formato.ext}`, { type: formato.mime });
      setEstado("enviando");
      try {
        await onEnviar(arquivo);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Não foi possível enviar o áudio");
      } finally {
        setEstado("parado");
      }
    };
    gravador.current = r;
    r.start(1000);
    inicio.current = Date.now();
    setSegundos(0);
    setEstado("gravando");
    relogio.current = window.setInterval(() => {
      const s = (Date.now() - inicio.current) / 1000;
      setSegundos(s);
      if (s >= MAX_SEGUNDOS) { toast.info("Limite de 5 minutos: o áudio foi enviado."); terminar(true); }
    }, 250);
  };

  if (estado === "parado") {
    return (
      <Button variant="ghost" size="icon" onClick={comecar} disabled={disabled} aria-label="Gravar áudio" title="Gravar áudio">
        <Mic className="h-5 w-5 text-[#54656F]" />
      </Button>
    );
  }

  return (
    <div className="flex flex-1 items-center gap-2 rounded-lg bg-white px-2 py-1">
      <Button variant="ghost" size="icon" onClick={() => terminar(false)} disabled={estado === "enviando"} aria-label="Descartar áudio" title="Descartar">
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
      <span className="flex flex-1 items-center gap-2 text-sm tabular-nums text-[#54656F]">
        {estado === "gravando"
          ? <><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden /> Gravando… {duracaoLegivel(segundos)}</>
          : <><Loader2 className="h-4 w-4 animate-spin" /> Enviando áudio…</>}
      </span>
      <Button size="icon" className="bg-[#00A884] text-white hover:bg-[#008f6f]" onClick={() => terminar(true)}
        disabled={estado === "enviando"} aria-label="Enviar áudio" title="Enviar áudio">
        <Send className="h-4 w-4" />
      </Button>
    </div>
  );
}
