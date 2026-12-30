import { describe, expect, it } from "vitest";
import { AMBIENT_PHASES, ambientLine, elapsedText } from "@/components/workspace/terminal-ambient";
import { PHASES } from "@/lib/ui/labels";

// Frases de espera do terminal (03/11/2026): explicam a etapa e tranquilizam, sem inventar resultado (D38).
describe("frases de espera do terminal", () => {
  const all = (phase: string | null, simulated = false) =>
    new Set(Array.from({ length: 60 }, (_, tick) => ambientLine({ phase, tick, simulated, startedAt: null, now: 0 })));

  it("toda etapa do fluxo tem frases próprias, alternadas com as gerais", () => {
    for (const phase of PHASES) expect(AMBIENT_PHASES).toContain(phase);
    const research = [...all("research")];
    expect(research.some((l) => /concorrentes/.test(l))).toBe(true);
    expect(research.some((l) => /fechar a aba/.test(l))).toBe(true);
  });

  it("nunca afirma resultado nem traz número: só descreve o trabalho", () => {
    for (const phase of [...AMBIENT_PHASES, null]) {
      for (const l of all(phase)) {
        expect(l).not.toMatch(/\d/);
        expect(l).not.toMatch(/\b(encontrei|terminei|aprovad[oa]|pronto|concluí|publiquei)\b/i);
      }
    }
  });

  it("em simulação, só frases gerais (não há pesquisa nem construção de verdade)", () => {
    const sim = [...all("research", true)];
    expect(sim.some((l) => /concorrentes|web/.test(l))).toBe(false);
    expect(sim.length).toBeGreaterThan(2);
  });

  it("tempo real da etapa a cada quatro trocas", () => {
    const start = "2026-11-03T18:00:00Z";
    const now = new Date("2026-11-03T18:07:30Z").getTime();
    expect(ambientLine({ phase: "building", tick: 3, simulated: false, startedAt: start, now })).toBe("Etapa em andamento há 7 minutos.");
    expect(ambientLine({ phase: "building", tick: 2, simulated: false, startedAt: start, now })).not.toMatch(/minutos/);
    expect(elapsedText(start, new Date("2026-11-03T18:00:20Z").getTime())).toBe("Etapa começou agora há pouco.");
    expect(elapsedText(start, new Date("2026-11-03T18:01:10Z").getTime())).toBe("Etapa em andamento há 1 minuto.");
  });
});
