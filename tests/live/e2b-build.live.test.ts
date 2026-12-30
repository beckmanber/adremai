import { describe, expect, it } from "vitest";
import { assess } from "@/lib/compliance/rules";
import { executePackage } from "@/lib/build/executor";
import { simulatedSpec } from "@/lib/build/interpret";
import { buildPackage, validatePackage } from "@/lib/build/package";
import { E2BSandboxProvider } from "@/lib/build/sandbox";

// Teste REAL e pago (créditos E2B): executa um pacote T1 na E2B (testes, servidor e as
// verificações de conformidade) e confere a prévia privada (token de tráfego). Só roda com
// E2B_LIVE=1 e ADREMAI_E2B_TEMPLATE (template Node 24). Custo máximo: timeout de 600 s
// (build) + 120 s (prévia) × US$ 0,000046/s ≈ US$ 0,034.
const LIVE = process.env.E2B_LIVE === "1" && !!process.env.ADREMAI_E2B_TEMPLATE;

describe.skipIf(!LIVE)("E2B real: construção do T1", () => {
  it("pacote passa nos testes e nas verificações dentro da sandbox; sandbox encerrada", async () => {
    const spec = simulatedSpec("Floricultura de bairro com entrega de buquês. Arranjos para eventos.", { name: "Flor de Lis" });
    const files = buildPackage(spec, assess(spec), { simulatedContent: true });
    expect(validatePackage(files, { productType: "T1" })).toEqual([]);
    const provider = new E2BSandboxProvider();
    const report = await executePackage(provider, files, { tenantId: "live", runId: `live-${Date.now()}`, timeoutMs: 600_000 });
    process.stderr.write(`E2B_BUILD_REPORT ${JSON.stringify({ ...report, steps: report.steps.map((s) => ({ ...s, output: s.output.slice(-400) })) })}\n`);
    expect(report.node).toMatch(/^v2[4-9]/);
    expect(report.tests?.failed).toBe(0);
    expect(report.verify?.passed).toBe(true);
    expect(report.passed).toBe(true);
  }, 700_000);

  it("prévia privada: sem o token a URL recusa; com o token responde", async () => {
    const spec = simulatedSpec("Floricultura de bairro com entrega de buquês.", { name: "Flor de Lis" });
    const files = buildPackage(spec, assess(spec), { simulatedContent: true });
    const session = await new E2BSandboxProvider().create({ tenantId: "live", runId: `live-prev-${Date.now()}`, timeoutMs: 120_000, allowOut: [] });
    try {
      await session.write(files, "/home/user/app");
      await session.startBackground("node server.mjs", { cwd: "/home/user/app", env: { PORT: "3000", DATA_DIR: "/home/user/app/data" } });
      await new Promise((r) => setTimeout(r, 3000));
      const url = `https://${session.host(3000)}/healthz`;
      const without = await fetch(url);
      const withToken = await fetch(url, { headers: { "e2b-traffic-access-token": session.trafficToken() ?? "" } });
      process.stderr.write(`E2B_PREVIEW ${JSON.stringify({ without: without.status, withToken: withToken.status })}\n`);
      expect(without.status).toBe(403);
      expect(withToken.status).toBe(200);
    } finally {
      await session.kill();
    }
  }, 180_000);
});
