// O WhatsApp recusa (405) a versão do WhatsApp Web que vem fixa no Baileys quando ela envelhece.
// Busca a atual a cada conexão (cache de 6 h); se falhar, usa a do pacote.
import { fetchLatestWaWebVersion } from "@whiskeysockets/baileys";

export type Versao = [number, number, number];
const VALIDADE_MS = 6 * 3_600_000;
let guardada: { v: Versao; em: number } | null = null;

const ehVersao = (v: unknown): v is Versao =>
  Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0);

export async function versaoDoWhatsapp(): Promise<Versao | undefined> {
  if (guardada && Date.now() - guardada.em < VALIDADE_MS) return guardada.v;
  try {
    const r = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(8000) } as never);
    if (!r.error && r.isLatest !== false && ehVersao(r.version)) {
      guardada = { v: r.version, em: Date.now() };
      return r.version;
    }
  } catch { /* sem rede: cai para a guardada ou a do pacote */ }
  return guardada?.v;
}
