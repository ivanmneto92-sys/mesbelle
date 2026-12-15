import { createClient } from "npm:@supabase/supabase-js@2";

// Ponte entre o conector Baileys (VPS, whatsapp-conector/) e o banco. O conector
// não tem chave do Supabase: só o segredo WHATSAPP_SYNC_SECRET (header
// x-sync-secret). Aqui a service role grava conversas, mensagens e entrega a
// fila de envios do CRM. Endpoint sem JWT de usuário (verify_jwt = false).
//
// Ações (POST { acao, ... }):
//   sinal            conexão/versão → { pausado, comando, pareamento_telefone, modo, liberados, fotos, canal }
//   qr               { qr }          guarda o QR para o painel
//   codigo           { codigo }      guarda o código de pareamento
//   midia_preparar   { telefone, mid, nome, mime, tamanho } → { path, url } (URL temporária para subir o arquivo)
//   foto             { telefone, path|null } registra a foto de perfil do contato (o sinal diz de quais buscar)
//   eventos          { mensagens[] } grava mensagens (idempotente por mid)
//   saida            { espera_ms? } reserva o próximo envio da fila (com URL temporária do arquivo, se houver);
//                    espera até espera_ms (máx. 25 s) por um item novo: o envio sai na hora e quase não gasta chamadas
//   saida_resultado  { id, ok, mid?, erro? }
//   (um item da saída pode ser um pedido de apagar: { apagar: mid } em vez de texto/arquivo;
//    em eventos, tipo "apagada" + alvo = aviso de que uma mensagem foi apagada no WhatsApp)

const SEGREDO = Deno.env.get("WHATSAPP_SYNC_SECRET");
const BUCKET = "whatsapp-midia";
const MIDIA_MAX = 20 * 1024 * 1024;

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

function chaveTelefone(t: string | null | undefined): string | null {
  const d = (t ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.length <= 13 && d.startsWith("55")) return d.slice(2, 4) + d.slice(-8);
  if (d.length === 10 || d.length === 11) return d.slice(0, 2) + d.slice(-8);
  return null;
}

function iguaisEmTempoConstante(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const TIPOS_MIDIA = ["imagem", "video", "audio", "documento", "figurinha", "outro"] as const;
type TipoMidia = typeof TIPOS_MIDIA[number];

interface MidiaEntrada {
  tipo: TipoMidia;
  nome: string | null;
  mime: string | null;
  tamanho: number | null;
  path: string | null;
}

interface MensagemEntrada {
  mid: string;
  telefone: string;
  nome?: string;
  autor: "cliente" | "loja";
  tipo: "texto" | "midia" | "apagada";
  texto: string;
  enviada_em: string;
  historico?: boolean;
  midia?: MidiaEntrada;
  /** só em tipo "apagada": id da mensagem que foi apagada */
  alvo?: string;
  /** cartão do anúncio do Meta que trouxe a cliente */
  anuncio?: AnuncioEntrada;
}

interface AnuncioEntrada {
  origem: string | null; titulo: string | null; texto: string | null; link: string | null;
  midia: "imagem" | "video" | null; miniatura: string | null; imagem_url: string | null;
  id_anuncio: string | null; app: string | null; ctwa_clid: string | null;
}

const textoOk = (v: unknown, max: number) => typeof v === "string" ? v.slice(0, max) : "";

/** Nome seguro para a chave do arquivo no bucket (sem pasta, sem caracteres estranhos). */
const nomeDeArquivo = (v: unknown) =>
  (textoOk(v, 150).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^\.+/, "") || "arquivo").slice(-100);

function validarMidia(v: unknown): MidiaEntrada | undefined {
  const x = v as Record<string, unknown> | null;
  if (!x || typeof x !== "object") return undefined;
  const tipo = (TIPOS_MIDIA as readonly string[]).includes(String(x.tipo)) ? (x.tipo as TipoMidia) : "outro";
  const tamanho = Number(x.tamanho);
  return {
    tipo,
    nome: textoOk(x.nome, 150) || null,
    mime: textoOk(x.mime, 100) || null,
    tamanho: Number.isFinite(tamanho) && tamanho > 0 ? Math.min(Math.round(tamanho), MIDIA_MAX) : null,
    path: textoOk(x.path, 300) || null,
  };
}

