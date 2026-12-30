// Teaser do YouTube (29/11/2026): linha do tempo, proporção de cenas escuras e regras de texto da tela.
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { SCENES, startOf, TOTAL_SECONDS } from "../../videos/src/youtube/timeline";
import { ALL_SCREEN_TEXT, COPY } from "../../videos/src/youtube/copy";
import { textWidth } from "../../videos/src/editorial/motion";
import { ALL_CUES } from "../../videos/src/youtube/audio";

const FORBIDDEN = /\ba Adremai\b|cofundadora|marcax|em breve|em constru|em desenvolvimento|token|claude|anthropic|localhost|\/operacao|⌘|ctrl\+/i;

describe("linha do tempo do teaser", () => {
  it("duração total entre 100 e 115 s", () => {
    expect(TOTAL_SECONDS).toBeGreaterThanOrEqual(100);
    expect(TOTAL_SECONDS).toBeLessThanOrEqual(115);
  });

  it("cenas escuras somam no máximo 25%", () => {
    const dark = SCENES.filter((s) => s.dark).reduce((a, s) => a + s.seconds, 0);
    expect(dark / TOTAL_SECONDS).toBeLessThanOrEqual(0.25);
  });

  it("startOf é contíguo", () => {
    expect(startOf(SCENES[0].id)).toBe(0);
    for (let i = 0; i < SCENES.length - 1; i++) expect(startOf(SCENES[i + 1].id)).toBe(startOf(SCENES[i].id) + SCENES[i].seconds);
  });
});

describe("texto da tela", () => {
  it("fecho é exatamente Seu cofundador de IA", () => {
    expect(COPY.fecho.map((t) => t.lines.join(" "))).toEqual(["Seu cofundador de IA"]);
  });

  it("ênfase está contida no título", () => {
    for (const items of Object.values(COPY)) for (const t of items) if (t.emphasis) expect(t.lines.join(" ")).toContain(t.emphasis);
  });

  it("nenhum texto proibido", () => {
    const all = [...Object.values(COPY).flatMap((items) => items.flatMap((t) => t.lines)), ...ALL_SCREEN_TEXT];
    expect(all.length).toBeGreaterThan(20);
    expect(all.filter((s) => FORBIDDEN.test(s))).toEqual([]);
  });

  it("títulos cabem na largura reservada", () => {
    for (const items of Object.values(COPY)) for (const t of items) for (const l of t.lines) expect(textWidth(l, t.size, false), l).toBeLessThanOrEqual(t.maxW);
  });

  it("todo título cabe em 1600 px", () => {
    for (const items of Object.values(COPY)) for (const t of items) expect(t.maxW).toBeLessThanOrEqual(1600);
  });
});

describe("efeitos sonoros", () => {
  it("todo efeito existe e cai dentro do vídeo", () => {
    expect(ALL_CUES.length).toBeGreaterThan(40);
    for (const c of ALL_CUES) {
      expect(existsSync(`videos/public/sfx/${c.sfx}`), c.sfx).toBe(true);
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at).toBeLessThan(TOTAL_SECONDS);
    }
  });
});

describe("trilha", () => {
  const file = "videos/public/music/youtube-teaser.mp3";
  it.skipIf(!existsSync(file))("trilha cobre a linha do tempo", () => {
    const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
    expect(d).toBeGreaterThanOrEqual(TOTAL_SECONDS - 1);
    expect(d).toBeLessThanOrEqual(TOTAL_SECONDS + 4);
  });
});
