// Converte áudio para ogg/opus (formato da mensagem de voz do WhatsApp) com o ffmpeg que vem no
// pacote ffmpeg-static: nada a instalar no PC ou na VPS. Usa arquivos temporários (não "pipe")
// porque o m4a do Safari guarda o índice no fim do arquivo e o ffmpeg precisa voltar para lê-lo.
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegStatic from "ffmpeg-static";

const ffmpeg = (ffmpegStatic as unknown as string | null) ?? null;

/** Taxa usada só para desenhar a onda e medir a duração (não muda o áudio enviado). */
const TAXA_ONDA = 8000;

export interface AudioDeVoz {
  ogg: Buffer;
  /** duração em segundos (arredondada para cima; mínimo 1) */
  segundos: number;
  /** 64 barras de 0 a 100: o desenho da mensagem de voz no celular */
  onda: Uint8Array;
}

/** Argumentos do ffmpeg: só o áudio, mono, opus de voz a 32 kbit/s, em ogg. */
export function argumentosOggOpus(entrada: string, saida: string): string[] {
  return ["-hide_banner", "-loglevel", "error", "-y", "-i", entrada, "-vn", "-ac", "1", "-ar", "48000",
    "-c:a", "libopus", "-b:a", "32k", "-application", "voip", "-f", "ogg", saida];
}

/** Mesmo cálculo do WhatsApp/Baileys: média do volume em 64 blocos, a maior barra = 100. */
export function ondaDoAudio(amostras: Int16Array, barras = 64): Uint8Array {
  const bloco = Math.floor(amostras.length / barras);
  if (bloco < 1) return new Uint8Array(barras);
  const medias: number[] = [];
  for (let i = 0; i < barras; i++) {
    let soma = 0;
    for (let j = 0; j < bloco; j++) soma += Math.abs(amostras[bloco * i + j]);
    medias.push(soma / bloco);
  }
  const maior = Math.max(...medias);
  return new Uint8Array(medias.map((m) => (maior > 0 ? Math.floor((100 * m) / maior) : 0)));
}

function rodar(args: string[], tempoMaxMs: number): Promise<void> {
  return new Promise<void>((resolver, rejeitar) => {
    const p = spawn(ffmpeg!, args, { stdio: ["ignore", "ignore", "pipe"] });
    let erro = "";
    p.stderr.on("data", (d: Buffer) => { erro = (erro + d.toString()).slice(-500); });
    const prazo = setTimeout(() => { p.kill("SIGKILL"); rejeitar(new Error("conversão de áudio demorou demais")); }, tempoMaxMs);
    p.on("error", (e) => { clearTimeout(prazo); rejeitar(e); });
    p.on("close", (codigo) => {
      clearTimeout(prazo);
      if (codigo === 0) resolver();
      else rejeitar(new Error(`ffmpeg saiu com código ${codigo}: ${erro.trim()}`));
    });
  });
}

/** Devolve o áudio em ogg/opus com duração e onda, ou lança erro (o conector marca o envio como falho). */
export async function paraVoz(buffer: Buffer, tempoMaxMs = 60_000): Promise<AudioDeVoz> {
  if (!ffmpeg) throw new Error("ffmpeg indisponível neste sistema");
  const pasta = await mkdtemp(join(tmpdir(), "audio-"));
  const entrada = join(pasta, "entrada");
  const saida = join(pasta, "saida.ogg");
  const pcm = join(pasta, "onda.raw");
  try {
    await writeFile(entrada, buffer);
    await rodar(argumentosOggOpus(entrada, saida), tempoMaxMs);
    const ogg = await readFile(saida);
    if (ogg.length === 0) throw new Error("conversão de áudio vazia");
    // Onda e duração: decodifica o ogg pronto em PCM 16 bits mono, 8 kHz (barato e só para medir).
    let segundos = 1;
    let onda: Uint8Array = new Uint8Array(64);
    try {
      await rodar(["-hide_banner", "-loglevel", "error", "-y", "-i", saida, "-ac", "1", "-ar", String(TAXA_ONDA), "-f", "s16le", pcm], tempoMaxMs);
      const bruto = await readFile(pcm);
      // cópia alinhada: o Buffer pode começar em posição ímpar da memória, e Int16Array exige par
      const amostras = new Int16Array(bruto.buffer.slice(bruto.byteOffset, bruto.byteOffset + (bruto.length & ~1)));
      segundos = Math.max(1, Math.ceil(amostras.length / TAXA_ONDA));
      onda = ondaDoAudio(amostras);
    } catch {
      // sem onda o áudio ainda vai (o celular mostra a linha reta)
    }
    return { ogg, segundos, onda };
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}
