import { beforeAll, describe, expect, it } from "vitest";
import { canAfford, generate, BudgetBlockedError, type GatewayDeps } from "@/lib/ai/gateway";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import type { ModelProvider, ModelRequest } from "@/lib/ai/types";
import { TariffBook, UnknownTariffError } from "@/lib/billing/tariffs";
import { PgControlDb } from "@/lib/control/db";
import { StepDeniedError } from "@/lib/control/gate";
import { ClassifiedError } from "@/lib/retry";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, setBudget, startRun, type Tenant } from "../support/fixtures";

const tariffs = new TariffBook([{
  version: "test-2026-10", provider: "fake", model: "m1", currency: "USD",
  inputPerMTok: 1_000_000n, cachedInputPerMTok: 100_000n, outputPerMTok: 5_000_000n,
}]);

const req = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  stepKey: "pesquisa-1", purpose: "pesquisa", model: { provider: "fake", model: "m1" },
  system: "s", prompt: "p", maxOutputTokens: 2000, inputTokensEstimate: 8000, ...over,
});

class ScriptedProvider implements ModelProvider {
  readonly id = "fake";
  calls = 0;
  constructor(private readonly script: ("ok" | "transient" | "unknown" | "rejected")[]) {}
  async generate() {
    const step = this.script[Math.min(this.calls++, this.script.length - 1)];
    if (step === "transient") throw new ClassifiedError("429", "transient");
    if (step === "unknown") throw new ClassifiedError("timeout", "unknown_effect");
    if (step === "rejected") throw new ClassifiedError("401 api key not scoped to a workspace", "rejected");
    return { text: "ok", toolCalls: [], usage: { inputTokens: 8000, cachedInputTokens: 0, outputTokens: 2000 } };
  }
}

