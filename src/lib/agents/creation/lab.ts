import type pg from "pg";
import type { GatewayDeps } from "../../ai/gateway";
import type { Actor } from "../../auth/session";
import { runCoordinator, type PhaseStep } from "../../control/coordinator";
import { PgControlDb } from "../../control/db";
import { requireStep } from "../../control/gate";
import { callFn } from "../../server/db";
import { creationPromptHash, maxCallsOf, type CreationAgentDefinition } from "./agents";
import { unverifiedBlocks, type CreationInput } from "./contract";
import { aquisicaoBlocks, type TextosT } from "./contracts/textos";
import { creationReport, LAB_CREATION_GATES, runCreationAgent, type CreationResult } from "./runner";

// Avaliação de UM agente de criação no laboratório (empresa fictícia, run 'agent'): mesmo
// coordenador, posse, gate, reserva e contagem das execuções reais, com a entrada do caso.


export function enqueueCreationAgent(pool: pg.Pool, actor: Actor, s: { tenantId: string; companyId: string }, def: CreationAgentDefinition, label: string, key: string) {
  return callFn<{ agent_run_id: string; run_id: string; replayed: boolean }>(pool, "enqueue_creation_agent_run", [actor.userId, s.tenantId, s.companyId,
    def.id, def.version, creationPromptHash(def), def.model.provider, def.model.model, label, JSON.stringify(def.tools),
    def.perRunCapMicros.toString(), def.synthesisMaxOutputTokens, maxCallsOf(def), key]);
}

export async function driveCreationAgentRun(pool: pg.Pool, tenantId: string, runId: string, def: CreationAgentDefinition, input: CreationInput,
  opts: { workerId: string; gateway: Omit<GatewayDeps, "db">; /** Grava a entrega aprovada como documento da empresa fictícia (para revisão visual). */ recordArtifact?: boolean }): Promise<CreationResult | null> {
  const db = new PgControlDb(pool);
  let result: CreationResult | null = null;
  const step: PhaseStep = async (ctx, state) => {
    await requireStep(db, ctx, LAB_CREATION_GATES.read);
    await db.rpc("start_agent_run", [ctx.tenantId, ctx.runId, ctx.workerId]);
    result = await runCreationAgent({ db, gateway: { ...opts.gateway, db } }, ctx, def, input, { gates: LAB_CREATION_GATES, capMicros: def.perRunCapMicros });
    await requireStep(db, ctx, LAB_CREATION_GATES.record);
    await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, result.status,
      JSON.stringify({ saida: result.output, fontes: result.registry, pesquisa: result.research }).slice(0, 250_000), JSON.stringify(result.quality),
      JSON.stringify({ ...result.usage, cost_micros: result.costMicros.toString(), model_calls: result.modelCalls, attempts: result.attempts, model: def.model.model }),
      result.simulated, null, null, null, result.error ?? null]);
    if (opts.recordArtifact) {
      const c = def.contract;
      const r = result;
      await db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, r.status === "concluida" ? "status" : "alerta",
        creationReport(def, r), { origin: "agente", agent_id: def.id, run_id: ctx.runId, audience: "interno" }, r.simulated, `agente:${ctx.runId}`]).catch(() => {});
      if (r.status === "concluida" && r.output) {
        const registry = [...input.sources, ...r.registry];
        const quality = r.quality?.gates.map((g) => ({ id: g.id, ok: g.passed, obrigatorio: g.hard, detalhe: g.detail ?? null })) ?? [];
        const pesquisa = { consultas: r.research.queries.length, buscas: r.research.searches, leituras: r.research.fetches, erros: r.research.toolErrors };
        const a = await db.rpc<{ artifact_id: string }>("record_artifact", [ctx.tenantId, ctx.runId, ctx.workerId, c.kind, c.title(r.output, input), c.summary(r.output).slice(0, 4000),
          { contrato: `${c.kind}@1`, agente: { id: def.id, versao: def.version }, saida: r.output, fontes: r.registry, documento: [...c.document(r.output, registry), ...unverifiedBlocks(r.unverified)], nao_verificados: r.unverified ?? [], pesquisa, qualidade: quality },
          r.simulated, [], []]);
        if (c.kind === "voz_textos") {
          const o = r.output as TextosT;
          await db.rpc("record_artifact", [ctx.tenantId, ctx.runId, ctx.workerId, "aquisicao", "Plano de aquisição",
            `Canais para começar: ${o.aquisicao.canais.map((x) => x.canal).join(", ")}. Sem verba e sem publicação automática.`,
            { contrato: "aquisicao@1", saida: { aquisicao: o.aquisicao }, fontes: r.registry, documento: aquisicaoBlocks(o, registry) }, r.simulated, [], [a.artifact_id]]);
        }
      }
    }
    return state;
  };
  const out = await runCoordinator(db, { tenantId, runId, workerId: opts.workerId, phase: "discovery", leaseSeconds: 900 }, { discovery: { steps: [step] } });
  if (out.kind === "stopped" && /^(budget:|mandate_|tool_not_allowed|phase_out_of_scope|kill_switch_active)/.test(out.reason)) {
    // Negação definitiva (verba, mandato, ferramenta): a execução termina como falha visível, nunca fica "executando".
    const { rows: [r] } = await pool.query("select state from public.runs where tenant_id = $1 and id = $2", [tenantId, runId]);
    if (r?.state === "running") await db.rpc("finish_run", [tenantId, runId, opts.workerId, "failed", { reason: out.reason }]).catch(() => {});
  }
  await pool.query("select public.finish_agent_run($1, $2)", [tenantId, runId]);
  return result;
}
