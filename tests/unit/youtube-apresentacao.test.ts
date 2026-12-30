// Vídeo longo narrado "Eu sou o Adremai" (30/11/2026): plano de capítulos, narração e legendas.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { ALL_PARAS, CAPTIONS, CHAPTERS, cue, leadOf, TOTAL_SECONDS } from "../../videos/src/youtube/apresentacao/timeline";

describe("vídeo longo narrado", () => {
  it("dura entre 4:30 e 6:30", () => {
    console.log(CHAPTERS.map((c) => `${c.n} ${c.title} @${c.start.toFixed(1)} ${c.seconds.toFixed(1)}s`).join("\n"), `\nTOTAL ${TOTAL_SECONDS.toFixed(1)}s`);
    expect(TOTAL_SECONDS).toBeGreaterThanOrEqual(270);
    expect(TOTAL_SECONDS).toBeLessThanOrEqual(390);
  });
  it("cada capítulo cabe a sua fala", () => {
    for (const c of CHAPTERS) {
      const last = c.paras.at(-1)!;
      expect(last.at + last.duration).toBeLessThanOrEqual(c.start + c.seconds + 0.01);
      expect(c.paras[0].at).toBeCloseTo(c.start + leadOf(c.n), 3);
    }
  });
  it("toda palavra-gatilho dos capítulos existe na narração (vídeo e fala em sincronia)", () => {
    const dir = "videos/src/youtube/apresentacao/chapters";
    const re = /cue\((\d+),\s*(\d+),\s*"([^"]+)"(?:,\s*(\d+))?\)/g;
    let n = 0;
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsx"))) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      for (const m of src.matchAll(re)) {
        expect(() => cue(Number(m[1]), Number(m[2]), m[3], m[4] ? Number(m[4]) : 0), `${f}: ${m[0]}`).not.toThrow();
        n++;
      }
    }
    expect(n).toBeGreaterThan(80);
  });
  it("todo áudio da narração existe", () => {
    for (const p of ALL_PARAS) expect(existsSync(`videos/public/narracao/apresentacao/${p.file}`), p.file).toBe(true);
  });
  it("legendas curtas e em ordem", () => {
    for (let i = 0; i < CAPTIONS.length; i++) {
      expect(CAPTIONS[i].text.length, CAPTIONS[i].text).toBeLessThanOrEqual(56);
      if (i) expect(CAPTIONS[i].start).toBeGreaterThanOrEqual(CAPTIONS[i - 1].start);
    }
  });
  const music = "videos/public/music/youtube-apresentacao.mp3";
  it.skipIf(!existsSync(music))("trilha cobre o vídeo", () => {
    const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", music]).toString().trim());
    expect(d).toBeGreaterThanOrEqual(TOTAL_SECONDS - 1);
  });
});

// Exporta a legenda .srt e os capítulos do YouTube (só com EXPORT_SRT=1):
//   EXPORT_SRT=1 npx vitest run tests/unit/youtube-apresentacao.test.ts → videos/out/legendas/
describe.runIf(process.env.EXPORT_SRT === "1")("exportar legenda e capítulos", () => {
  it("escreve o .srt e os capítulos", () => {
    const ts = (s: number) => {
      const ms = Math.round(s * 1000);
      const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000), r = ms % 1000;
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(r).padStart(3, "0")}`;
    };
    const srt = CAPTIONS.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(Math.min(c.end + 0.2, CAPTIONS[i + 1]?.start ?? c.end + 0.2))}\n${c.text}\n`).join("\n");
    const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    const caps = CHAPTERS.filter((c) => c.n < CHAPTERS.length).map((c) => `${mmss(c.start)} ${c.title}`).join("\n");
    mkdirSync("videos/out/legendas", { recursive: true });
    writeFileSync("videos/out/legendas/apresentacao-pt-BR.srt", srt);
    writeFileSync("videos/out/legendas/apresentacao-capitulos.txt", caps + "\n");
    console.log(caps);
  });
});
