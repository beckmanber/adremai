import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { composeSiteSpec } from "@/lib/agents/creation/site";
import { estrategiaContract, type EstrategiaT } from "@/lib/agents/creation/contracts/estrategia";
import { marcaContract, type MarcaT } from "@/lib/agents/creation/contracts/marca";
import { siteContract, toDesign } from "@/lib/agents/creation/contracts/site";
import { textosContract, type TextosT } from "@/lib/agents/creation/contracts/textos";
import { buildPackage } from "@/lib/build/package";
import { assess } from "@/lib/compliance/rules";
import { LocalRenderer } from "@/lib/design/local-renderer";
import { renderedGates } from "@/lib/design/render";

// Laboratório do agente de site (D41): gera o design de startups tech FICTÍCIAS, renderiza no Chrome
// local e salva as capturas para revisão do operador. Modo simulado (sem IA): os designs vêm dos
// arquétipos do código. Com IA real, só depois de autorização de gasto.
// Uso: npm run site:lab   (capturas em e2e-output/site-lab/)
const STARTUPS = ["Quórum", "Ledgerly", "Pátio", "Voa"];

describe.skipIf(process.env.SITE_LAB !== "1")("laboratório do agente de site", () => {
  it.each(STARTUPS)("%s: design, critérios e capturas", async (nome) => {
    const base = { companyName: nome, dataClass: "sintetica", decisions: { nome }, deliverables: {}, sources: [], today: new Date().toISOString().slice(0, 10) };
    const e = estrategiaContract.simulated(base, []) as EstrategiaT;
    const m = marcaContract.simulated(base, []) as MarcaT;
    const x = textosContract.simulated(base, []) as TextosT;
    const input = { ...base, deliverables: { marca: m, voz_textos: x } };
    const o = siteContract.simulated(input, []);
    const d = toDesign(o, m);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    const { spec } = composeSiteSpec({ name: nome, estrategia: e, marca: m, textos: x, simulated: true, design: d.design });
    const r = await new LocalRenderer().render(buildPackage(spec, assess(spec), { simulatedContent: true }));
    const out = join(process.cwd(), "e2e-output", "site-lab", nome.normalize("NFD").replace(/[^\w]/g, "").toLowerCase());
    mkdirSync(out, { recursive: true });
    for (const s of r.shots) writeFileSync(join(out, `${s.viewport}${s.page.replace(/\//g, "_")}-${s.part}.png`), Buffer.from(s.png, "base64"));
    writeFileSync(join(out, "medicoes.json"), JSON.stringify(renderedGates(r.metrics), null, 2));
    expect(renderedGates(r.metrics).filter((g) => g.hard && !g.passed)).toEqual([]);
  }, 90_000);
});
