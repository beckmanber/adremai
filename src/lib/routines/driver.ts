import type pg from "pg";
import type { GatewayDeps } from "../ai/gateway";
import { defaultGateway } from "../ai/providers";
import { failIfDefinitive, runCoordinator, type RunOutcome } from "../control/coordinator";
import { PgControlDb } from "../control/db";
import { DisabledSourceFetcher, HttpSourceFetcher, type SourceFetcher } from "./compliance-watch";
import { makeRoutineHandlers } from "./handlers";

// Despacho de uma ocorrência de rotina (purpose = 'routine'). Mesmo coordenador, lease,
// checkpoint, gate e orçamento das outras execuções: não há um segundo sistema de agentes.
// Roda no worker (Trigger.dev) ou no servidor; nunca depende do navegador.

export type RoutineRuntime = { gateway: Omit<GatewayDeps, "db">; fetcher: SourceFetcher; now?: () => Date; /** Só testes: restringe as fontes consultadas. */ sourceIds?: string[] };

/**
 * Padrão: modo de provedores do ambiente (mock salvo ativação explícita) e nenhuma consulta
 * externa salvo ADREMAI_COMPLIANCE_FETCH=http. No modo real sem provedor/tarifa configurados,
 * a chamada de modelo falha de forma visível (nunca vira simulação silenciosa).
 */
function defaultRoutineRuntime(): RoutineRuntime {
  return {
    fetcher: process.env.ADREMAI_COMPLIANCE_FETCH === "http" ? new HttpSourceFetcher() : new DisabledSourceFetcher(),
    gateway: defaultGateway(),
  };
}

export type RoutineDriveResult = { outcome: RunOutcome | { kind: "cancelado_sem_worker" } | { kind: "bloqueado"; reason: string }; occurrence: { status: string | null; cost_micros?: number } };

export async function driveRoutineRun(pool: pg.Pool, tenantId: string, runId: string,
  opts: { workerId: string; runtime?: RoutineRuntime }): Promise<RoutineDriveResult> {
  const runtime = opts.runtime ?? defaultRoutineRuntime();
  const db = new PgControlDb(pool);
  const { rows: [run] } = await pool.query("select state, purpose, phase, company_id from public.runs where tenant_id = $1 and id = $2", [tenantId, runId]);
  if (!run || run.purpose !== "routine") return { outcome: { kind: "bloqueado", reason: "execucao_nao_e_de_rotina" }, occurrence: { status: null } };

  let outcome: RoutineDriveResult["outcome"];
  if (run.state === "cancel_requested") {
    const { rows: [f] } = await pool.query("select public.finalize_abandoned_cancel($1, $2) as done", [tenantId, runId]);
    outcome = f.done ? { kind: "cancelado_sem_worker" } : { kind: "not_claimed", state: run.state };
  } else {
    const handlers = makeRoutineHandlers({ pool, db, fetcher: runtime.fetcher, now: runtime.now, sourceIds: runtime.sourceIds, gateway: { ...runtime.gateway, db } },
      { tenantId, companyId: run.company_id });
    const { rows: [occ] } = await pool.query(
      "select r.kind from public.routine_runs x join public.routines r on r.id = x.routine_id where x.tenant_id = $1 and x.run_id = $2", [tenantId, runId]);
    if (!occ) return { outcome: { kind: "bloqueado", reason: "ocorrencia_nao_encontrada" }, occurrence: { status: null } };
    // A fase da run é 'operating'; o handler é escolhido pelo tipo da rotina.
    outcome = await runCoordinator(db, { tenantId, runId, workerId: opts.workerId, phase: "operating", leaseSeconds: 600 },
      { operating: handlers[occ.kind] });
    await failIfDefinitive(pool, db, { tenantId, runId, workerId: opts.workerId }, outcome);
  }

  // Fecha a ocorrência com o que a execução registrou (resumo do checkpoint e custo do ledger).
  const { rows: [after] } = await pool.query(
    `select r.state, r.checkpoint, (select e.detail from public.run_events e where e.run_id = r.id and e.to_state = r.state
       order by e.id desc limit 1) as detail
     from public.runs r where r.tenant_id = $1 and r.id = $2`, [tenantId, runId]);
  const st = (after.checkpoint?.state ?? {}) as Record<string, unknown>;
  const summary = typeof st.summary === "string" ? st.summary
    : after.state === "failed" ? `Execução falhou: ${JSON.stringify(after.detail ?? {}).slice(0, 400)}`
    : after.state === "cancelled" ? "Execução cancelada." : null;
  const result = { run_state: after.state, tarefas: st.tasks ?? null, acoes: st.actions ?? null, compliance: st.compliance ?? null, revisao_agente: st.agentReview ?? null,
    resumo_simulado: st.summarySimulated ?? null, detalhe: after.state === "failed" ? after.detail : null };
  const { rows: [fin] } = await pool.query("select public.finish_routine_run($1, $2, $3, $4) as r", [tenantId, runId, summary, result]);
  // Revisão por agente dentro da ocorrência (se houve): fecha o registro com o custo do ledger.
  await pool.query("select public.finish_agent_run($1, $2)", [tenantId, runId]);
  return { outcome, occurrence: fin.r };
}
