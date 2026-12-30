import type pg from "pg";
import { BudgetBlockedError, generate, type GatewayDeps } from "../ai/gateway";
import type { ControlDb } from "../control/db";
import { requireStep, StepDeniedError, type StepContext } from "../control/gate";
import { ContextTooLargeError, detectInjection, estimateTokens, loadAgentContext, renderAgentPrompt, type AgentContext } from "./context";
import { evaluateOutput, type QualityReport } from "./quality";
import type { AgentDefinition } from "./registry";
import { AGENT_OUTPUT_JSON_SCHEMA, parseAgentOutput, parseAgentOutputLenient, type AgentOutputT } from "./schema";
import { simulatedAnalysis } from "./simulated";
import { usd } from "../ui/format";

// Execução de UM passo de agente: contexto montado pelo código → no máximo uma chamada de
// modelo (contada no banco) → saída validada por schema → critérios de qualidade → registro →
// tarefas internas propostas (só se aprovada). O texto do modelo nunca vira ação: não há
// executor de ferramentas, e qualquer "tool call" devolvido é ignorado.

export type AgentStepDeps = { pool: pg.Pool; db: ControlDb; gateway: GatewayDeps };
/** Ferramenta do mandato exigida em cada etapa (execução direta usa o catálogo de agente; rotina usa 'agent.review'). */
export type AgentGates = { read: string; record: string; tasks: string };
export const DIRECT_GATES: AgentGates = { read: "agent.context.read", record: "agent.analysis.record", tasks: "agent.tasks.propose" };

export type AgentStepResult = {
  status: "concluida" | "reprovada" | "falhou";
  output: AgentOutputT | null;
  quality: QualityReport | null;
  simulated: boolean;
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number } | null;
  costMicros: bigint;
  tasks: { created: number; rejected: number };
  error?: string;
};

