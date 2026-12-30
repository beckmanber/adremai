import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { PgControlDb } from "@/lib/control/db";
import { requireStep, type StepContext } from "@/lib/control/gate";
import { runCoordinator } from "@/lib/control/coordinator";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, type Tenant } from "../support/fixtures";

describe("coordenador: checkpoint, retomada e controles (AC12, AC13, AC24)", () => {
  const db = useTestDb();
  let t: Tenant;
  let control: PgControlDb;
  let mandate: string;

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
    control = new PgControlDb(db.pool);
    mandate = await grantAutonomous(db.pool, t);
  });

  const enqueue = async (phase = "research") => (await one<{ id: string }>(db.pool,
    "select public.enqueue_run($1, $2, $3, $4, $5, $6) as id", [t.owner, t.tenantId, t.companyId, mandate, phase, randomUUID()])).id;
  const state = async (id: string) => (await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [id])).state;

  it("fase sem implementação falha explicitamente", async () => {
    const run = await enqueue("branding");
    expect(await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "w", phase: "branding" }, {}))
      .toEqual({ kind: "finished", to: "failed" });
  });

  it("worker que cai retoma no passo seguinte ao último checkpoint", async () => {
    const run = await enqueue();
    const executed: number[] = [];
    let crash = true;
    const step = (i: number) => async (ctx: StepContext, s: Record<string, unknown>) => {
      await requireStep(control, ctx, "model.generate");
      if (i === 2 && crash) { crash = false; throw new Error("lease_lost: simulação de queda"); }
      executed.push(i);
      return { ...s, [`p${i}`]: true };
    };
    const handlers = { research: { steps: [step(0), step(1), step(2), step(3)] } };
    const first = await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "A", phase: "research" }, handlers);
    expect(first).toEqual({ kind: "stopped", reason: "lease_lost" });
    await db.pool.query("update public.runs set lease_expires_at = now() - interval '1 second' where id = $1", [run]);
    const second = await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "B", phase: "research" }, handlers);
    expect(second).toEqual({ kind: "finished", to: "succeeded" });
    expect(executed).toEqual([0, 1, 2, 3]);
  });

  it("erro inesperado com a tarefa já pausada: para sem lançar nem marcar falha", async () => {
    const run = await enqueue();
    const handlers = { research: { steps: [async (ctx: StepContext) => {
      await requireStep(control, ctx, "model.generate");
      // Pausa chega no meio do passo e uma chamada posterior falha por isso (ex.: escrita recusada).
      await db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [t.owner, t.tenantId, run]);
      throw new Error("falha qualquer depois da pausa");
    }] } };
    const r = await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "A", phase: "research" }, handlers);
    expect(r).toEqual({ kind: "stopped", reason: "state_changed" });
    expect(await state(run)).toBe("paused");
  });

  it("pausa durante a execução impede o próximo passo", async () => {
    const run = await enqueue();
    const executed: number[] = [];
    const handlers = { research: { steps: [0, 1, 2].map((i) => async (ctx: StepContext, s: Record<string, unknown>) => {
      await requireStep(control, ctx, "model.generate");
      executed.push(i);
      if (i === 0) await db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [t.owner, t.tenantId, run]);
      return s;
    }) } };
    const r = await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "A", phase: "research" }, handlers);
    expect(r).toEqual({ kind: "stopped", reason: "run_not_running:paused" });
    expect(executed).toEqual([0]);
    expect(await state(run)).toBe("paused");
  });
});

describe("coordenador: cancelamento", () => {
  const db = useTestDb();

  it("cancelamento no meio preserva o passo concluído e encerra como cancelled", async () => {
    const t = await createTenant(db.pool, () => db.createUser());
    const control = new PgControlDb(db.pool);
    const mandate = await grantAutonomous(db.pool, t);
    const run = (await one<{ id: string }>(db.pool, "select public.enqueue_run($1, $2, $3, $4, 'research', $5) as id",
      [t.owner, t.tenantId, t.companyId, mandate, randomUUID()])).id;
    const handlers = { research: { steps: [0, 1].map((i) => async (ctx: StepContext, s: Record<string, unknown>) => {
      await requireStep(control, ctx, "model.generate");
      if (i === 0) await db.pool.query("select public.request_run_control($1, $2, $3, 'cancel')", [t.owner, t.tenantId, run]);
      return { ...s, [`p${i}`]: true };
    }) } };
    const r = await runCoordinator(control, { tenantId: t.tenantId, runId: run, workerId: "A", phase: "research" }, handlers);
    expect(r).toEqual({ kind: "stopped", reason: "cancelled" });
    const row = await one<{ state: string; checkpoint: { step: number } }>(db.pool, "select state, checkpoint from public.runs where id = $1", [run]);
    expect(row).toMatchObject({ state: "cancelled", checkpoint: { step: 1 } });
  });
});
