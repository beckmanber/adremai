import { describe, expect, it, beforeAll } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, setBudget, startRun, type Tenant } from "../support/fixtures";

// AC01 — usuários A e B só acessam o próprio workspace.
describe("AC01 isolamento entre tenants", () => {
  const db = useTestDb();
  let a: Tenant;
  let b: Tenant;
  let runA: string;

  beforeAll(async () => {
    a = await createTenant(db.pool, () => db.createUser(), "A");
    b = await createTenant(db.pool, () => db.createUser(), "B");
    await setBudget(db.pool, a, 100_000_000, 50_000_000);
    const mandateA = await grantAutonomous(db.pool, a);
    runA = await startRun(db.pool, a, mandateA);
    await db.pool.query("select public.request_approval($1, $2, 'agent', 'publish_release', $3, 'preview', 'v1', null, null, 'p1', '{}')",
      [a.tenantId, a.companyId, "a".repeat(64)]);
    await db.pool.query("insert into storage.objects (bucket_id, name) values ('artifacts', $1), ('artifacts', $2)",
      [`${a.tenantId}/${a.companyId}/brief.json`, `${b.tenantId}/${b.companyId}/brief.json`]);
  });

  const tables = ["workspaces", "memberships", "companies", "mandates", "runs", "run_events", "approvals", "usage_ledger", "budget_accounts"];

  it.each(tables)("B não lê linhas de A em %s", async (table) => {
    const rows = await db.asUser(b.owner, async (c) => (await c.query(`select * from public.${table}`)).rows);
    const tenantKey = table === "workspaces" ? "id" : "tenant_id";
    expect(rows.every((r) => r[tenantKey] === b.tenantId)).toBe(true);
  });

  it("A lê os próprios dados", async () => {
    const runs = await db.asUser(a.owner, async (c) => (await c.query("select id from public.runs")).rows);
    expect(runs.map((r) => r.id)).toEqual([runA]);
    const events = await db.asUser(a.owner, async (c) => (await c.query("select count(*)::int as n from public.run_events")).rows[0].n);
    expect(events).toBeGreaterThan(0);
  });

  it("filtrar explicitamente pelo tenant alheio não retorna nada", async () => {
    const rows = await db.asUser(b.owner, async (c) =>
      (await c.query("select * from public.runs where tenant_id = $1", [a.tenantId])).rows);
    expect(rows).toEqual([]);
  });

  it("anon não lê nada", async () => {
    const c = await db.pool.connect();
    try {
      await c.query("begin; set local role anon");
      const err = await pgError(c.query("select * from public.workspaces"));
      expect(err.code).toBe("42501");
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("cliente autenticado não escreve diretamente nas tabelas", async () => {
    const err = await pgError(db.asUser(b.owner, (c) =>
      c.query("insert into public.companies (tenant_id, working_name, stage, entry_mode, created_by) values ($1, 'x', 'sem_ideia', 'dado', $2)",
        [a.tenantId, b.owner])));
    expect(err.code).toBe("42501");
    const upd = await pgError(db.asUser(a.owner, (c) => c.query("update public.runs set state = 'succeeded'")));
    expect(upd.code).toBe("42501");
  });

  it("cliente autenticado não executa funções de controle (gasto, aprovação, mandato)", async () => {
    for (const sql of [
      "select public.grant_mandate($1, $2, $3, 'autonomo', null, '{\"phases\":[],\"tools\":[]}', 'USD', 1, now() + interval '1 hour')",
      "select public.decide_approval($1, $2, $3, 'approved')",
    ]) {
      const err = await pgError(db.asUser(b.owner, (c) => c.query(sql, [b.owner, a.tenantId, a.companyId])));
      expect(err.code).toBe("42501");
    }
    const err = await pgError(db.asUser(a.owner, (c) =>
      c.query("select public.reserve_budget($1, $2, 'w', 'k', 'p', 'mock', 't1', 'USD', 1)", [a.tenantId, runA])));
    expect(err.code).toBe("42501");
  });

  it("função de servidor recusa ator que não é membro do tenant informado", async () => {
    const err = await pgError(db.pool.query("select public.create_company($1, $2, 'Intrusa', 'sem_ideia', 'dado')", [b.owner, a.tenantId]));
    expect(err.message).toBe("forbidden");
    const run = await pgError(db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [b.owner, a.tenantId, runA]));
    expect(run.message).toBe("forbidden");
  });

  it("chave composta impede vincular empresa de outro tenant", async () => {
    const err = await pgError(db.pool.query(
      "insert into public.plans (tenant_id, company_id, version, content) values ($1, $2, 1, '{}')", [b.tenantId, a.companyId]));
    expect(err.code).toBe("23503");
  });

  it("storage: B só enxerga objetos com prefixo do próprio tenant", async () => {
    const names = await db.asUser(b.owner, async (c) => (await c.query("select name from storage.objects")).rows.map((r) => r.name));
    expect(names).toEqual([`${b.tenantId}/${b.companyId}/brief.json`]);
  });

  it("efeitos externos: mesma chave em tenants diferentes não se cruzam", async () => {
    await db.pool.query("select public.begin_external_effect($1, 'k-shared', 'deploy', 'w', 60)", [a.tenantId]);
    await db.pool.query("select public.complete_external_effect($1, 'k-shared', 'succeeded', 'dpl_A', '{}')", [a.tenantId]);
    const bBegin = await one<{ d: { decision: string; remote_id?: string } }>(db.pool,
      "select public.begin_external_effect($1, 'k-shared', 'deploy', 'w', 60) as d", [b.tenantId]);
    expect(bBegin.d).toEqual({ decision: "execute" });
    const err = await pgError(db.pool.query("select public.complete_external_effect($1, 'k-inexistente', 'succeeded', 'x', '{}')", [b.tenantId]));
    expect(err.message).toBe("effect_not_found");
  });

  it("membership removida perde acesso imediatamente", async () => {
    const viewer = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [a.tenantId, viewer]);
    const before = await db.asUser(viewer, async (c) => (await c.query("select count(*)::int n from public.companies")).rows[0].n);
    expect(before).toBe(1);
    await db.pool.query("delete from public.memberships where user_id = $1", [viewer]);
    const after = await db.asUser(viewer, async (c) => (await c.query("select count(*)::int n from public.companies")).rows[0].n);
    expect(after).toBe(0);
  });
});
