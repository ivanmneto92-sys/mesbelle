import { useState } from "react";
import { ExternalLink, Megaphone, PlayCircle } from "lucide-react";
import type { AnuncioWhatsapp } from "@/lib/whatsapp";

const ROTULO_APP: Record<string, string> = { instagram: "Instagram", facebook: "Facebook", fb: "Facebook", ig: "Instagram" };

/** Domínio curto do link (fb.me, instagram.com…), como o WhatsApp mostra embaixo do cartão. */
function dominio(link: string): string {
  try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return link; }
}

/** Cartão do anúncio/post do Meta que trouxe a cliente — igual ao que aparece no WhatsApp. */
export function CartaoAnuncio({ anuncio }: { anuncio: AnuncioWhatsapp }) {
  // A imagem grande vem do CDN do Meta e expira; se falhar, usa a miniatura que veio junto com a mensagem.
  const [imagemFalhou, setImagemFalhou] = useState(false);
  const imagem = (!imagemFalhou && anuncio.imagem_url) || anuncio.miniatura;
  const app = anuncio.app ? ROTULO_APP[anuncio.app.toLowerCase()] ?? anuncio.app : null;
  const ehAnuncio = !anuncio.origem || anuncio.origem === "ad";

  const conteudo = (
    <>
      {imagem && (
        <div className="relative bg-black/5">
          <img src={imagem} alt={anuncio.titulo ?? "Imagem do anúncio"} loading="lazy" referrerPolicy="no-referrer"
            className="max-h-56 w-full object-cover" onError={() => setImagemFalhou(true)} />
          {anuncio.midia === "video" && <PlayCircle className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 text-white drop-shadow" />}
        </div>
      )}
      <div className="space-y-0.5 px-2.5 py-2 whitespace-normal">
        {anuncio.titulo && <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-[#111B21]">{anuncio.titulo}</p>}
        {anuncio.texto && <p className="line-clamp-3 text-[12px] leading-snug text-[#54656F]">{anuncio.texto}</p>}
        {anuncio.link && (
          <p className="flex items-center gap-1 pt-0.5 text-[11px] text-[#667781]">
            <ExternalLink className="h-3 w-3 shrink-0" /> <span className="truncate">{dominio(anuncio.link)}</span>
          </p>
        )}
      </div>
    </>
  );

  return (
    <div className="mb-1.5 -ml-1 -mr-5 mt-0.5">
      <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[#1D4ED8]">
        <Megaphone className="h-3 w-3" /> {ehAnuncio ? "Veio de um anúncio" : "Veio de uma publicação"}{app ? ` · ${app}` : ""}
      </p>
      {anuncio.link ? (
        <a href={anuncio.link} target="_blank" rel="noopener noreferrer"
          className="block overflow-hidden rounded-md border border-black/5 bg-[#F0F2F5] transition-colors hover:bg-[#E9EDEF]"
          title="Abrir o anúncio">
          {conteudo}
        </a>
      ) : (
        <div className="overflow-hidden rounded-md border border-black/5 bg-[#F0F2F5]">{conteudo}</div>
      )}
    </div>
  );
}
