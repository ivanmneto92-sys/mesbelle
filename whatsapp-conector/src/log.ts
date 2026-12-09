export const log = (...p: unknown[]) => console.log(new Date().toISOString(), ...p);
export const logErro = (...p: unknown[]) => console.error(new Date().toISOString(), "ERRO", ...p);

/** Dado pessoal não vai inteiro para o log: 5511988887777 → ***7777 */
export const mascarar = (v: string | null | undefined) => {
  const d = (v ?? "").replace(/\D/g, "");
  return d.length > 4 ? `***${d.slice(-4)}` : "***";
};
