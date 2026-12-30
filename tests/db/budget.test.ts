import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, setBudget, startRun, type Tenant } from "../support/fixtures";

type Res = { status: string; reservation_id?: string; reason?: string; scope?: string; replayed?: boolean };

// AC11 / AC18 — reservas atômicas, tetos agregados e ledger reconciliável.
describe("AC11 reservas de orçamento", () => {
  const db = useTestDb();
  let t: Tenant;

  const reserve = async (run: string, amount: number, key = randomUUID(), worker = "worker-1") =>
    (await one<{ r: Res }>(db.pool,
      "select public.reserve_budget($1, $2, $3, $4, 'model', 'mock-model', 'tariff-2026-10', 'USD', $5) as r",
      [t.tenantId, run, worker, key, amount])).r;
  const account = (scope: string, id?: string) => one<{ cap_micros: string; reserved_micros: string; spent_micros: string }>(db.pool,
    scope === "mandate" ? "select * from public.budget_accounts where mandate_id = $1" : "select * from public.budget_accounts where scope = 'tenant' and tenant_id = $1",
    [id ?? t.tenantId]);

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
  });

  it("sem teto configurado, o consumo real é negado", async () => {
    const mandate = await grantAutonomous(db.pool, t);
    const run = await startRun(db.pool, t, mandate);
    expect(await reserve(run, 1000)).toMatchObject({ status: "denied", reason: "budget_not_configured" });
    await setBudget(db.pool, t, 1_000_000_000, 5_000_000);
  });

  it("40 reservas concorrentes nunca ultrapassam o teto do mandato", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 1_000_000 });
    const runs = await Promise.all(Array.from({ length: 4 }, (_, i) => startRun(db.pool, t, mandate, "research", `w${i}`)));
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) =>
      one<{ r: Res }>(db.pool, "select public.reserve_budget($1, $2, $3, $4, 'model', 'mock', 't', 'USD', 100000) as r",
        [t.tenantId, runs[i % 4], `w${i % 4}`, randomUUID()]).then((x) => x.r).catch((e: Error) => ({ status: "error", reason: e.message }))));
    const reserved = results.filter((r) => r.status === "reserved").length;
    expect(reserved).toBe(10);
    expect(results.every((r) => ["reserved", "budget_blocked", "denied"].includes(r.status))).toBe(true);
    const acc = await account("mandate", mandate);
    expect(Number(acc.reserved_micros)).toBe(1_000_000);
    expect(Number(acc.reserved_micros) + Number(acc.spent_micros)).toBeLessThanOrEqual(Number(acc.cap_micros));
  });

  it("falta de saldo coloca a execução em budget_blocked", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 500 });
    const run = await startRun(db.pool, t, mandate);
    expect(await reserve(run, 501)).toMatchObject({ status: "budget_blocked", scope: "mandate" });
    const { state } = await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [run]);
    expect(state).toBe("budget_blocked");
    expect(await reserve(run, 1)).toMatchObject({ status: "denied", reason: "run_not_running" });
  });

  it("o teto do tenant também limita mandatos individualmente folgados", async () => {
    const t2 = await createTenant(db.pool, () => db.createUser(), "T2");
    await setBudget(db.pool, t2, 1_000_000_000, 1000);
    const mandate = await grantAutonomous(db.pool, t2, { capMicros: 1_000_000 });
    const run = await startRun(db.pool, t2, mandate);
    const r = await one<{ r: Res }>(db.pool, "select public.reserve_budget($1, $2, 'worker-1', 'k', 'm', 'mock', 't', 'USD', 1001) as r", [t2.tenantId, run]);
    expect(r.r).toMatchObject({ status: "budget_blocked", scope: "tenant" });
  });

  it("reserva repetida com a mesma chave não consome duas vezes", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 10_000 });
    const run = await startRun(db.pool, t, mandate);
    const key = randomUUID();
    const r1 = await reserve(run, 4000, key);
    const r2 = await reserve(run, 4000, key);
    expect(r2).toMatchObject({ status: "reserved", replayed: true, reservation_id: r1.reservation_id });
    expect(Number((await account("mandate", mandate)).reserved_micros)).toBe(4000);
  });

  it("liquidação usa o valor real e libera a sobra; estado desconhecido mantém a reserva", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 10_000 });
    const run = await startRun(db.pool, t, mandate);
    const a = await reserve(run, 3000);
    await db.pool.query("select public.settle_reservation($1, $2, 1200, '{\"input_tokens\":100}')", [t.tenantId, a.reservation_id]);
    let acc = await account("mandate", mandate);
    expect([Number(acc.reserved_micros), Number(acc.spent_micros)]).toEqual([0, 1200]);

    const b = await reserve(run, 5000);
    await db.pool.query("select public.mark_reservation_unknown($1, $2, '{\"timeout\":true}')", [t.tenantId, b.reservation_id]);
    acc = await account("mandate", mandate);
    expect(Number(acc.reserved_micros)).toBe(5000);
    expect((await pgError(db.pool.query("select public.release_reservation($1, $2, 'x')", [t.tenantId, b.reservation_id]))).message)
      .toContain("reservation_not_held");
    // Liquidação replay-safe.
    await db.pool.query("select public.settle_reservation($1, $2, 5000, '{}')", [t.tenantId, b.reservation_id]);
    const again = await one<{ s: { replayed: boolean } }>(db.pool, "select public.settle_reservation($1, $2, 5000, '{}') as s", [t.tenantId, b.reservation_id]);
    expect(again.s.replayed).toBe(true);
    acc = await account("mandate", mandate);
    expect([Number(acc.reserved_micros), Number(acc.spent_micros)]).toEqual([0, 6200]);
  });

  it("nova execução no mesmo mandato não renova verba", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 1000 });
    const run1 = await startRun(db.pool, t, mandate);
    const r = await reserve(run1, 1000);
    await db.pool.query("select public.settle_reservation($1, $2, 1000, '{}')", [t.tenantId, r.reservation_id]);
    const run2 = await startRun(db.pool, t, mandate);
    expect(await reserve(run2, 1)).toMatchObject({ status: "budget_blocked" });
  });

  it("uso simulado é registrado sem tocar saldo real (AC18)", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 1000 });
    const run = await startRun(db.pool, t, mandate);
    const before = await account("tenant");
    await db.pool.query("select public.record_simulated_usage($1, $2, 'mock-model', '{\"output_tokens\":50}')", [t.tenantId, run]);
    const after = await account("tenant");
    expect(after).toEqual(before);
    const { n } = await one<{ n: number }>(db.pool,
      "select count(*)::int n from public.usage_ledger where run_id = $1 and is_simulated and kind = 'simulated_usage' and amount_micros = 0", [run]);
    expect(n).toBe(1);
  });

  it("ledger é append-only", async () => {
    expect((await pgError(db.pool.query("update public.usage_ledger set amount_micros = 0"))).message).toContain("append_only");
    expect((await pgError(db.pool.query("delete from public.usage_ledger"))).message).toContain("append_only");
  });

  it("ledger reconcilia com os saldos das contas", async () => {
    const { ok } = await one<{ ok: boolean }>(db.pool, `
      with spent as (
        select l.account_id, sum(r.actual_micros) s from public.reservations r
        join public.reservation_lines l on l.reservation_id = r.id where r.status = 'settled' group by 1),
      held as (
        select l.account_id, sum(r.amount_micros) h from public.reservations r
        join public.reservation_lines l on l.reservation_id = r.id where r.status in ('held','effect_unknown') group by 1)
      select bool_and(coalesce(s.s,0) = a.spent_micros and coalesce(h.h,0) = a.reserved_micros) ok
      from public.budget_accounts a left join spent s on s.account_id = a.id left join held h on h.account_id = a.id`);
    expect(ok).toBe(true);
  });

  it("kill switch do tenant nega novas reservas", async () => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros: 1000 });
    const run = await startRun(db.pool, t, mandate);
    await db.pool.query("insert into public.kill_switches (scope, tenant_id, reason) values ('tenant', $1, 'teste')", [t.tenantId]);
    expect(await reserve(run, 1)).toMatchObject({ status: "denied", reason: "kill_switch_active" });
    await db.pool.query("update public.kill_switches set active = false where tenant_id = $1", [t.tenantId]);
  });
});