const linkOk = (v: unknown) => {
  const t = textoOk(v, 1000).trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(t) ? t : null;
};

/** Cartão do anúncio: só campos conhecidos, links https e miniatura jpeg/png em base64 de até ~80 KB. */
function validarAnuncio(v: unknown): AnuncioEntrada | undefined {
  const x = v as Record<string, unknown> | null;
  if (!x || typeof x !== "object") return undefined;
  const t = (k: string, max: number) => textoOk(x[k], max).trim() || null;
  const mini = textoOk(x.miniatura, 90_000);
  const a: AnuncioEntrada = {
    origem: t("origem", 30), titulo: t("titulo", 300), texto: t("texto", 1000), link: linkOk(x.link),
    midia: x.midia === "imagem" || x.midia === "video" ? x.midia : null,
    miniatura: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(mini) ? mini : null,
    imagem_url: linkOk(x.imagem_url), id_anuncio: t("id_anuncio", 64), app: t("app", 30), ctwa_clid: t("ctwa_clid", 300),
  };
  return a.titulo || a.texto || a.link || a.miniatura || a.imagem_url || a.id_anuncio ? a : undefined;
}

function validarMensagem(m: unknown): MensagemEntrada | null {
  const x = m as Record<string, unknown> | null;
  if (!x || typeof x.mid !== "string" || !x.mid || x.mid.length > 128) return null;
  if (typeof x.telefone !== "string" || !chaveTelefone(x.telefone)) return null;
  if (x.autor !== "cliente" && x.autor !== "loja") return null;
  const quando = new Date(String(x.enviada_em));
  if (Number.isNaN(quando.getTime())) return null;
  if (x.tipo === "apagada") {
    if (typeof x.alvo !== "string" || !x.alvo || x.alvo.length > 128) return null;
    return {
      mid: x.mid, telefone: x.telefone.replace(/\D/g, ""), autor: x.autor, tipo: "apagada", texto: "",
      enviada_em: quando.toISOString(), alvo: x.alvo, ...(x.historico === true ? { historico: true } : {}),
    };
  }
  const midia = x.tipo === "midia" ? validarMidia(x.midia) : undefined;
  const anuncio = validarAnuncio(x.anuncio);
  return {
    mid: x.mid,
    telefone: x.telefone.replace(/\D/g, ""),
    nome: textoOk(x.nome, 120) || undefined,
    autor: x.autor,
    tipo: x.tipo === "midia" ? "midia" : "texto",
    texto: textoOk(x.texto, 4000),
    enviada_em: quando.toISOString(),
    ...(x.historico === true ? { historico: true } : {}),
    ...(midia ? { midia } : {}),
    ...(anuncio ? { anuncio } : {}),
  };
}

/** Texto curto para a lista de conversas. */
function resumoDaMensagem(tipo: "texto" | "midia", texto: string, midia?: { tipo: string; nome: string | null } | null): string {
  if (tipo !== "midia") return texto.slice(0, 120);
  const rotulo: Record<string, string> = {
    imagem: "📷 Foto", video: "🎥 Vídeo", audio: "🎤 Áudio", figurinha: "Figurinha",
  };
  const base = midia?.tipo === "documento" ? `📄 ${midia.nome ?? "Documento"}` : (rotulo[midia?.tipo ?? ""] ?? "📎 Mídia");
  return (texto ? `${base}: ${texto}` : base).slice(0, 120);
}

type Supa = ReturnType<typeof createClient>;

/** Marca a mensagem como apagada e, se era a última da conversa, troca o resumo da lista. */
async function marcarApagada(supabase: Supa, conversaId: string, mid: string, por: "loja" | "cliente", quando: string) {
  const { data: alvo } = await supabase.from("whatsapp_mensagens")
    .update({ apagada_em: quando, apagada_por: por, apagar_status: null, apagar_erro: null })
    .eq("conversa_id", conversaId).eq("mid", mid).is("apagada_em", null).select("enviada_em");
  if (!alvo?.length) return;
  const { data: conversa } = await supabase.from("whatsapp_conversas").select("ultima_msg_em").eq("id", conversaId).single();
  if (conversa?.ultima_msg_em && new Date(alvo[0].enviada_em as string).getTime() >= new Date(conversa.ultima_msg_em as string).getTime()) {
    await supabase.from("whatsapp_conversas").update({ ultima_msg_resumo: "🚫 Mensagem apagada" }).eq("id", conversaId);
  }
}

