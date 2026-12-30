import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { StepContext } from "../control/gate";
import { getSettings } from "./store";

// Execução da camada de controle para o trabalho da marca fora do Instagram (threads do X, respostas a
// comentários): mesmo workspace, mandato e verba da marca; cada chamada de modelo reserva e liquida nela.

export type BrandRunResult<T> = { status: "ok"; value: T } | { status: "sem_workspace" | "nao_reivindicada" };

export async function withBrandRun<T>(pool: pg.Pool, workerId: string, label: string, fn: (ctx: StepContext) => Promise<{ value: T; ok: boolean; detail?: Record<string, unknown> }>): Promise<BrandRunResult<T>> {
  const s = await getSettings(pool);
  if (!s.tenantId || !s.companyId || !s.mandateId || !s.ownerUserId) return { status: "sem_workspace" };
  const { rows: [{ enqueue_run: runId }] } = await pool.query("select public.enqueue_run($1, $2, $3, $4, 'operating', $5)",
    [s.ownerUserId, s.tenantId, s.companyId, s.mandateId, `${label}:${randomUUID().slice(0, 8)}`]);
  const { rows: [{ claim_run: claim }] } = await pool.query("select public.claim_run($1, $2, $3, 900)", [s.tenantId, runId, workerId]);
  if (!claim?.claimed) return { status: "nao_reivindicada" };
  const finish = (to: string, detail: Record<string, unknown>) =>
    pool.query("select public.finish_run($1, $2, $3, $4, $5)", [s.tenantId, runId, workerId, to, JSON.stringify(detail)]).catch(() => {});
  try {
    const r = await fn({ tenantId: s.tenantId, runId, workerId });
    await finish(r.ok ? "succeeded" : "failed", r.detail ?? {});
    return { status: "ok", value: r.value };
  } catch (e) {
    await finish("failed", { erro: String((e as Error)?.message ?? e).slice(0, 300) });
    throw e;
  }
}