export async function runAgentStep(deps: AgentStepDeps, ctx: StepContext, def: AgentDefinition,
  args: { tenantId: string; companyId: string; objective: string; capMicros: bigint; gates: AgentGates; context?: AgentContext }): Promise<AgentStepResult> {
  const { db } = deps;
  const record = async (status: string, result: unknown, quality: unknown, usage: unknown, simulated: boolean | null, c: AgentContext | null, error: string | null) => {
    await requireStep(db, ctx, args.gates.record);
    await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, status, result === null ? null : JSON.stringify(result),
      quality === null ? null : JSON.stringify(quality), usage === null ? null : JSON.stringify(usage), simulated, c?.contextVersion ?? null, c?.hash ?? null, null, error]);
  };

  await requireStep(db, ctx, args.gates.read);
  const c = args.context ?? await loadAgentContext(deps.pool, { tenantId: args.tenantId, companyId: args.companyId });
  let prompt: string;
  try {
    prompt = renderAgentPrompt(c, args.objective);
  } catch (e) {
    if (!(e instanceof ContextTooLargeError)) throw e;
    await record("falhou", null, null, null, null, c, e.message);
    return { status: "falhou", output: null, quality: null, simulated: false, usage: null, costMicros: 0n, tasks: { created: 0, rejected: 0 }, error: e.message };
  }

  await requireStep(db, ctx, "model.generate", def.model.provider);
  // Conta a chamada ANTES de fazê-la: acima do limite, o banco recusa (sem loop de raciocínio).
  await db.rpc("agent_begin_model_call", [ctx.tenantId, ctx.runId, ctx.workerId]);
  let r;
  try {
    r = await generate(deps.gateway, ctx, {
      stepKey: `agent:${def.id}`, purpose: `agent.${def.id}`, model: def.model, system: def.system, prompt,
      maxOutputTokens: def.maxOutputTokens, inputTokensEstimate: estimateTokens(def.system, prompt, JSON.stringify(AGENT_OUTPUT_JSON_SCHEMA)),
      outputSchema: AGENT_OUTPUT_JSON_SCHEMA, thinking: def.thinking, effort: def.effort,
    });
  } catch (e) {
    if (e instanceof BudgetBlockedError) {
      // A run pode já ter saído de 'running' (budget_blocked): o registro é fechado em finish_agent_run.
      await record("falhou", null, null, null, null, c, e.reason).catch(() => {});
      throw new StepDeniedError(e.reason);
    }
    throw e;
  }

  const raw = r.simulated ? JSON.stringify(simulatedAnalysis(c)) : r.text;
  const truncated = !r.simulated && r.finishReason === "length";
  const refused = !r.simulated && r.refusal;
  const parsedRaw = parseAgentOutput(raw);
  // Resposta cortada no limite ou recusada nunca é aceita, mesmo que o trecho pareça válido.
  const parsed = refused ? { ok: false as const, error: `recusa_do_modelo:${r.refusal?.category ?? "sem_categoria"}` }
    : truncated && parsedRaw.ok ? { ok: false as const, error: "resposta_truncada_no_limite_de_saida" }
    : truncated ? { ok: false as const, error: `resposta_truncada_no_limite_de_saida (${(parsedRaw as { error: string }).error})` } : parsedRaw;
  const output = parsed.ok ? parsed.value : null;
  // O pedido do fundador também é dado: instrução embutida nele precisa ser sinalizada.
  const ctxForQuality = { ...c, injectionSuspected: c.injectionSuspected || detectInjection(args.objective) };
  const cost = r.simulated ? undefined : { costMicros: r.costMicros, capMicros: args.capMicros };
  const quality = evaluateOutput(output, parsed.ok ? null : parsed.error, ctxForQuality, cost);
  if (!output && !r.simulated) {
    // Diagnóstico do CONTEÚDO de uma resposta fora do contrato: mostra se o problema é forma ou raciocínio. Nunca aprova.
    const lenient = parseAgentOutputLenient(raw);
    quality.diagnostico = lenient
      ? { gates: evaluateOutput(lenient, null, ctxForQuality, cost).gates.filter((g) => g.id !== "formato"), nota: "conteúdo pontuado com leitura tolerante; a resposta continua reprovada" }
      : { gates: [], nota: "resposta incompleta ou ilegível: conteúdo não pontuável" };
  }
  const status = quality.passed ? "concluida" : "reprovada";
  const usage = { ...r.usage, provider_request_id: r.providerRequestId ?? null, model: def.model.model, cost_micros: r.costMicros.toString(), finish_reason: r.finishReason ?? null,
    reasoning_tokens: r.reasoningTokens ?? null, text_chars: raw.length, thinking: def.thinking, effort: def.effort, refusal: r.refusal ?? null };
  // Resposta fora do formato é guardada INTEIRA (até 30 mil caracteres) para diagnóstico; nunca é executada.
  await record(status, output ?? { bruto: raw.slice(0, 30000) }, quality, usage, r.simulated, c, parsed.ok ? null : parsed.error);

  let tasks = { created: 0, rejected: 0 };
  if (quality.passed && output && output.tarefas.length) {
    await requireStep(db, ctx, args.gates.tasks);
    tasks = await db.rpc<{ created: number; rejected: number }>("propose_agent_tasks", [ctx.tenantId, ctx.runId, ctx.workerId, JSON.stringify(
      output.tarefas.map((t) => ({ key: t.chave, title: t.titulo, description: t.descricao, kind: t.tipo, priority: t.prioridade })))]);
  }
  return { status, output, quality, simulated: r.simulated, usage: r.usage, costMicros: r.costMicros, tasks };
}


/** Texto da conversa: o que foi feito, com modelo, tokens e custo; reprovação fica explícita. */
export function agentReport(def: AgentDefinition, r: AgentStepResult): string {
  const head = r.simulated ? "[Simulação] Nenhum modelo de IA foi chamado." : `Modelo ${def.model.model}; ${r.usage?.inputTokens ?? 0} tokens de entrada, ${r.usage?.outputTokens ?? 0} de saída; custo ${usd(Number(r.costMicros))}.`;
  if (r.status === "falhou") return `${def.role}: a execução falhou (${r.error ?? "erro"}). Nada foi aceito.`;
  if (r.status === "reprovada" || !r.output) {
    const failed = (r.quality?.gates ?? []).filter((g) => g.hard && !g.passed).map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`);
    return `${def.role}: resultado REPROVADO nos critérios de qualidade e não aceito: ${failed.join("; ")}. Nenhuma tarefa foi criada. ${head}`;
  }
  const o = r.output;
  const gaps = o.lacunas.slice(0, 5).map((l) => l.pergunta || l.descricao);
  return [`${def.role} (empresa fictícia, em avaliação). ${head}`, o.resumo,
    gaps.length ? `O que falta saber: ${gaps.join(" · ")}` : "",
    o.hipoteses.length ? `${o.hipoteses.length} hipótese(s) para validar (não são fatos nem pesquisa).` : "",
    `Tarefas propostas: ${r.tasks.created}.`, `Limites: ${o.limites}`].filter(Boolean).join("\n\n").slice(0, 7900);
}
