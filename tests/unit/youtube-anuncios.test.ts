// Vídeo concept "anúncios: você aprova, ele cuida do resto" (29/11/2026): linha do tempo, escuro, textos e marcas de terceiros.
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { SCENES, startOf, TOTAL_SECONDS } from "../../videos/src/youtube/anuncios/timeline";
import { ALL_SCREEN_TEXT, COPY } from "../../videos/src/youtube/anuncios/copy";
import { ALL_CUES } from "../../videos/src/youtube/anuncios/audio";
import { textWidth } from "../../videos/src/editorial/motion";

const FORBIDDEN = /\ba Adremai\b|cofundadora|marcax|em breve|em constru|em desenvolvimento|token|claude|anthropic|localhost|\/operacao|⌘|R\$|lucro|garant/i;
// Nenhuma ferramenta real (o vídeo usa só ícones genéricos por função).
const BRANDS = /notion|slack|trello|asana|hubspot|mailchimp|canva|figma|wix|webflow|shopify|wordpress|hootsuite|buffer|zapier|google|stripe|semrush|airtable|monday|clickup|framer|squarespace|rd station|pipedrive|chatgpt|openai|meta business|calendly/i;

describe("linha do tempo", () => {
  it("duração total entre 80 e 110 s", () => {
    expect(TOTAL_SECONDS).toBeGreaterThanOrEqual(80);
    expect(TOTAL_SECONDS).toBeLessThanOrEqual(110);
  });
  it("escuro entre 20% e 26%, como no teaser", () => {
    const r = SCENES.filter((s) => s.dark).reduce((a, s) => a + s.seconds, 0) / TOTAL_SECONDS;
    expect(r).toBeGreaterThanOrEqual(0.2);
    expect(r).toBeLessThanOrEqual(0.29);
  });
  it("abre e fecha no escuro", () => {
    expect(SCENES[0].dark).toBe(true);
    expect(SCENES[SCENES.length - 1].dark).toBe(true);
  });
  it("startOf é contíguo", () => {
    for (let i = 0; i < SCENES.length - 1; i++) expect(startOf(SCENES[i + 1].id)).toBe(startOf(SCENES[i].id) + SCENES[i].seconds);
  });
});

describe("texto da tela", () => {
  const all = () => [...Object.values(COPY).flatMap((items) => items.flatMap((t) => t.lines)), ...ALL_SCREEN_TEXT];
  it("fecho é exatamente Seu cofundador de IA", () => {
    expect(COPY.fecho.map((t) => t.lines.join(" "))).toEqual(["Seu cofundador de IA"]);
  });
  it("fala de anúncios e de aprovação do gasto", () => {
    const text = all().join(" ").toLowerCase();
    for (const d of ["anúncio", "aprovar", "teto aprovado", "cuida do resto"]) expect(text).toContain(d);
  });
  it("ênfase está contida no título", () => {
    for (const items of Object.values(COPY)) for (const t of items) if (t.emphasis) expect(t.lines.join(" ")).toContain(t.emphasis);
  });
  it("nenhum texto proibido", () => {
    expect(all().filter((s) => FORBIDDEN.test(s))).toEqual([]);
  });
  it("mostra sem explicar: nada de SaaS, serviço ou agência", () => {
    expect(all().filter((s) => /saas|servi[çc]o|ag[êe]ncia|as a service|as a software|R\$/i.test(s))).toEqual([]);
  });
  it("nenhuma marca de ferramenta real", () => {
    expect(all().filter((s) => BRANDS.test(s))).toEqual([]);
  });
  it("títulos cabem na largura reservada", () => {
    for (const items of Object.values(COPY)) for (const t of items) {
      expect(t.maxW).toBeLessThanOrEqual(1600);
      for (const l of t.lines) expect(textWidth(l, t.size, false), l).toBeLessThanOrEqual(t.maxW);
    }
  });
});

describe("som", () => {
  it("todo efeito existe e cai dentro do vídeo", () => {
    expect(ALL_CUES.length).toBeGreaterThan(30);
    for (const c of ALL_CUES) {
      expect(existsSync(`videos/public/sfx/${c.sfx}`), c.sfx).toBe(true);
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at).toBeLessThan(TOTAL_SECONDS);
    }
  });
  const file = "videos/public/music/youtube-anuncios.mp3";
  it.skipIf(!existsSync(file))("trilha cobre a linha do tempo", () => {
    const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString().trim());
    expect(d).toBeGreaterThanOrEqual(TOTAL_SECONDS - 1);
    expect(d).toBeLessThanOrEqual(TOTAL_SECONDS + 4);
  });
});
