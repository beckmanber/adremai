import type pg from "pg";
import { BudgetBlockedError, generate, type GatewayDeps } from "../ai/gateway";
import { agentLabGateway } from "../ai/providers";
import { failIfDefinitive, runCoordinator, type PhaseStep } from "../control/coordinator";
import { PgControlDb } from "../control/db";
import { requireStep, StepDeniedError } from "../control/gate";
import { estimateTokens } from "../agents/context";
import { templateOf } from "./catalog";
import { checkDeliverable, deliverableBlocks, loadWriterFacts, simulatedDeliverable, WRITER_MAX_OUTPUT, WRITER_MODEL, WRITER_SCHEMA, WRITER_SYSTEM, writerPrompt, type Deliverable } from "./writer";

// Execução de uma tarefa "documento" (purpose = 'agent', agente redator_entregas): mesmo coordenador, lease,
// mandato, orçamento e liberação das execuções de agente. Uma chamada de modelo, critérios no código, registro
// do resultado e aviso na conversa. Roda depois da resposta da API (ou no worker).

/** Objetivo gravado na execução: "<modelo>|<título>" (o título é o da tarefa, já validado). */
export const taskObjective = (modelo: string, titulo: string) => `${modelo}|${titulo}`.slice(0, 2000);

export async function driveTaskRun(pool: pg.Pool, tenantId: string, runId: string, opts: { workerId: string; gateway?: Omit<GatewayDeps, "db"> }) {
  const db = new PgControlDb(pool);
  const { rows: [run] } = await pool.query("select state, purpose, company_id from public.runs where tenant_id = $1 and id = $2", [tenantId, runId]);
  if (!run || run.purpose !== "agent") return { status: "bloqueado" };
  const gateway = { ...(opts.gateway ?? agentLabGateway()), db };
  const t = { tenantId, companyId: run.company_id as string };

  const start: PhaseStep = async (ctx, state) => {
    await requireStep(db, ctx, "agent.context.read");
    const a = await db.rpc<{ objective: string }>("start_agent_run", [ctx.tenantId, ctx.runId, ctx.workerId]);
    return { ...state, objective: a.objective };
  };
  const write: PhaseStep = async (ctx, state) => {
    const [modelo, ...rest] = String(state.objective).split("|");
    const tpl = templateOf(modelo);
    if (!tpl || tpl.executor !== "documento") throw new StepDeniedError("modelo_de_tarefa_desconhecido");
    const titulo = rest.join("|");
    const facts = await loadWriterFacts(pool, t);
    const prompt = writerPrompt(tpl, facts, titulo);
    const record = async (status: string, result: unknown, quality: unknown, usage: unknown, simulated: boolean | null, error: string | null) => {
      await requireStep(db, ctx, "agent.analysis.record");
      await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, status, result === null ? null : JSON.stringify(result),
        quality === null ? null : JSON.stringify(quality), usage === null ? null : JSON.stringify(usage), simulated, null, null, null, error]);
    };
    await requireStep(db, ctx, "model.generate", WRITER_MODEL.provider);
    await db.rpc("agent_begin_model_call", [ctx.tenantId, ctx.runId, ctx.workerId]);
    let r;
    try {
      r = await generate(gateway, ctx, {
        stepKey: "tarefa:documento", purpose: "task.documento", model: WRITER_MODEL, system: WRITER_SYSTEM, prompt,
        maxOutputTokens: WRITER_MAX_OUTPUT, inputTokensEstimate: estimateTokens(WRITER_SYSTEM, prompt, JSON.stringify(WRITER_SCHEMA)),
        outputSchema: WRITER_SCHEMA, thinking: "off",
      });
    } catch (e) {
      if (e instanceof BudgetBlockedError) {
        await record("falhou", null, null, null, null, e.reason).catch(() => {});
        throw new StepDeniedError(e.reason);
      }
      throw e;
    }
    let d: Deliverable | null = null;
    let problems: string[] = [];
    if (r.simulated) d = simulatedDeliverable(tpl, facts, titulo);
    else if (r.refusal || r.finishReason === "length") problems = [r.refusal ? "recusa do modelo" : "resposta cortada no limite"];
    else {
      try {
        d = JSON.parse(r.text) as Deliverable;
        problems = checkDeliverable(d, tpl, facts);
      } catch {
        problems = ["resposta não é JSON válido"];
      }
    }
    const ok = !!d && problems.length === 0;
    const usage = { ...r.usage, model: WRITER_MODEL.model, cost_micros: r.costMicros.toString(), finish_reason: r.finishReason ?? null };
    const result = ok && d ? { contrato: "entrega@1", modelo: tpl.id, titulo: d.titulo, resumo: d.resumo, documento: deliverableBlocks(d), lacunas: d.lacunas, alertas: d.alertas }
      : { bruto: r.text?.slice(0, 20000) ?? null };
    await record(ok ? "concluida" : "reprovada", result, { passed: ok, problemas: problems }, usage, r.simulated, ok ? null : problems.join("; ").slice(0, 500));
    return { ...state, ok, titulo, simulated: r.simulated };
  };
  const report: PhaseStep = async (ctx, state) => {
    await requireStep(db, ctx, "report.write");
    if (state.ok) {
      // Tarefa feita é conversa (fundador, 09/11/2026: o Adremai fala quando uma tarefa foi feita e diz o resultado).
      await db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, "status",
        `${state.simulated ? "[Simulação] " : ""}Terminei a tarefa “${String(state.titulo).slice(0, 160)}”. A entrega está em Documentos.`,
        { feed: "chat", audience: "cliente", task_run_id: ctx.runId }, !!state.simulated, `tarefa:${ctx.runId}`]).catch(() => {});
    }
    return state;
  };
  const outcome = await runCoordinator(db, { tenantId, runId, workerId: opts.workerId, phase: "discovery", leaseSeconds: 600 },
    { discovery: { steps: [start, write, report] } });
  await failIfDefinitive(pool, db, { tenantId, runId, workerId: opts.workerId }, outcome);
  await pool.query("select public.finish_agent_run($1, $2)", [tenantId, runId]);
  return { status: "ok", outcome };
}
