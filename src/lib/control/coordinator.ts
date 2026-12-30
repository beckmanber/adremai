import type pg from "pg";
import type { ControlDb } from "./db";
import { StepDeniedError, type StepContext } from "./gate";

// Coordenador de uma execução (§8): reivindica com lease, retoma do checkpoint,
// executa passos da fase e persiste checkpoint após cada passo. A autoridade de
// cada ação continua no gate do banco (authorize_step/reserve_budget).

export type Checkpoint = { step: number; state: Record<string, unknown> };

export type PhaseStep = (ctx: StepContext, state: Record<string, unknown>) => Promise<Record<string, unknown>>;

export type PhaseHandler = { steps: PhaseStep[] };

export type RunOutcome =
  | { kind: "not_claimed"; state: string }
  | { kind: "finished"; to: "succeeded" | "failed" }
  | { kind: "stopped"; reason: string };

export async function runCoordinator(
  db: ControlDb,
  args: { tenantId: string; runId: string; workerId: string; phase: string; leaseSeconds?: number },
  handlers: Record<string, PhaseHandler>,
): Promise<RunOutcome> {
  const claim = await db.rpc<{ claimed: boolean; state: string; checkpoint: Checkpoint | null }>("claim_run", [
    args.tenantId, args.runId, args.workerId, args.leaseSeconds ?? 300,
  ]);
  if (!claim.claimed) return { kind: "not_claimed", state: claim.state };

  const ctx: StepContext = { tenantId: args.tenantId, runId: args.runId, workerId: args.workerId };
  const handler = handlers[args.phase];
  if (!handler) {
    // Fase sem implementação homologada: falha explícita, nunca sucesso simulado.
    await db.rpc("finish_run", [args.tenantId, args.runId, args.workerId, "failed", { reason: "phase_not_implemented", phase: args.phase }]);
    return { kind: "finished", to: "failed" };
  }

  let cp: Checkpoint = claim.checkpoint ?? { step: 0, state: {} };
  try {
    while (cp.step < handler.steps.length) {
      const state = await handler.steps[cp.step](ctx, cp.state);
      cp = { step: cp.step + 1, state };
      await db.rpc("save_checkpoint", [args.tenantId, args.runId, args.workerId, cp]);
    }
  } catch (e) {
    if (e instanceof StepDeniedError) {
      if (e.reason === "run_not_running:cancel_requested") {
        await db.rpc("finish_run", [args.tenantId, args.runId, args.workerId, "failed", { step: cp.step }]);
        return { kind: "stopped", reason: "cancelled" };
      }
      return { kind: "stopped", reason: e.reason };
    }
    if (e instanceof Error && e.message.includes("lease_lost")) return { kind: "stopped", reason: "lease_lost" };
    try {
      await db.rpc("finish_run", [args.tenantId, args.runId, args.workerId, "failed", { error: String(e), step: cp.step }]);
    } catch (finishError) {
      // A tarefa saiu de 'running' durante o passo (pausa/cancelamento): o erro é consequência
      // do controle, não uma falha da tarefa. Parar sem mudar o estado escolhido pelo fundador.
      if (finishError instanceof Error && finishError.message.startsWith("invalid_transition")) {
        return { kind: "stopped", reason: "state_changed" };
      }
      throw finishError;
    }
    return { kind: "finished", to: "failed" };
  }
  await db.rpc("finish_run", [args.tenantId, args.runId, args.workerId, "succeeded", { steps: cp.step }]);
  return { kind: "finished", to: "succeeded" };
}

/** Negações definitivas: repetir não muda o resultado (verba, mandato, ferramenta, kill switch). */
const DEFINITIVE = /^(budget:|mandate_|tool_not_allowed|phase_out_of_scope|grantor_no_longer_owner|requester_no_longer_member|kill_switch_active)/;

/** Parada por negação definitiva encerra a execução como falha visível: nada é repetido às cegas. */
export async function failIfDefinitive(pool: pg.Pool, db: ControlDb, args: { tenantId: string; runId: string; workerId: string },
  outcome: { kind: string; reason?: string }, opts: { pattern?: RegExp; states?: string[] } = {}) {
  if (outcome.kind !== "stopped" || !(opts.pattern ?? DEFINITIVE).test(outcome.reason ?? "")) return;
  const { rows: [r] } = await pool.query("select state from public.runs where tenant_id = $1 and id = $2", [args.tenantId, args.runId]);
  if ((opts.states ?? ["running", "cancel_requested"]).includes(r?.state)) {
    await db.rpc("finish_run", [args.tenantId, args.runId, args.workerId, "failed", { reason: outcome.reason }]).catch(() => {});
  }
}
