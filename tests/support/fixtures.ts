import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const fakeSha1 = () => createHash("sha1").update(randomUUID()).digest("hex");

const ALL_PHASES = ["discovery", "research", "naming", "branding", "copy", "building", "reviewing", "deploying", "ads", "operating"];

export type Tenant = { owner: string; tenantId: string; companyId: string };

export async function one<T = Record<string, unknown>>(pool: pg.Pool | pg.PoolClient, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await pool.query(sql, params);
  return rows[0] as T;
}

export async function createTenant(pool: pg.Pool, createUser: () => Promise<string>, name = "Workspace"): Promise<Tenant> {
  const owner = await createUser();
  const { create_workspace: tenantId } = await one<{ create_workspace: string }>(pool, "select public.create_workspace($1, $2)", [owner, name]);
  const { create_company: companyId } = await one<{ create_company: string }>(
    pool, "select public.create_company($1, $2, $3, 'sem_ideia', 'dado')", [owner, tenantId, `${name} Co`]);
  return { owner, tenantId, companyId };
}

export async function grantAutonomous(pool: pg.Pool, t: Tenant, opts: {
  phases?: string[]; tools?: string[]; capMicros?: number; currency?: string; validSeconds?: number;
} = {}): Promise<string> {
  const scope = { phases: opts.phases ?? ALL_PHASES, tools: opts.tools ?? ["model.generate", "research.web_search", "research.web_fetch"] };
  const { grant_mandate } = await one<{ grant_mandate: string }>(pool,
    "select public.grant_mandate($1, $2, $3, 'autonomo', null, $4, $5, $6, now() + make_interval(secs => $7))",
    [t.owner, t.tenantId, t.companyId, JSON.stringify(scope), opts.currency ?? "USD", opts.capMicros ?? 10_000_000, opts.validSeconds ?? 3600]);
  return grant_mandate;
}

export async function setBudget(pool: pg.Pool, t: Tenant, platformMicros: number, tenantMicros: number, currency = "USD") {
  await pool.query(
    `insert into public.budget_accounts (scope, currency, cap_micros) values ('platform', $1, $2)
     on conflict (currency) where scope = 'platform' do update set cap_micros = excluded.cap_micros`,
    [currency, platformMicros]);
  await pool.query(
    "insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, $2, $3)",
    [t.tenantId, currency, tenantMicros]);
}

export async function startRun(pool: pg.Pool, t: Tenant, mandateId: string, phase = "research", worker = "worker-1") {
  const { enqueue_run: runId } = await one<{ enqueue_run: string }>(pool,
    "select public.enqueue_run($1, $2, $3, $4, $5, $6)", [t.owner, t.tenantId, t.companyId, mandateId, phase, randomUUID()]);
  const { claim_run } = await one<{ claim_run: { claimed: boolean } }>(pool,
    "select public.claim_run($1, $2, $3, 60)", [t.tenantId, runId, worker]);
  if (!claim_run.claimed) throw new Error("claim failed");
  return runId;
}

export async function pgError(p: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await p;
  } catch (e) {
    const err = e as { code?: string; message: string };
    return { code: err.code, message: err.message };
  }
  throw new Error("esperava erro, mas a operação teve sucesso");
}

/**
 * Plano ativo direto no banco (marco D, ADR 0039) para testes que não são de cobrança: cria o espaço do titular se
 * ainda não existir. Os créditos do mês nascem na primeira leitura ou uso.
 */
export async function givePlan(pool: pg.Pool, userId: string, plan: "essencial" | "pro" | "max" = "max"): Promise<string> {
  const { rows: [m] } = await pool.query("select tenant_id from public.memberships where user_id = $1 and role = 'owner' order by created_at limit 1", [userId]);
  const tenantId: string = m?.tenant_id ?? (await one<{ id: string }>(pool, "select public.create_workspace($1, 'Meu espaço') as id", [userId])).id;
  await pool.query(`insert into public.subscriptions (tenant_id, plan_id, billing_interval, status, current_period_start, current_period_end, credit_anchor,
      first_paid_at, provider, provider_subscription_id)
    values ($1, $2, 'mensal', 'ativa', now(), now() + interval '1 month', now(), now(), 'mock', $3)
    on conflict (tenant_id) where status <> 'encerrada' do update set plan_id = excluded.plan_id`, [tenantId, plan, `teste_${randomUUID()}`]);
  return tenantId;
}
