import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, setBudget, startRun, type Tenant } from "../support/fixtures";

const enqueue = (db: ReturnType<typeof useTestDb>, t: Tenant, actor: string, mandate: string, phase = "building") =>
  db.pool.query("select public.enqueue_run($1, $2, $3, $4, $5, $6)", [actor, t.tenantId, t.companyId, mandate, phase, randomUUID()]);

// AC04 — sem plano aprovado nem mandato autônomo válido, nada é construído.
describe("AC04 mandatos e plano aprovado", () => {
  const db = useTestDb();
  let t: Tenant;

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
    await setBudget(db.pool, t, 100_000_000, 50_000_000);
  });

  it("não existe execução sem mandato", async () => {
    const err = await pgError(enqueue(db, t, t.owner, randomUUID()));
    expect(err.message).toBe("mandate_invalid");
    const { n } = await one<{ n: number }>(db.pool, "select count(*)::int n from public.runs where tenant_id = $1", [t.tenantId]);
    expect(n).toBe(0);
  });

  it("mandato de plano exige plano aprovado pelo owner", async () => {
    const { create_plan: plan } = await one<{ create_plan: string }>(db.pool,
      "select public.create_plan($1, $2, $3, '{\"oferta\":\"x\"}')", [t.owner, t.tenantId, t.companyId]);
    const scope = JSON.stringify({ phases: ["building"], tools: ["sandbox.exec"] });
    const grant = () => db.pool.query(
      "select public.grant_mandate($1, $2, $3, 'plano_aprovado', $4, $5, 'USD', 1000000, now() + interval '1 hour')",
      [t.owner, t.tenantId, t.companyId, plan, scope]);
    expect((await pgError(grant())).message).toBe("plan_not_approved");

    const member = await db.createUser();
    await db.pool.query("insert into public.memberships values ($1, $2, 'member')", [t.tenantId, member]);
    expect((await pgError(db.pool.query("select public.approve_plan($1, $2, $3)", [member, t.tenantId, plan]))).message).toBe("forbidden");

    await db.pool.query("select public.approve_plan($1, $2, $3)", [t.owner, t.tenantId, plan]);
    const { rows } = await grant();
    expect(rows[0].grant_mandate).toBeTruthy();
  });

  it("member não concede mandato", async () => {
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships values ($1, $2, 'member')", [t.tenantId, member]);
    const err = await pgError(db.pool.query(
      "select public.grant_mandate($1, $2, $3, 'autonomo', null, '{\"phases\":[\"building\"],\"tools\":[]}', 'USD', 1, now() + interval '1 hour')",
      [member, t.tenantId, t.companyId]));
    expect(err.message).toBe("forbidden");
  });

  it("modo dado: mandato autônomo autoriza fases internas até a prévia, não o deploy", async () => {
    const mandate = await grantAutonomous(db.pool, t, {
      phases: ["discovery", "research", "naming", "branding", "copy", "building", "reviewing"],
    });
    await expect(enqueue(db, t, t.owner, mandate, "building")).resolves.toBeTruthy();
    expect((await pgError(enqueue(db, t, t.owner, mandate, "deploying"))).message).toBe("phase_out_of_scope");
    expect((await pgError(enqueue(db, t, t.owner, mandate, "ads"))).message).toBe("phase_out_of_scope");
  });

  it("enqueue é idempotente pela chave de negócio", async () => {
    const mandate = await grantAutonomous(db.pool, t);
    const key = randomUUID();
    const q = "select public.enqueue_run($1, $2, $3, $4, 'research', $5) as id";
    const r1 = await one<{ id: string }>(db.pool, q, [t.owner, t.tenantId, t.companyId, mandate, key]);
    const r2 = await one<{ id: string }>(db.pool, q, [t.owner, t.tenantId, t.companyId, mandate, key]);
    expect(r1.id).toBe(r2.id);
    const { n } = await one<{ n: number }>(db.pool, "select count(*)::int n from public.outbox_events where payload->>'run_id' = $1", [r1.id]);
    expect(n).toBe(1);
  });

  it("mandato revogado ou expirado bloqueia o próximo passo de uma execução em andamento", async () => {
    const mandate = await grantAutonomous(db.pool, t);
    const run = await startRun(db.pool, t, mandate);
    const authorize = () => one<{ a: { allowed: boolean; reason?: string } }>(db.pool,
      "select public.authorize_step($1, $2, 'worker-1', 'model.generate') as a", [t.tenantId, run]);
    expect((await authorize()).a.allowed).toBe(true);
    await db.pool.query("select public.revoke_mandate($1, $2, $3)", [t.owner, t.tenantId, mandate]);
    expect((await authorize()).a).toEqual({ allowed: false, reason: "mandate_revoked" });
    expect((await pgError(enqueue(db, t, t.owner, mandate, "research"))).message).toBe("mandate_invalid");

    const m2 = await grantAutonomous(db.pool, t, { validSeconds: 2 });
    const run2 = await startRun(db.pool, t, m2);
    await db.pool.query("update public.mandates set valid_until = now() - interval '1 second' where id = $1", [m2]);
    const r = await one<{ a: { reason: string } }>(db.pool, "select public.authorize_step($1, $2, 'worker-1', 'model.generate') as a", [t.tenantId, run2]);
    expect(r.a.reason).toBe("mandate_expired");
  });

  it("remover o owner que concedeu o mandato bloqueia ações pendentes", async () => {
    const t2 = await createTenant(db.pool, () => db.createUser(), "T2");
    const second = await db.createUser();
    await db.pool.query("insert into public.memberships values ($1, $2, 'owner')", [t2.tenantId, second]);
    const mandate = await grantAutonomous(db.pool, t2);
    const run = await startRun(db.pool, t2, mandate);
    await db.pool.query("delete from public.memberships where tenant_id = $1 and user_id = $2", [t2.tenantId, t2.owner]);
    const r = await one<{ a: { reason: string } }>(db.pool, "select public.authorize_step($1, $2, 'worker-1', 'model.generate') as a", [t2.tenantId, run]);
    expect(r.a.reason).toBe("grantor_no_longer_owner");
  });

  it("ferramenta fora do mandato é negada e auditada (AC14)", async () => {
    const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
    const run = await startRun(db.pool, t, mandate);
    const r = await one<{ a: { allowed: boolean; reason: string } }>(db.pool,
      "select public.authorize_step($1, $2, 'worker-1', 'github.push') as a", [t.tenantId, run]);
    expect(r.a).toEqual({ allowed: false, reason: "tool_not_allowed" });
    const audit = await one<{ n: number }>(db.pool,
      "select count(*)::int n from public.audit_events where tenant_id = $1 and action = 'step.authorize' and outcome = 'denied' and detail->>'tool' = 'github.push'",
      [t.tenantId]);
    expect(audit.n).toBe(1);
  });
});
