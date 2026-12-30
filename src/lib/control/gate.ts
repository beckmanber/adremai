import type { ControlDb } from "./db";

export type StepContext = { tenantId: string; runId: string; workerId: string };

export class StepDeniedError extends Error {
  constructor(readonly reason: string) {
    super(`passo negado: ${reason}`);
  }
}

/** Revalida tenant, estado, lease, mandato e ferramenta antes de qualquer ação. */
export async function requireStep(db: ControlDb, ctx: StepContext, tool: string, integration?: string) {
  const r = await db.rpc<{ allowed: boolean; reason?: string }>("authorize_step", [
    ctx.tenantId, ctx.runId, ctx.workerId, tool, integration ?? null,
  ]);
  if (!r.allowed) throw new StepDeniedError(r.reason ?? "unknown");
}
