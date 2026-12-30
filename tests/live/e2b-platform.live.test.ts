import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { driveBuildRun } from "@/lib/build/driver";
import { E2BSandboxProvider } from "@/lib/build/sandbox";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, setBudget } from "../support/fixtures";

// Teste REAL e pago: fluxo da PLATAFORMA com a E2B (mandato de construção com teto,
// reserva antes de executar, liquidação pelo tempo usado, build selado e release).
// Só com E2B_LIVE=1 e ADREMAI_E2B_TEMPLATE. Teto do mandato: US$ 0,05 (reserva de 600 s = US$ 0,0276).
const LIVE = process.env.E2B_LIVE === "1" && !!process.env.ADREMAI_E2B_TEMPLATE;

describe.skipIf(!LIVE)("E2B real: fluxo da plataforma", () => {
  const db = useTestDb();
  it("build real com reserva e liquidação de verba", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Real");
    await setBudget(db.pool, t, 100_000, 100_000);
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    const pipe = await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate"] });
    const rt = { sandbox: new E2BSandboxProvider(), target: "hospedagem-simulada:producao" };
    const enqueue = (m: string, phase: string, input: object | null) => one<{ id: string }>(db.pool,
      "select public.enqueue_build_run($1, $2, $3, $4, $5, $6, $7) id", [t.owner, t.tenantId, t.companyId, m, phase, randomUUID(), input]).then((r) => r.id);
    const r1 = await enqueue(pipe, "discovery", { description: "Floricultura de bairro com entrega de buquês e arranjos para eventos." });
    await driveBuildRun(db.pool, t, r1, { workerId: "live-1", runtime: rt });
    const { id: spec } = await one<{ id: string }>(db.pool, "select id from public.build_specs where run_id = $1", [r1]);
    const acc = await one<{ r: { mandate_id: string } }>(db.pool,
      "select public.accept_build_spec($1, $2, $3, true, 'USD', 50000, now() + interval '1 day') r", [t.owner, t.tenantId, spec]);
    const r2 = await enqueue(acc.r.mandate_id, "building", null);
    await driveBuildRun(db.pool, t, r2, { workerId: "live-2", runtime: rt });
    const b = await one<{ status: string; execution: string; release_id: string; iterations: { seconds: number; costMicros: string; node: string; tests: unknown }[]; failure: string | null }>(
      db.pool, "select * from public.builds where run_id = $1", [r2]);
    const ledger = await db.pool.query("select kind, amount_micros, is_simulated, provider from public.usage_ledger where run_id = $1", [r2]);
    const acct = await one<{ reserved_micros: string; spent_micros: string }>(db.pool, "select reserved_micros, spent_micros from public.budget_accounts where mandate_id = $1", [acc.r.mandate_id]);
    process.stderr.write(`E2B_PLATFORM ${JSON.stringify({ build: { status: b.status, execution: b.execution, failure: b.failure, iterations: b.iterations }, ledger: ledger.rows, account: acct })}\n`);
    expect(b).toMatchObject({ status: "aprovado_nos_testes", execution: "e2b" });
    expect(b.release_id).toBeTruthy();
    expect(Number(acct.reserved_micros)).toBe(0);
    expect(Number(acct.spent_micros)).toBe(Number(b.iterations[0].costMicros));
    expect(ledger.rows.some((r) => !r.is_simulated && r.provider === "e2b")).toBe(true);
  }, 700_000);
});
