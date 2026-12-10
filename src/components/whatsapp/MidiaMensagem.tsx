import { FileText, Loader2 } from "lucide-react";
import { useWhatsappMidiaUrl } from "@/hooks/useWhatsapp";
import { tamanhoLegivel, type MensagemWhatsapp } from "@/lib/whatsapp";

/** Foto, vídeo, áudio ou arquivo dentro do balão. Sem arquivo guardado: "veja no WhatsApp". */
export function MidiaMensagem({ m }: { m: MensagemWhatsapp }) {
  const documento = m.midia_tipo === "documento" || m.midia_tipo === "outro";
  const { data: url, isLoading, isError } = useWhatsappMidiaUrl(m.midia_path, documento ? m.midia_nome : null);

  if (!m.midia_path) {
    return <p className="text-xs italic text-muted-foreground">📎 Arquivo não guardado no CRM — veja no WhatsApp</p>;
  }
  if (isLoading) {
    return <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando arquivo…</p>;
  }
  if (isError || !url) {
    return <p className="text-xs italic text-muted-foreground">Não foi possível carregar o arquivo.</p>;
  }

  switch (m.midia_tipo) {
    case "imagem":
    case "figurinha":
      return (
        <a href={url} target="_blank" rel="noreferrer" className="block">
          <img src={url} alt={m.midia_nome ?? "Imagem"} loading="lazy"
            className={m.midia_tipo === "figurinha" ? "h-28 w-28 object-contain" : "max-h-64 max-w-full rounded-md object-cover"} />
        </a>
      );
    case "video":
      return <video src={url} controls preload="metadata" className="max-h-64 max-w-full rounded-md" />;
    case "audio":
      return <audio src={url} controls preload="metadata" className="w-60 max-w-full" />;
    default:
      return (
        <a href={url} target="_blank" rel="noreferrer" download={m.midia_nome ?? undefined}
          className="flex items-center gap-2 rounded-md border bg-background/60 px-2.5 py-2 hover:bg-background">
          <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="block truncate font-medium">{m.midia_nome ?? "Arquivo"}</span>
            <span className="block text-[11px] text-muted-foreground">{tamanhoLegivel(m.midia_tamanho)} · toque para baixar</span>
          </span>
        </a>
      );
  }
}