async function chavesLiberadas(supabase: Supa): Promise<string[]> {
  const { data } = await supabase.from("whatsapp_liberados").select("chave").limit(1000);
  return (data ?? []).map((r: { chave: string }) => r.chave);
}

/** Acha ou cria a conversa (e o lead) de uma mensagem. */
async function garantirConversa(
  supabase: Supa,
  m: { telefone: string; nome?: string; autor: "cliente" | "loja"; historico?: boolean; anuncio?: AnuncioEntrada },
): Promise<string | null> {
  const chave = chaveTelefone(m.telefone)!;
  const { data: existente } = await supabase.from("whatsapp_conversas")
    .select("id, lead_id").eq("chave", chave).maybeSingle();
  let conversaId = existente?.id as string | undefined;
  let leadId = (existente?.lead_id as string | null | undefined) ?? null;

  if (!leadId) {
    const { data: achado } = await supabase.rpc("whatsapp_achar_lead", { _telefone: m.telefone });
    leadId = (achado as string | null) ?? null;
  }
  // Número novo escrevendo para a loja (mensagem nova, não histórico do pareamento): vira lead em
  // "Novo Lead" no CRM. Se a loja é quem puxou conversa, segue sem lead (o atendente cria pelo painel).
  if (!leadId && m.autor === "cliente" && !m.historico) {
    const { data: novo, error } = await supabase.from("leads").insert({
      nome: m.nome?.trim() || `WhatsApp ${m.telefone}`,
      telefone: m.telefone,
      status_funil: "novo_lead",
      notas_internas: m.anuncio
        ? `Origem: Anúncio do Meta no WhatsApp${m.anuncio.titulo ? ` — "${m.anuncio.titulo}"` : ""}${m.anuncio.link ? `\n${m.anuncio.link}` : ""}`
        : "Origem: WhatsApp (entrou sozinho pela primeira mensagem)",
    }).select("id").single();
    if (novo) {
      leadId = novo.id as string;
    } else {
      // Telefone único: outro lote pode ter criado o mesmo lead agora há pouco.
      console.error("[whatsapp-sync] lead automático:", error?.message);
      const { data: achado } = await supabase.rpc("whatsapp_achar_lead", { _telefone: m.telefone });
      leadId = (achado as string | null) ?? null;
    }
  }

  if (!conversaId) {
    const { data: criada, error } = await supabase.from("whatsapp_conversas").upsert(
      { lead_id: leadId, chave, telefone: m.telefone, nome: m.nome ?? null },
      { onConflict: "chave" },
    ).select("id").single();
    if (error || !criada) return null;
    conversaId = criada.id as string;
  } else if (!existente?.lead_id && leadId) {
    await supabase.from("whatsapp_conversas").update({ lead_id: leadId }).eq("id", conversaId);
  }
  return conversaId;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  if (!SEGREDO) return json({ erro: "não configurado" }, 503);
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const enviado = req.headers.get("x-sync-secret") ?? "";
  const autorizado = iguaisEmTempoConstante(enviado, SEGREDO);
  // Alerta de volume (monitor_verificar): conta toda chamada, inclusive as negadas (tentativa de adivinhar o segredo).
  // Falha aqui nunca derruba a sincronização.
  await supabase.rpc("monitor_contar", { _origem: autorizado ? "whatsapp-sync" : "whatsapp-sync:negado" })
    .then(({ error }) => { if (error) console.error("[whatsapp-sync] monitor:", error.message); }, () => {});
  if (!autorizado) return json({ erro: "não autorizado" }, 401);

  let corpo: Record<string, unknown>;
  try {
    corpo = await req.json();
  } catch {
    return json({ erro: "json inválido" }, 400);
  }

  try {
    switch (corpo.acao) {
      case "sinal": {
        const conexao = ["desconectado", "aguardando_pareamento", "conectado"].includes(String(corpo.conexao))
          ? String(corpo.conexao) : "desconectado";
        const atualizacao: Record<string, unknown> = {
          conexao,
          ultimo_sinal: new Date().toISOString(),
          numero_mascarado: textoOk(corpo.numero_mascarado, 20) || null,
          versao_conector: textoOk(corpo.versao, 20) || null,
        };
        if (conexao === "conectado") Object.assign(atualizacao, { qr: null, codigo_pareamento: null, pareamento_telefone: null });
        await supabase.from("whatsapp_web_conexao").update(atualizacao).eq("id", 1);
        const { data } = await supabase.from("whatsapp_web_conexao")
          .select("pausado, comando, pareamento_telefone, modo_gravacao").eq("id", 1).single();
        const modo = data?.modo_gravacao === "todos" ? "todos" : "liberados";
        const liberados = modo === "liberados" ? await chavesLiberadas(supabase) : [];
        // O comando é entregue uma vez só.
        if (data?.comando) await supabase.from("whatsapp_web_conexao").update({ comando: null }).eq("id", 1);
        // Fotos de perfil a buscar: conversas nunca tentadas ou com a tentativa mais velha que 7 dias (máx. 2 por sinal).
        let fotos: string[] = [];
        if (conexao === "conectado" && !data?.pausado) {
          const { data: velhas } = await supabase.from("whatsapp_conversas").select("chave, telefone")
            .or(`foto_em.is.null,foto_em.lt.${new Date(Date.now() - 7 * 86_400_000).toISOString()}`)
            .order("foto_em", { ascending: true, nullsFirst: true }).limit(20);
          fotos = (velhas ?? [])
            .filter((c: { chave: string }) => modo === "todos" || liberados.includes(c.chave))
            .slice(0, 2).map((c: { telefone: string }) => c.telefone);
        }
        // Campainha em tempo real: onde o conector ouve o aviso de "há envio na fila" (chave anônima = pública).
        let canal: { url: string; chave: string; topico: string } | null = null;
        const anon = Deno.env.get("SUPABASE_ANON_KEY");
        if (anon) {
          const { data: c } = await supabase.from("whatsapp_canal").select("token").eq("id", 1).maybeSingle();
          if (c?.token) canal = { url: Deno.env.get("SUPABASE_URL")!, chave: anon, topico: `wa-${c.token}` };
        }
        return json({
          canal,
          pausado: !!data?.pausado,
          comando: data?.comando ?? null,
          pareamento_telefone: data?.pareamento_telefone ?? null,
          modo,
          liberados,
          fotos,
        });
      }

      case "qr": {
        const qr = textoOk(corpo.qr, 600);
        await supabase.from("whatsapp_web_conexao").update({ qr: qr || null, qr_em: new Date().toISOString() }).eq("id", 1);
        return json({ ok: true });
      }

      case "codigo": {
        const codigo = textoOk(corpo.codigo, 20);
        await supabase.from("whatsapp_web_conexao")
          .update({ codigo_pareamento: codigo || null, codigo_em: new Date().toISOString(), pareamento_telefone: null }).eq("id", 1);
        return json({ ok: true });
      }

      case "midia_preparar": {
        // O conector baixou um arquivo de um número liberado e pede onde guardá-lo.
        const telefone = textoOk(corpo.telefone, 20).replace(/\D/g, "");
        if (!chaveTelefone(telefone)) return json({ erro: "telefone inválido" }, 400);
        const tamanho = Number(corpo.tamanho);
        if (!Number.isFinite(tamanho) || tamanho < 1 || tamanho > MIDIA_MAX) return json({ erro: "tamanho inválido" }, 400);
        const { data: cfg } = await supabase.from("whatsapp_web_conexao").select("pausado, modo_gravacao").eq("id", 1).single();
        if (cfg?.pausado) return json({ path: null });
        if (cfg?.modo_gravacao !== "todos" && !(await chavesLiberadas(supabase)).includes(chaveTelefone(telefone)!)) {
          return json({ path: null });
        }
        const autor = corpo.autor === "loja" ? "loja" : "cliente";
        const conversaId = await garantirConversa(supabase, { telefone, nome: textoOk(corpo.nome, 120) || undefined, autor });
        if (!conversaId) return json({ erro: "conversa não encontrada" }, 500);
        const path = `${conversaId}/${crypto.randomUUID()}-${nomeDeArquivo(corpo.nome_arquivo)}`;
        const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
        if (error || !data) return json({ erro: "não foi possível preparar o envio do arquivo" }, 500);
        return json({ path, url: data.signedUrl });
      }

      case "foto": {
        // Resultado da busca da foto de perfil: path (arquivo já subido via midia_preparar) ou null (contato sem foto / oculta).
        const telefone = textoOk(corpo.telefone, 20).replace(/\D/g, "");
        const chave = chaveTelefone(telefone);
        if (!chave) return json({ erro: "telefone inválido" }, 400);
        const { data: conversa } = await supabase.from("whatsapp_conversas").select("id, foto_path").eq("chave", chave).maybeSingle();
        if (!conversa) return json({ ok: false });
        const path = textoOk(corpo.path, 300);
        const valido = path.startsWith(`${conversa.id}/`) ? path : null;
        await supabase.from("whatsapp_conversas")
          .update({ foto_em: new Date().toISOString(), ...(valido ? { foto_path: valido } : {}) }).eq("id", conversa.id);
        // troca de foto: apaga a anterior do bucket
        if (valido && conversa.foto_path && conversa.foto_path !== valido) {
          await supabase.storage.from(BUCKET).remove([conversa.foto_path]);
        }
        return json({ ok: true });
      }

      case "eventos": {
        const { data: cfg } = await supabase.from("whatsapp_web_conexao").select("pausado, modo_gravacao").eq("id", 1).single();
        if (cfg?.pausado) return json({ gravadas: 0, pausado: true });
        // Segunda barreira: mesmo que um conector antigo mande, número fora da lista não é gravado.
        const permitidas = cfg?.modo_gravacao === "todos" ? null : new Set(await chavesLiberadas(supabase));

        const validas = (Array.isArray(corpo.mensagens) ? corpo.mensagens : []).slice(0, 200)
          .map(validarMensagem).filter((m): m is MensagemEntrada => !!m)
          .filter((m) => !permitidas || permitidas.has(chaveTelefone(m.telefone)!))
          .sort((a, b) => a.enviada_em.localeCompare(b.enviada_em));
        // Avisos de "mensagem apagada": só marcam a mensagem que já está no CRM (não criam conversa nem mensagem).
        for (const m of validas.filter((v) => v.tipo === "apagada")) {
          const { data: conv } = await supabase.from("whatsapp_conversas").select("id").eq("chave", chaveTelefone(m.telefone)!).maybeSingle();
          if (conv) await marcarApagada(supabase, conv.id as string, m.alvo!, m.autor, m.enviada_em);
        }
        const lote = validas.filter((v) => v.tipo !== "apagada");
        let gravadas = 0;

        // Lote em poucas idas ao banco: acha/cria cada conversa uma vez, grava as mensagens dela de uma vez
        // e atualiza o resumo uma vez (o histórico do pareamento chega com milhares de mensagens).
        const ids = new Map<string, string | null>();
        const porConversa = new Map<string, MensagemEntrada[]>();
        for (const m of lote) {
          const chave = chaveTelefone(m.telefone)!;
          if (!ids.has(chave)) {
            // Se no lote há mensagem nova da cliente, é ela que decide se o lead nasce (ver garantirConversa).
            const daCliente = lote.find((x) => x.autor === "cliente" && !x.historico && chaveTelefone(x.telefone) === chave);
            ids.set(chave, await garantirConversa(supabase, daCliente ?? m));
          }
          const id = ids.get(chave);
          if (!id) continue;
          const lista = porConversa.get(id) ?? [];
          if (!lista.some((x) => x.mid === m.mid)) lista.push(m);
          porConversa.set(id, lista);
        }

        for (const [conversaId, msgs] of porConversa) {
          const linhas = msgs.map((m) => {
            // O arquivo só vale se está na pasta desta conversa (a função é quem entrega as URLs de envio).
            const midia = m.midia ? { ...m.midia, path: m.midia.path?.startsWith(`${conversaId}/`) ? m.midia.path : null } : null;
            return {
              conversa_id: conversaId, mid: m.mid, autor: m.autor, tipo: m.tipo,
              texto: m.texto, enviada_em: m.enviada_em,
              ...(m.anuncio ? { anuncio: m.anuncio } : {}),
              ...(midia ? {
                midia_tipo: midia.tipo, midia_path: midia.path, midia_nome: midia.nome,
                midia_mime: midia.mime, midia_tamanho: midia.tamanho,
              } : {}),
            };
          });
          // ignoreDuplicates: mensagem já gravada (eco do envio do CRM ou reentrega) não volta no select
          const { data: novas, error: insErro } = await supabase.from("whatsapp_mensagens")
            .upsert(linhas, { onConflict: "conversa_id,mid", ignoreDuplicates: true }).select("mid, do_robo");
          if (insErro) return json({ erro: "falha ao gravar mensagens" }, 500); // o conector mantém o lote e tenta de novo
          const midsNovos = new Set((novas ?? []).map((r) => r.mid as string));
          // eco da resposta do robô (marcado no banco): não conta como "a loja respondeu"
          const doRobo = new Set((novas ?? []).filter((r) => r.do_robo).map((r) => r.mid as string));
          const inseridas = msgs.filter((m) => midsNovos.has(m.mid));
          if (!inseridas.length) continue;
          gravadas += inseridas.length;

          const { data: atual } = await supabase.from("whatsapp_conversas")
            .select("ultima_msg_em, nao_lidas, nome").eq("id", conversaId).single();
          const ultima = inseridas[inseridas.length - 1]; // o lote vem em ordem de horário
          const maisNova = !atual?.ultima_msg_em || ultima.enviada_em >= atual.ultima_msg_em;
          // a loja respondeu (pelo celular ou pelo CRM): a conversa conta como lida; histórico antigo não mexe no contador
          let naoLidas = atual?.nao_lidas ?? 0;
          let mexeuNaoLidas = false;
          for (const m of inseridas) {
            if (m.historico || doRobo.has(m.mid)) continue;
            mexeuNaoLidas = true;
            naoLidas = m.autor === "cliente" ? naoLidas + 1 : 0;
          }
          const nome = inseridas.find((m) => m.nome)?.nome;
          await supabase.from("whatsapp_conversas").update({
            ...(maisNova ? {
              ultima_msg_em: ultima.enviada_em,
              ultima_msg_resumo: resumoDaMensagem(ultima.tipo === "midia" ? "midia" : "texto", ultima.texto, ultima.midia),
              ultimo_autor: ultima.autor,
            } : {}),
            ...(mexeuNaoLidas ? { nao_lidas: naoLidas } : {}),
            ...(!atual?.nome && nome ? { nome } : {}),
          }).eq("id", conversaId);
        }
        return json({ gravadas });
      }

      case "saida": {
        const limite = Math.min(Math.max(Number(corpo.espera_ms) || 0, 0), 25_000);
        const inicio = Date.now();
        for (;;) {
          const { data: cfg } = await supabase.from("whatsapp_web_conexao").select("pausado").eq("id", 1).single();
          if (!cfg?.pausado) {
            const { data } = await supabase.rpc("whatsapp_saida_reservar");
            const item = Array.isArray(data) ? data[0] : data;
            if (item?.apagar_mid) {
              return json({ item: { id: item.id, telefone: item.telefone, texto: "", apagar: item.apagar_mid } });
            }
            if (item) {
              let midia: { url: string; nome: string; mime: string; tamanho: number } | null = null;
              if (item.midia_path) {
                const { data: url, error } = await supabase.storage.from(BUCKET).createSignedUrl(item.midia_path, 300);
                if (error || !url) {
                  await supabase.from("whatsapp_saida").update({ status: "falhou", erro: "arquivo não encontrado" }).eq("id", item.id);
                  await supabase.from("whatsapp_mensagens").update({ status_envio: "falhou", erro_envio: "arquivo não encontrado" })
                    .eq("conversa_id", item.conversa_id).eq("mid", `crm-${item.id}`);
                  return json({ item: null });
                }
                midia = { url: url.signedUrl, nome: item.midia_nome ?? "arquivo", mime: item.midia_mime ?? "application/octet-stream", tamanho: item.midia_tamanho ?? 0 };
              }
              return json({ item: { id: item.id, telefone: item.telefone, texto: item.texto, midia } });
            }
          }
          if (Date.now() - inicio + 800 > limite) return json({ item: null });
          await new Promise((r) => setTimeout(r, 800));
        }
      }

      case "saida_resultado": {
        const id = Number(corpo.id);
        if (!Number.isInteger(id)) return json({ erro: "id inválido" }, 400);
        const { data: saida } = await supabase.from("whatsapp_saida").select("*").eq("id", id).maybeSingle();
        if (!saida) return json({ erro: "não encontrada" }, 404);
        const agora = new Date().toISOString();
        // Linha provisória criada por whatsapp_enviar (aparece na conversa como "enviando…").
        const provisoria = `crm-${id}`;

        // Pedido de apagar para todos: marca a mensagem (ok) ou devolve o erro ao balão (falha).
        if (saida.apagar_mid) {
          if (corpo.ok === true) {
            await supabase.from("whatsapp_saida").update({ status: "enviada", enviada_em: agora }).eq("id", id);
            await marcarApagada(supabase, saida.conversa_id as string, saida.apagar_mid as string, "loja", agora);
          } else {
            const erro = textoOk(corpo.erro, 200) || "não foi possível apagar";
            await supabase.from("whatsapp_saida").update({ status: "falhou", erro }).eq("id", id);
            await supabase.from("whatsapp_mensagens").update({ apagar_status: null, apagar_erro: erro })
              .eq("conversa_id", saida.conversa_id).eq("mid", saida.apagar_mid);
          }
          return json({ ok: true });
        }

        if (corpo.ok === true) {
          const mid = textoOk(corpo.mid, 128);
          await supabase.from("whatsapp_saida").update({ status: "enviada", enviada_em: agora }).eq("id", id);
          const comMidia = !!saida.midia_path;
          const tipoMidia: TipoMidia = !comMidia ? "outro"
            : String(saida.midia_mime).startsWith("image/") ? "imagem"
            : String(saida.midia_mime).startsWith("video/") ? "video"
            : String(saida.midia_mime).startsWith("audio/") ? "audio" : "documento";
          const dadosMidia = comMidia ? {
            tipo: "midia", midia_tipo: tipoMidia, midia_path: saida.midia_path, midia_nome: saida.midia_nome,
            midia_mime: saida.midia_mime, midia_tamanho: saida.midia_tamanho,
          } : {};

          if (mid) {
            // 1) confirma a linha provisória trocando pelo id real do WhatsApp
            const { data: confirmada, error: erroTroca } = await supabase.from("whatsapp_mensagens")
              .update({ mid, status_envio: null, erro_envio: null })
              .eq("conversa_id", saida.conversa_id).eq("mid", provisoria).select("id");
            if (erroTroca) {
              // 23505: o eco do WhatsApp já gravou a linha com o id real → fica ela, completa e descarta a provisória
              await supabase.from("whatsapp_mensagens").delete().eq("conversa_id", saida.conversa_id).eq("mid", provisoria);
              await supabase.from("whatsapp_mensagens")
                .update({ status_envio: null, enviada_por: saida.criada_por, ...dadosMidia })
                .eq("conversa_id", saida.conversa_id).eq("mid", mid);
            } else if (!confirmada?.length) {
              // 2) fila antiga, sem linha provisória: grava a mensagem agora
              await supabase.from("whatsapp_mensagens").upsert({
                conversa_id: saida.conversa_id, mid, autor: "loja", tipo: "texto",
                texto: saida.texto, enviada_em: agora, enviada_por: saida.criada_por, ...dadosMidia,
              }, { onConflict: "conversa_id,mid" });
            }
            await supabase.from("whatsapp_conversas").update({
              ultima_msg_em: agora, ultimo_autor: "loja",
              ultima_msg_resumo: resumoDaMensagem(comMidia ? "midia" : "texto", String(saida.texto), comMidia ? { tipo: tipoMidia, nome: saida.midia_nome } : null),
            }).eq("id", saida.conversa_id);
          } else {
            // enviou, mas o WhatsApp não devolveu o id: tira o "enviando…" mesmo assim
            await supabase.from("whatsapp_mensagens").update({ status_envio: null })
              .eq("conversa_id", saida.conversa_id).eq("mid", provisoria);
          }
        } else {
          const erro = textoOk(corpo.erro, 200) || "falha no envio";
          await supabase.from("whatsapp_saida").update({ status: "falhou", erro }).eq("id", id);
          await supabase.from("whatsapp_mensagens").update({ status_envio: "falhou", erro_envio: erro })
            .eq("conversa_id", saida.conversa_id).eq("mid", provisoria);
        }
        return json({ ok: true });
      }

      default:
        return json({ erro: "ação desconhecida" }, 400);
    }
  } catch (err) {
    console.error("[whatsapp-sync]", err);
    return json({ erro: "erro interno" }, 500);
  }
});
