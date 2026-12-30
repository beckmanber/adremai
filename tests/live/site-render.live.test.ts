import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { simulatedSpec } from "@/lib/build/interpret";
import { buildPackage } from "@/lib/build/package";
import { assess } from "@/lib/compliance/rules";
import { LocalRenderer } from "@/lib/design/local-renderer";
import { renderedGates } from "@/lib/design/render";

// Renderizador LOCAL (D41) com o Chrome da máquina: sobe o runtime do pacote e fotografa, sem rede
// externa e sem IA. Só no laboratório: SITE_RENDER=1 npx vitest run tests/live/site-render.live.test.ts
describe.skipIf(process.env.SITE_RENDER !== "1")("renderizador local (laboratório)", () => {
  it("fotografa home (desktop e celular), contato e privacidade, e mede a página", async () => {
    const design = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/design-exemplo.json"), "utf8"));
    const spec = { ...simulatedSpec("Atas automáticas de reunião para times de engenharia.", { name: "Quórum" }), design };
    const r = await new LocalRenderer().render(buildPackage(spec, assess(spec), { simulatedContent: true }));
    expect(r.shots.length).toBeGreaterThanOrEqual(5);
    expect(new Set(r.shots.map((s) => `${s.page}|${s.viewport}`))).toEqual(new Set(["/|desktop", "/|celular", "/contato|desktop", "/privacidade|desktop"]));
    for (const s of r.shots) expect(Buffer.from(s.png, "base64").subarray(1, 4).toString()).toBe("PNG");
    const gates = renderedGates(r.metrics);
    console.log(JSON.stringify(gates.map((g) => `${g.id}:${g.passed ? "ok" : g.detail}`)));
    expect(gates.filter((g) => g.hard && !g.passed).map((g) => g.id)).toEqual([]);
  }, 60_000);

  it("recusa rodar em produção", () => {
    const prev = process.env.NODE_ENV;
    (process.env as Record<string, string>).NODE_ENV = "production";
    try { expect(() => new LocalRenderer()).toThrow(/laboratório/); } finally { (process.env as Record<string, string>).NODE_ENV = prev ?? "test"; }
  });
});
