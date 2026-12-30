// Reels de 18/11/2026 (fundador): texto da tela que faz sentido no mudo, legenda embaixo em frases inteiras e
// visual/estrutura que variam de um dia para o outro.
import { describe, expect, it } from "vitest";
import { phrasesOf, type HeadWord } from "../../videos/src/cinetico/headline";
import { markWords, wrapMarked } from "../../videos/src/cinetico/scenes";
import { LOOKS, lookIndex } from "../../videos/src/cinetico/looks";
import { rotationOf } from "@/lib/content/render";
import { fingerprintOf, structureHits, type Fingerprint } from "@/lib/content/repetition";
import { SAMPLE_SCRIPT } from "@/lib/content/sample";
import type { ReelScript } from "@/lib/content/script";

const words = (text: string): HeadWord[] => text.split(" ").map((t, i) => ({ text: t, at: i * 0.3, key: false }));
const lines = (text: string, enfase: string, max: number) => wrapMarked(markWords(text, enfase), max).map((l) => l.map((x) => x.w).join(" "));

describe("texto da tela (gancho do Reel de 18/11)", () => {
  const text = "Seu texto explica a solução. O cliente fala do problema.";

  it("nenhuma linha junta o fim de uma frase com o começo da próxima", () => {
    for (const max of [12, 16, 20, 22]) {
      for (const l of lines(text, "do problema.", max)) expect(l).not.toMatch(/[.!?]\s+\S/);
    }
  });

  it("linha não termina em artigo ou preposição", () => {
    for (const max of [12, 16, 20]) for (const l of lines(text, "", max).slice(0, -1)) expect(l).not.toMatch(/\s(a|o|do|da|de|que)$/);
  });

  it("a ênfase é marcada dentro da frase inteira, não mostrada sozinha", () => {
    const m = markWords(text, "do problema.");
    expect(m.map((x) => x.w).join(" ")).toBe(text);
    expect(m.filter((x) => x.key).map((x) => x.w)).toEqual(["do", "problema."]);
  });
});

describe("legenda embaixo", () => {
  it("quebra no fim da frase e não deixa palavra fraca no fim", () => {
    const ph = phrasesOf(words("Seu texto explica a solução. Só que o cliente chega falando do problema. Se as duas coisas não se encontram, ele passa direto."));
    const texts = ph.map((p) => p.map((w) => w.text).join(" "));
    expect(texts[0]).toBe("Seu texto explica a solução.");
    for (const t of texts) {
      expect(t).not.toMatch(/[.!?]\s+\S/);
      expect(t).not.toMatch(/\s(a|o|do|da|de|que|e)$/);
    }
  });

  it("sobra curta junta com a frase anterior", () => {
    const texts = phrasesOf(words("Fique com a frase que o cliente já fala em voz alta.")).map((p) => p.map((w) => w.text).join(" "));
    expect(texts.at(-1)).not.toBe("em voz alta.");
  });
});

describe("rodízio diário de visuais", () => {
  it("dias seguidos trocam o visual de todo tipo de cena que tem mais de um", () => {
    const d1 = rotationOf("2026-11-18");
    const d2 = rotationOf("2026-11-19");
    expect(d2 - d1).toBe(1);
    for (const tipo of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) {
      if (LOOKS[tipo].length > 1) expect(lookIndex(tipo, d1, 0)).not.toBe(lookIndex(tipo, d2, 0));
    }
  });

  it("abertura e contraste têm pelo menos três visuais", () => {
    expect(LOOKS.gancho.length).toBeGreaterThanOrEqual(3);
    expect(LOOKS.contraste.length).toBeGreaterThanOrEqual(3);
  });
});

describe("estrutura variada", () => {
  const script = SAMPLE_SCRIPT as ReelScript;
  const fp = (data: string, s: ReelScript = script): Fingerprint => fingerprintOf(s, data, "reel");

  it("reprova a mesma sequência de cenas de um dos três últimos Reels", () => {
    expect(structureHits(script, [fp("2026-11-17")]).length).toBeGreaterThan(0);
  });

  it("reprova a mesma segunda cena do Reel anterior", () => {
    const other = { ...script, cenas: [script.cenas[0], script.cenas[1], ...script.cenas.slice(1)] } as ReelScript;
    const hits = structureHits(other, [fp("2026-11-17")]);
    expect(hits.some((h) => h.includes("segunda cena"))).toBe(true);
  });

  it("ignora carrossel e histórico antigo sem estrutura", () => {
    const old = { ...fp("2026-11-10"), estrutura: undefined };
    expect(structureHits(script, [{ ...fp("2026-11-17"), formato: "carrossel" }, old])).toEqual([]);
  });
});

describe("legenda some quando a tela já mostra a fala", () => {
  it("esconde frase escrita no herói e mostra a que só a voz diz", async () => {
    const { onScreen, screenWords } = await import("../../videos/src/cinetico/headline");
    const scene = { tipo: "passos", titulo: "Como achar a frase dele", passos: ["Converse com cliente", "Anote as palavras exatas", "Marque a dor repetida"], narracao: "", evidencias: [], fontes: [] } as const;
    const screen = screenWords(scene as never);
    expect(onScreen(words("Anote as palavras exatas dele."), screen)).toBe(true);
    expect(onScreen(words("Converse com um cliente."), screen)).toBe(true);
    expect(onScreen(words("Agora escolha com calma."), screen)).toBe(false);
  });
});

describe("startup fictícia do dia", () => {
  it("dias seguidos usam startups diferentes, e o carrossel não repete a do Reel", async () => {
    const { demoFor, DEMO_BUSINESSES } = await import("@/lib/content/brand");
    expect(DEMO_BUSINESSES.length).toBeGreaterThanOrEqual(5);
    expect(demoFor("2026-11-18").name).not.toBe(demoFor("2026-11-19").name);
    expect(demoFor("2026-11-18", 3).name).not.toBe(demoFor("2026-11-18").name);
  });

  it("qualquer startup do rodízio precisa vir identificada como fictícia", async () => {
    const { checkScript } = await import("@/lib/content/checks");
    const base = SAMPLE_SCRIPT as ReelScript;
    const s = { ...base, legenda: { ...base.legenda, corpo: "Exemplo: a rotafix mudou a entrega." } } as ReelScript;
    const plain = JSON.parse(JSON.stringify(s).replace(/fict[íi]ci[ao]s?/gi, "exemplo")) as ReelScript;
    const gate = checkScript({ script: plain, pillar: plain.pilar, history: [], registry: [] }).gates.find((g) => g.id === "demo_identificada");
    expect(gate?.passed).toBe(false);
  });
});
