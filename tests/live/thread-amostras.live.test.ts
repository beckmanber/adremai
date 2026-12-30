import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { defaultGateway } from "@/lib/ai/providers";
import { withBrandRun } from "@/lib/content/brand-run";
import { THREAD_WRITER_VERSION, writeThread } from "@/lib/content/threads";
import { PgControlDb } from "@/lib/control/db";
import { getPool } from "@/lib/server/db";

// Amostras reais do redator de threads (teste cego, 12/11/2026). Só com THREAD_LIVE=1 e THREAD_OUT=<arquivo>: chama o modelo
// real com a verba da marca (withBrandRun). Nada é publicado.
const on = process.env.THREAD_LIVE === "1" && !!process.env.THREAD_OUT;

describe.runIf(on)("amostras reais do redator de threads", () => {
  it("gera e registra", { timeout: 900_000 }, async () => {
    const pool = getPool();
    const gw = defaultGateway({ ...process.env, ADREMAI_PROVIDER_MODE: "real" });
    const recent: string[] = [];
    const out: unknown[] = [];
    let cost = 0n;
    for (let i = 0; i < 10; i++) {
      const run = await withBrandRun(pool, "eval-thread-amostras", `eval-thread:${i}`, async (ctx) => {
        const g = await writeThread({ ...gw, db: new PgControlDb(pool) }, ctx, recent, i % 2 ? "19h" : "08h", i);
        return { value: g, ok: g.draft !== null };
      });
      if (run.status !== "ok") throw new Error(`sem execução da marca: ${run.status}`);
      const g = run.value;
      cost += g.costMicros;
      if (g.draft) recent.push(g.draft.tema);
      out.push({ i, versao: THREAD_WRITER_VERSION, draft: g.draft, problemas: g.problems, chamadas: g.calls, custo_micros: g.costMicros.toString() });
    }
    await writeFile(process.env.THREAD_OUT!, JSON.stringify({ custo_micros: cost.toString(), amostras: out }, null, 1));
    expect(out).toHaveLength(10);
  });
});
