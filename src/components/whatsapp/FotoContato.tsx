import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useWhatsappMidiaUrl } from "@/hooks/useWhatsapp";
import { cn } from "@/lib/utils";

/** Foto de perfil do WhatsApp do contato; sem foto, mostra as iniciais. */
export function FotoContato({ path, nome, className }: { path?: string | null; nome: string; className?: string }) {
  const { data: url } = useWhatsappMidiaUrl(path ?? null);
  const iniciais = nome.replace(/[^\p{L}\s]/gu, "").trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("") || "?";
  return (
    <Avatar className={cn("h-10 w-10", className)}>
      {url && <AvatarImage src={url} alt="" className="object-cover" />}
      <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">{iniciais}</AvatarFallback>
    </Avatar>
  );
}