describe("gateway de modelos (AC11, AC15, AC18)", () => {
  const db = useTestDb();
  let t: Tenant;
  let deps: (p: ModelProvider, mode?: "mock" | "real") => GatewayDeps;

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
    await setBudget(db.pool, t, 1_000_000_000, 1_000_000_000);
    const control = new PgControlDb(db.pool);
    deps = (p, mode = "real") => ({
      db: control, mode, providers: { fake: p }, mock: new MockModelProvider(), tariffs,
      retry: { sleep: async () => {}, random: () => 0.5 },
    });
  });

  const ctxFor = async (capMicros = 10_000_000) => {
    const mandate = await grantAutonomous(db.pool, t, { capMicros });
    const runId = await startRun(db.pool, t, mandate);
    return { tenantId: t.tenantId, runId, workerId: "worker-1" };
  };
  const ledger = (runId: string) => db.pool.query(
    "select kind, amount_micros::text, is_simulated from public.usage_ledger where run_id = $1 order by id", [runId]).then((r) => r.rows);

  it("modo mock registra uso simulado e nenhum gasto real", async () => {
    const ctx = await ctxFor();
    const r = await generate(deps(new ScriptedProvider(["ok"]), "mock"), ctx, req());
    expect(r.simulated).toBe(true);
    expect(await ledger(ctx.runId)).toEqual([{ kind: "simulated_usage", amount_micros: "0", is_simulated: true }]);
  });

  it("consulta de saldo para chamada opcional: não reserva nem pausa a execução", async () => {
    const small = await createTenant(db.pool, () => db.createUser(), "Saldo curto");
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 20000)", [small.tenantId]);
    const mandate = await grantAutonomous(db.pool, small, { capMicros: 10_000_000 });
    const runId = await startRun(db.pool, small, mandate);
    const ctx = { tenantId: small.tenantId, runId, workerId: "worker-1" };
    const d = deps(new ScriptedProvider(["ok"]));
    expect(await canAfford(d, ctx, req())).toBe(true); // 18.000 de 20.000
    expect(await canAfford(d, ctx, req({ maxOutputTokens: 4000 }))).toBe(false); // 28.000
    const state = await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [runId]);
    expect(state.state).toBe("running");
    expect(await ledger(runId)).toEqual([]);
    expect(await canAfford(deps(new ScriptedProvider(["ok"]), "mock"), ctx, req({ maxOutputTokens: 4000 }))).toBe(true);
  });

  it("queda de conexão ao gravar a liquidação: repete só a gravação, nunca a chamada paga", async () => {
    const ctx = await ctxFor();
    const control = new PgControlDb(db.pool);
    let fails = 2;
    const flaky = { rpc: async (fn: string, args: unknown[]) => {
      if (fn === "settle_reservation" && fails-- > 0) throw new Error("(EAUTHTIMEOUT) timeout while waiting for message");
      return control.rpc(fn, args);
    } } as unknown as PgControlDb;
    const p = new ScriptedProvider(["ok"]);
    const r = await generate({ ...deps(p), db: flaky, settleRetryMs: [0, 0, 0] }, ctx, req());
    expect(p.calls).toBe(1);
    expect(r.costMicros).toBe(18_000n);
    expect(await ledger(ctx.runId)).toEqual([
      { kind: "reserve", amount_micros: "18000", is_simulated: false },
      { kind: "settle", amount_micros: "18000", is_simulated: false },
    ]);
    // Erro de regra (não de conexão) não é repetido; a chamada também não.
    const ctx2 = await ctxFor();
    const p2 = new ScriptedProvider(["ok"]);
    const broken = { rpc: async (fn: string, args: unknown[]) => {
      if (fn === "settle_reservation") throw Object.assign(new Error("reservation_released"), { code: "P0001" });
      return control.rpc(fn, args);
    } } as unknown as PgControlDb;
    await expect(generate({ ...deps(p2), db: broken, settleRetryMs: [0, 0, 0] }, ctx2, req())).rejects.toThrow("reservation_released");
    expect(p2.calls).toBe(1);
  });

  it("modo real reserva o limite superior e liquida pelo usage", async () => {
    const ctx = await ctxFor();
    const r = await generate(deps(new ScriptedProvider(["ok"])), ctx, req());
    // 8000 × US$1/M + 2000 × US$5/M = US$0,018
    expect(r.costMicros).toBe(18_000n);
    expect(await ledger(ctx.runId)).toEqual([
      { kind: "reserve", amount_micros: "18000", is_simulated: false },
      { kind: "settle", amount_micros: "18000", is_simulated: false },
    ]);
  });

  it("falha transitória: até 2 retries, cada um reservando; depois desiste (AC15)", async () => {
    const ctx = await ctxFor();
    const p = new ScriptedProvider(["transient"]);
    await expect(generate(deps(p), ctx, req())).rejects.toThrow("429");
    expect(p.calls).toBe(3);
    const kinds = (await ledger(ctx.runId)).map((r) => r.kind);
    expect(kinds).toEqual(["reserve", "release", "reserve", "release", "reserve", "release"]);
  });

  it("efeito desconhecido não é repetido e mantém a reserva retida", async () => {
    const ctx = await ctxFor();
    const p = new ScriptedProvider(["unknown"]);
    await expect(generate(deps(p), ctx, req())).rejects.toThrow("timeout");
    expect(p.calls).toBe(1);
    const { status } = await one<{ status: string }>(db.pool, "select status from public.reservations where run_id = $1", [ctx.runId]);
    expect(status).toBe("effect_unknown");
  });

  it("recusa explícita do fornecedor (4xx) libera a reserva, sem retry nem gasto", async () => {
    const ctx = await ctxFor();
    const p = new ScriptedProvider(["rejected"]);
    await expect(generate(deps(p), ctx, req())).rejects.toThrow("workspace");
    expect(p.calls).toBe(1);
    const r = await one<{ status: string; actual_micros: string | null }>(db.pool, "select status, actual_micros from public.reservations where run_id = $1", [ctx.runId]);
    expect(r).toMatchObject({ status: "released", actual_micros: null });
    expect((await ledger(ctx.runId)).map((x) => x.kind)).toEqual(["reserve", "release"]);
  });

  it("contagem exata do fornecedor maior que a estimativa: a reserva usa a contagem; recusa na contagem não reserva", async () => {
    const ctx = await ctxFor();
    const p = new ScriptedProvider(["ok"]);
    const counted = Object.assign(p, { countInputTokens: async () => 12_000 });
    await generate(deps(counted), ctx, req({ inputTokensEstimate: 8000 }));
    // 12.000 × US$ 1/M + 2.000 × US$ 5/M = 22.000 micros (a estimativa daria 18.000).
    const { amount_micros } = await one<{ amount_micros: string }>(db.pool, "select amount_micros from public.reservations where run_id = $1", [ctx.runId]);
    expect(amount_micros).toBe("22000");
    const ctx2 = await ctxFor();
    const refused = Object.assign(new ScriptedProvider(["ok"]), { countInputTokens: async () => { throw new ClassifiedError("400 schema", "rejected"); } });
    await expect(generate(deps(refused), ctx2, req())).rejects.toThrow(BudgetBlockedError);
    expect(refused.calls).toBe(0);
    expect((await db.pool.query("select 1 from public.reservations where run_id = $1", [ctx2.runId])).rows).toHaveLength(0);
  });

  it("verba insuficiente bloqueia antes de chamar o provedor", async () => {
    const ctx = await ctxFor(1000);
    const p = new ScriptedProvider(["ok"]);
    await expect(generate(deps(p), ctx, req())).rejects.toBeInstanceOf(BudgetBlockedError);
    expect(p.calls).toBe(0);
  });

  it("tarifa desconhecida bloqueia consumo real", async () => {
    const ctx = await ctxFor();
    await expect(generate(deps(new ScriptedProvider(["ok"])), ctx, req({ model: { provider: "fake", model: "desconhecido" } })))
      .rejects.toBeInstanceOf(UnknownTariffError);
  });

  it("execução pausada não chama o provedor (AC13)", async () => {
    const ctx = await ctxFor();
    await db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [t.owner, t.tenantId, ctx.runId]);
    const p = new ScriptedProvider(["ok"]);
    await expect(generate(deps(p), ctx, req())).rejects.toBeInstanceOf(StepDeniedError);
    expect(p.calls).toBe(0);
  });
});
