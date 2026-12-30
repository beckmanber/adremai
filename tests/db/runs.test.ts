import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, setBudget, startRun, type Tenant } from "../support/fixtures";

describe("máquina de estados, leases, controles e outbox (AC12, AC13)", () => {
  const db = useTestDb();
  let t: Tenant;
  let mandate: string;

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
    await setBudget(db.pool, t, 1_000_000_000, 100_000_000);
    mandate = await grantAutonomous(db.pool, t);
  });

  const state = async (run: string) => (await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [run])).state;
  const authorize = async (run: string, worker = "worker-1") =>
    (await one<{ a: { allowed: boolean; reason?: string } }>(db.pool,
      "select public.authorize_step($1, $2, $3, 'model.generate') as a", [t.tenantId, run, worker])).a;

  it("transição inválida é recusada", async () => {
    const run = await startRun(db.pool, t, mandate);
    await db.pool.query("select public.finish_run($1, $2, 'worker-1', 'succeeded')", [t.tenantId, run]);
    const err = await pgError(db.pool.query("select public.request_run_control($1, $2, $3, 'resume')", [t.owner, t.tenantId, run]));
    expect(err.message).toContain("invalid_transition");
  });

  it("pausa impede novos passos e retomada volta à fila (AC13)", async () => {
    const run = await startRun(db.pool, t, mandate);
    expect((await authorize(run)).allowed).toBe(true);
    await db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [t.owner, t.tenantId, run]);
    expect(await authorize(run)).toEqual({ allowed: false, reason: "run_not_running:paused" });
    const res = await one<{ r: { status: string } }>(db.pool,
      "select public.reserve_budget($1, $2, 'worker-1', $3, 'm', 'mock', 't', 'USD', 10) as r", [t.tenantId, run, randomUUID()]);
    expect(res.r.status).toBe("denied");
    await db.pool.query("select public.request_run_control($1, $2, $3, 'resume')", [t.owner, t.tenantId, run]);
    expect(await state(run)).toBe("queued");
    const { n } = await one<{ n: number }>(db.pool, "select count(*)::int n from public.outbox_events where payload->>'run_id' = $1", [run]);
    expect(n).toBe(2);
  });

  it("cancelamento: worker em voo finaliza como cancelled, sem sucesso falso", async () => {
    const run = await startRun(db.pool, t, mandate);
    await db.pool.query("select public.request_run_control($1, $2, $3, 'cancel')", [t.owner, t.tenantId, run]);
    expect(await authorize(run)).toEqual({ allowed: false, reason: "run_not_running:cancel_requested" });
    await db.pool.query("select public.finish_run($1, $2, 'worker-1', 'succeeded')", [t.tenantId, run]);
    expect(await state(run)).toBe("cancelled");
  });

  it("worker reiniciado retoma do checkpoint após lease expirar (AC12)", async () => {
    const run = await startRun(db.pool, t, mandate, "research", "worker-A");
    await db.pool.query("select public.save_checkpoint($1, $2, 'worker-A', '{\"step\":3,\"artifact\":\"dossie-v1\"}')", [t.tenantId, run]);
    const busy = await one<{ c: { claimed: boolean } }>(db.pool, "select public.claim_run($1, $2, 'worker-B', 60) as c", [t.tenantId, run]);
    expect(busy.c.claimed).toBe(false);
    await db.pool.query("update public.runs set lease_expires_at = now() - interval '1 second' where id = $1", [run]);
    const claim = await one<{ c: { claimed: boolean; checkpoint: { step: number }; attempt: number } }>(db.pool,
      "select public.claim_run($1, $2, 'worker-B', 60) as c", [t.tenantId, run]);
    expect(claim.c).toMatchObject({ claimed: true, checkpoint: { step: 3 }, attempt: 2 });
    expect((await authorize(run, "worker-A")).reason).toBe("lease_not_held");
    expect((await pgError(db.pool.query("select public.save_checkpoint($1, $2, 'worker-A', '{}')", [t.tenantId, run]))).message).toBe("lease_lost");
  });

  it("transição com versão desatualizada falha (lock otimista)", async () => {
    const run = await startRun(db.pool, t, mandate);
    const { version } = await one<{ version: number }>(db.pool, "select version from public.runs where id = $1", [run]);
    // app_private não é exposto; o backend usa as funções públicas. Aqui validamos o mecanismo diretamente.
    await db.pool.query("select app_private.transition($1, $2, $3, 'paused', 'test')", [t.tenantId, run, version]);
    const err = await pgError(db.pool.query("select app_private.transition($1, $2, $3, 'queued', 'test')", [t.tenantId, run, version]));
    expect(err.message).toBe("version_conflict");
  });

  it("outbox: claim concorrente não entrega o mesmo evento duas vezes", async () => {
    for (let i = 0; i < 5; i++) await startRun(db.pool, t, mandate);
    const claims = await Promise.all(Array.from({ length: 6 }, () => db.pool.query("select id from public.claim_outbox(3, 30)")));
    const ids = claims.flatMap((c) => c.rows.map((r) => r.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) await db.pool.query("select public.mark_outbox_dispatched($1)", [id]);
    const again = await db.pool.query("select id from public.claim_outbox(100, 30)");
    expect(again.rows.filter((r) => ids.includes(r.id))).toEqual([]);
  });

  it("efeito externo: replay não repete, crash no meio exige reconciliação (AC12)", async () => {
    const key = `${t.tenantId}:${t.companyId}:deploy:${randomUUID()}:vercel:prod`;
    const begin = async (worker: string) =>
      (await one<{ d: { decision: string; remote_id?: string } }>(db.pool,
        "select public.begin_external_effect($1, $2, 'deploy', $3, 60) as d", [t.tenantId, key, worker])).d;
    expect((await begin("w1")).decision).toBe("execute");
    expect((await begin("w2")).decision).toBe("busy");
    await db.pool.query("update public.external_effects set lease_expires_at = now() - interval '1 second' where idempotency_key = $1", [key]);
    expect((await begin("w2")).decision).toBe("reconcile");
    await db.pool.query("select public.complete_external_effect($1, $2, 'succeeded', 'dpl_123', '{}')", [t.tenantId, key]);
    expect(await begin("w3")).toMatchObject({ decision: "already_done", remote_id: "dpl_123" });
  });
});
