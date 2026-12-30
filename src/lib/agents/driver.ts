import type pg from "pg";
import type { GatewayDeps } from "../ai/gateway";
import { agentLabGateway } from "../ai/providers";
import { failIfDefinitive, runCoordinator, type PhaseStep, type RunOutcome } from "../control/coordinator";
import { PgControlDb } from "../control/db";
import { requireStep } from "../control/gate";
import { getAgent } from "./registry";
import { agentReport, DIRECT_GATES, runAgentStep, type AgentStepResult } from "./runner";

// Despacho de uma execução de agente pedida pelo fundador (purpose = 'agent'): mesmo
// coordenador, lease, checkpoint, gate e orçamento das outras execuções. Começa, faz no
// máximo uma chamada de modelo, registra e termina. Roda no worker ou após a resposta da API.

export type AgentRuntime = { gateway: Omit<GatewayDeps, "db"> };

export type AgentDriveResult = { outcome: RunOutcome | { kind: "bloqueado"; reason: string }; agent: { status: string | null; cost_micros?: number } };

export async function driveAgentRun(pool: pg.Pool, tenantId: string, runId: string, opts: { workerId: string; runtime?: AgentRuntime }): Promise<AgentDriveResult> {
  const runtime = opts.runtime ?? { gateway: agentLabGateway() };
  const db = new PgControlDb(pool);
  const { rows: [run] } = await pool.query("select state, purpose, company_id from public.runs where tenant_id = $1 and id = $2", [tenantId, runId]);
  if (!run || run.purpose !== "agent") return { outcome: { kind: "bloqueado", reason: "execucao_nao_e_de_agente" }, agent: { status: null } };

  let outcome: AgentDriveResult["outcome"];
  if (run.state === "cancel_requested") {
    await pool.query("select public.finalize_abandoned_cancel($1, $2)", [tenantId, runId]);
    outcome = { kind: "not_claimed", state: run.state };
  } else {
    const gateway = { ...runtime.gateway, db };
    const start: PhaseStep = async (ctx, state) => {
      await requireStep(db, ctx, DIRECT_GATES.read);
      const a = await db.rpc<{ agent_id: string; objective: string; cap_micros: string }>("start_agent_run", [ctx.tenantId, ctx.runId, ctx.workerId]);
      return { ...state, agentId: a.agent_id, objective: a.objective, capMicros: String(a.cap_micros) };
    };
    const analyze: PhaseStep = async (ctx, state) => {
      const def = getAgent(String(state.agentId));
      if (!def) throw new Error("agente_desconhecido");
      const r = await runAgentStep({ pool, db, gateway }, ctx, def, {
        tenantId, companyId: run.company_id, objective: String(state.objective), capMicros: BigInt(String(state.capMicros)), gates: DIRECT_GATES,
      });
      return { ...state, result: { ...r, costMicros: r.costMicros.toString(), output: null } as unknown, report: agentReport(def, r), status: r.status };
    };
    const report: PhaseStep = async (ctx, state) => {
      await requireStep(db, ctx, "report.write");
      const r = state.result as Pick<AgentStepResult, "simulated">;
      try {
        await db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, "status", String(state.report),
          { origin: "agente", agent_id: state.agentId, run_id: ctx.runId, audience: "interno" }, r.simulated, `agente:${ctx.runId}`]);
      } catch (e) {
        if (!(e instanceof Error && e.message === "thread_not_found")) throw e;
      }
      return state;
    };
    outcome = await runCoordinator(db, { tenantId, runId, workerId: opts.workerId, phase: "discovery", leaseSeconds: 600 },
      { discovery: { steps: [start, analyze, report] } });
    await failIfDefinitive(pool, db, { tenantId, runId, workerId: opts.workerId }, outcome);
  }
  const { rows: [fin] } = await pool.query("select public.finish_agent_run($1, $2) as r", [tenantId, runId]);
  return { outcome, agent: fin.r };
}
