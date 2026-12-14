import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ffmpegStatic from "ffmpeg-static";
import { describe, expect, it } from "vitest";
import { ondaDoAudio, paraVoz } from "../src/audio";

describe("ondaDoAudio", () => {
  it("64 barras, a mais alta = 100", () => {
    const a = new Int16Array(6400);
    for (let i = 0; i < a.length; i++) a[i] = i < 3200 ? 1000 : 4000; // 1ª metade baixa, 2ª alta
    const onda = ondaDoAudio(a);
    expect(onda.length).toBe(64);
    expect(onda[63]).toBe(100);
    expect(onda[0]).toBe(25);
  });
  it("silêncio ou áudio curtíssimo: barras zeradas, sem erro", () => {
    expect(Array.from(ondaDoAudio(new Int16Array(6400)))).toEqual(new Array(64).fill(0));
    expect(ondaDoAudio(new Int16Array(10)).length).toBe(64);
  });
});

describe("paraVoz (ffmpeg de verdade)", () => {
  it("converte um áudio do navegador (webm) em ogg/opus com duração e onda", async () => {
    const pasta = mkdtempSync(join(tmpdir(), "teste-audio-"));
    try {
      const webm = join(pasta, "voz.webm");
      // 2 s de tom, gravado em webm/opus como o Chrome grava
      execFileSync(ffmpegStatic as unknown as string, ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
        "-c:a", "libopus", "-f", "webm", webm]);
      const r = await paraVoz(readFileSync(webm));
      expect(r.ogg.subarray(0, 4).toString()).toBe("OggS");
      expect(r.ogg.includes(Buffer.from("OpusHead"))).toBe(true);
      expect(r.segundos).toBe(2);
      expect(r.onda.length).toBe(64);
      expect(Math.max(...r.onda)).toBe(100);
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  }, 30_000);

  it("arquivo que não é áudio: erro (o envio fica como falho no CRM)", async () => {
    await expect(paraVoz(Buffer.from("isto não é áudio"))).rejects.toThrow();
  }, 30_000);
});
