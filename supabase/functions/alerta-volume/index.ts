import { createClient } from "npm:@supabase/supabase-js@2";
import { enviarEmail, templateBase, botaoCTA } from "../_shared/resend.ts";

// Alerta de volume anormal: chamada só pelo pg_cron (public.monitor_verificar), nunca pelo navegador.
// Como o relatorio-diario, não valida JWT de usuário: exige que o Authorization seja exatamente a service role key.

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function escapeHtml(valor: unknown): string {
  return String(valor ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)
  );
}

const EXPLICACAO: Record<string, string> = {
  "whatsapp-sync":
    "A ponte entre o conector do WhatsApp e o banco está recebendo muito mais chamadas que o normal. " +
    "Isso costuma ser um loop no conector e deixa o CRM lento. Se o CRM estiver travando, pause ou pare o conector.",
  "whatsapp-sync:negado":
    "Muitas chamadas à ponte do WhatsApp chegaram SEM a senha correta. Pode ser alguém tentando adivinhar o segredo " +
    "(WHATSAPP_SYNC_SECRET) ou um conector com a senha antiga. Se não houve troca de senha recente, troque o segredo.",
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "método não permitido" }, 405);

  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const auth = req.headers.get("Authorization") ?? "";
  if (!chave || !iguaisEmTempoConstante(auth, `Bearer ${chave}`)) return json({ erro: "não autorizado" }, 401);

  let corpo: { origem?: unknown; chamadas?: unknown; limite?: unknown };
  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "json inválido" }, 400);
  }
  const origem = String(corpo.origem ?? "?").slice(0, 60);
  const chamadas = Number(corpo.chamadas) || 0;
  const limite = Number(corpo.limite) || 0;

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, chave);
  const siteUrl = Deno.env.get("SITE_URL") ?? "https://crm.mesbelle.com.br";

  const html = templateBase(`
    <h2 style="color:#b91c1c;font-size:20px;margin:0 0 16px;">⚠️ Volume anormal no sistema</h2>
    <p style="color:#374151;font-size:15px;line-height:1.7;margin:0 0 16px;">
      Nos últimos 5 minutos, <strong>${escapeHtml(origem)}</strong> recebeu
      <strong>${escapeHtml(chamadas.toLocaleString("pt-BR"))}</strong> chamadas
      (limite: ${escapeHtml(limite.toLocaleString("pt-BR"))}).
    </p>
    <p style="color:#374151;font-size:15px;line-height:1.7;margin:0 0 16px;">
      ${escapeHtml(EXPLICACAO[origem] ?? "Verifique o que está gerando essas chamadas.")}
    </p>
    <p style="color:#6b7280;font-size:13px;margin:0;">
      Este aviso não se repete por 1 hora para a mesma origem.
    </p>
    ${botaoCTA("Abrir o CRM", siteUrl)}
  `);

  const { data: admins } = await supabase.from("user_roles").select("user_id").eq("role", "admin");
  let enviados = 0;
  for (const a of admins ?? []) {
    const { data: u } = await supabase.auth.admin.getUserById(a.user_id);
    const email = u?.user?.email;
    if (!email) continue;
    try {
      await enviarEmail({ para: email, assunto: `⚠️ Mes Belle: volume anormal em ${origem}`, html });
      enviados++;
    } catch (e) {
      console.error("[alerta-volume] falha ao enviar:", e instanceof Error ? e.message : String(e));
    }
  }
  return json({ ok: true, enviados });
});
