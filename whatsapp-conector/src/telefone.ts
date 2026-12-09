// Telefones do Brasil. Mesma regra de whatsapp_chave_telefone no banco e na função whatsapp-sync:
// DDD + últimos 8 dígitos (ignora o 55 e o 9º dígito).
const soDigitos = (t: string | null | undefined) => (t ?? "").replace(/\D/g, "");

export function chaveTelefone(t: string | null | undefined): string | null {
  const d = soDigitos(t);
  if (d.length >= 12 && d.length <= 13 && d.startsWith("55")) return d.slice(2, 4) + d.slice(-8);
  if (d.length === 10 || d.length === 11) return d.slice(0, 2) + d.slice(-8);
  return null;
}

/** Só dígitos, com 55 na frente; null se não parece telefone do Brasil. */
export function e164Br(t: string | null | undefined): string | null {
  const d = soDigitos(t);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return null;
}

/** 5511988887777@s.whatsapp.net (ou com :device) → "5511988887777". LID, grupo etc. → null. */
export function digitosDoEndereco(jid: string | null | undefined): string | null {
  const m = /^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? "");
  return m ? m[1] : null;
}
