import { extractJson as parseJson } from "../../json";
import { BudgetBlockedError, canAfford as gatewayCanAfford, generate, type GatewayDeps } from "../../ai/gateway";
import type { ModelRef, ResearchTrace } from "../../ai/types";
import type { ControlDb } from "../../control/db";
import { requireStep, StepDeniedError, type StepContext } from "../../control/gate";
import type { Gate } from "../quality";
import { estimateTokens } from "../context";
import { asUntrustedData } from "../../policies/tool-calls";
import { renderInputData, researchPrompt, synthesisPrompt, type CreationAgentDefinition } from "./agents";
import { commonGates, sanitizeNumbers, withLimits, type CreationInput, type ResearchSummary, type UnverifiedNumber } from "./contract";
import { buildRegistry, distinctDomains, renderNotes, type Source } from "./sources";

// Execução de UM agente de criação: rodadas de pesquisa na web (ferramentas do fornecedor, com
// retomada de pausa limitada) → registro de fontes montado pelo código → síntese no contrato,
// sem ferramentas → critérios determinísticos (uma segunda tentativa recebe os reprovados).
// Cada chamada de modelo é contada no banco antes de acontecer e reserva verba própria.
// O texto do modelo nunca vira ação.

export type CreationGates = { read: string; record: string };
/** Fluxo de criação: o mandato de criação cobre leitura e geração; a pesquisa exige as ferramentas próprias. */
export const PIPELINE_CREATION_GATES: CreationGates = { read: "model.generate", record: "model.generate" };
export const LAB_CREATION_GATES: CreationGates = { read: "agent.context.read", record: "agent.analysis.record" };

export type CreationResult = {
  status: "concluida" | "reprovada" | "falhou";
  output: unknown | null;
  /** Fontes desta execução (ids com o prefixo do contrato). */
  registry: Source[];
  quality: { passed: boolean; gates: Gate[] } | null;
  research: ResearchSummary;
  simulated: boolean;
  costMicros: bigint;
  modelCalls: number;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheWriteInputTokens: number; webSearches: number };
  /** Números retirados por não estarem nos trechos das fontes citadas (D36). */
  unverified?: UnverifiedNumber[];
  /** Tentativas: chamadas de pesquisa (com retomadas) e de síntese. */
  attempts: { research: number; continuations: number; synthesis: number };
  error?: string;
  /** Rastros da pesquisa (sem o conteúdo pausado): reconstroem fontes e notas sem pagar a pesquisa de novo. */
  traces?: ResearchTrace[];
  /** A pesquisa veio de uma execução anterior (mesmas instruções, mesmos materiais), sem nova chamada. */
  researchReused?: boolean;
  /** Critérios obrigatórios reprovados em cada tentativa de síntese (para entender o custo de uma nova tentativa). */
  attemptFailures?: string[][];
  /** Retentativa parcial: partes refeitas em cada nova tentativa (economia, 27/11/2026). */
  partsRedone?: string[][];
  /** Correção pontual: resultado da última correção por edições (economia, 27/11/2026). */
  repairOutcome?: "aprovada" | "reprovada" | "nao_aplicada";
};

export type CreationDeps = { db: ControlDb; gateway: GatewayDeps };


export type CallerOpts = { capMicros: bigint; countCalls?: boolean; gateResearch?: boolean;
  /** Retomada após bloqueio por verba: prefixa as chaves de reserva (as anteriores estão liquidadas). */
  keyPrefix?: string };
export type CallerState = { cost: bigint; calls: number; simulated: boolean;
  usage: CreationResult["usage"]; attempts: CreationResult["attempts"] };

/**
 * Chamada de modelo de um agente de criação, com as garantias de sempre: teto do agente, posse da
 * execução, passo autorizado no mandato (e pesquisa como ferramenta própria), contagem no banco ANTES
 * da chamada e verba reservada pelo gateway. Usada pelo executor e pela crítica visual do site (D41).
 */
/** Pedido de chamada do agente; o modelo, quando ausente, é o do agente (síntese no Haiku: economia de 28/11/2026). */
export type CallReq = Omit<Parameters<typeof generate>[2], "stepKey" | "model" | "inputTokensEstimate" | "purpose"> & { extraInputTokens?: number; model?: ModelRef };

export function createCaller(deps: CreationDeps, ctx: StepContext, def: CreationAgentDefinition, opts: CallerOpts) {
  const { db } = deps;
  const st: CallerState = { cost: 0n, calls: 0, simulated: false,
    usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, webSearches: 0 },
    attempts: { research: 0, continuations: 0, synthesis: 0 } };
  const call = async (stepKey: string, req: CallReq) => {
    if (st.cost >= opts.capMicros) throw new StepDeniedError("budget:teto_do_agente");
    // Mantém a posse da execução: uma rodada com muitas buscas pode levar minutos.
    await db.rpc("renew_run_lease", [ctx.tenantId, ctx.runId, ctx.workerId, 900]);
    const model = req.model ?? def.model;
    await requireStep(db, ctx, "model.generate", model.provider);
    if (req.research && opts.gateResearch !== false) {
      // Pesquisa é ferramenta própria do mandato: sem ela, nenhuma busca acontece.
      await requireStep(db, ctx, "research.web_search", def.model.provider);
      if (req.research.maxFetches > 0) await requireStep(db, ctx, "research.web_fetch", def.model.provider);
    }
    // Conta a chamada ANTES de fazê-la: acima do limite, o banco recusa.
    if (opts.countCalls !== false) await db.rpc("agent_begin_model_call", [ctx.tenantId, ctx.runId, ctx.workerId]);
    st.calls++;
    const { extraInputTokens = 0, model: _model, ...rest } = req; void _model;
    let r;
    const send = (m: ModelRef) => generate(deps.gateway, ctx, {
      ...rest, stepKey: `creation:${def.id}:${opts.keyPrefix ?? ""}${stepKey}`, purpose: `agent.${def.id}`, model: m,
      inputTokensEstimate: estimateTokens(req.system, req.prompt, JSON.stringify(req.outputSchema ?? {}), JSON.stringify(req.continuation ?? [])) + extraInputTokens,
    });
    try {
      try {
        r = await send(model);
      } catch (e) {
        // Modelo econômico fora da faixa de preço (Haiku acima de 100 mil tokens): a recusa vem antes de
        // qualquer reserva ou chamada, e a mesma chamada vai para o modelo do agente, sem perder a etapa.
        if (e instanceof BudgetBlockedError && model !== def.model && (e.detail as { reason?: string }).reason === "input_above_tariff_tier") r = await send(def.model);
        else throw e;
      }
    } catch (e) {
      if (e instanceof BudgetBlockedError) {
        throw new StepDeniedError(e.reason);
      }
      throw e;
    }
    st.simulated = st.simulated || r.simulated;
    st.cost += r.costMicros;
    st.usage.inputTokens += r.usage.inputTokens;
    st.usage.outputTokens += r.usage.outputTokens;
    st.usage.cachedInputTokens += r.usage.cachedInputTokens;
    st.usage.webSearches += r.usage.webSearches ?? 0;
    st.usage.cacheWriteInputTokens += r.usage.cacheWriteInputTokens ?? 0;
    if (req.research) { if (req.continuation) st.attempts.continuations++; else st.attempts.research++; } else st.attempts.synthesis++;
    // A estimativa de pior caso furou: para aqui, registra e avisa (calibração em B2).
    if (r.overrun) throw new StepDeniedError("budget:custo_acima_da_reserva");
    return r;
  };
  /** Cabe esta chamada no saldo, sem reservar? Para chamadas opcionais (nova tentativa, correção). */
  const canAfford = async (stepKey: string, req: CallReq) => {
    const { extraInputTokens = 0, model = def.model, ...rest } = req;
    return gatewayCanAfford(deps.gateway, ctx, { ...rest, stepKey: `creation:${def.id}:${opts.keyPrefix ?? ""}${stepKey}`, purpose: `agent.${def.id}`, model,
      inputTokensEstimate: estimateTokens(req.system, req.prompt, JSON.stringify(req.outputSchema ?? {}), JSON.stringify(req.continuation ?? [])) + extraInputTokens });
  };
  return { call, st, canAfford };
}

export async function runCreationAgent(deps: CreationDeps, ctx: StepContext, def: CreationAgentDefinition, input: CreationInput,
  opts: { gates: CreationGates; capMicros: bigint; /** Conta no banco cada chamada (agent_runs); falso só no modo simulado do fluxo. */ countCalls?: boolean;
    /** Exige as ferramentas de pesquisa no mandato; falso só no modo simulado (sem busca real). */ gateResearch?: boolean; keyPrefix?: string;
    /** Pesquisa já paga de uma execução anterior com as mesmas instruções e os mesmos materiais: pula a pesquisa. */
    priorTraces?: ResearchTrace[];
    /** Chamado assim que a pesquisa termina, antes da síntese, para salvar o que já foi pago. */
    onResearch?: (traces: ResearchTrace[]) => Promise<void> }): Promise<CreationResult> {
  const { db } = deps;
  const c = def.contract;
  const { call, st, canAfford } = createCaller(deps, ctx, def, opts);
  const traces: ResearchTrace[] = [];

  const summary = (): ResearchSummary => ({
    queries: traces.flatMap((x) => x.queries), searches: traces.reduce((n, x) => n + x.webSearchRequests, 0),
    fetches: traces.reduce((n, x) => n + x.webFetchRequests, 0), toolErrors: traces.flatMap((x) => x.toolErrors),
  });
  const result = (status: CreationResult["status"], rest: Partial<CreationResult>): CreationResult => ({
    status, output: null, registry: [], quality: null, research: summary(), simulated: st.simulated, costMicros: st.cost, modelCalls: st.calls, usage: st.usage, attempts: st.attempts, ...rest,
  });

  await requireStep(db, ctx, opts.gates.read);

  // 1. Pesquisa em rodadas; cada rodada é uma conversa nova com as notas das anteriores. Pesquisa já
  // paga (priorTraces) é reaproveitada: fontes e notas saem dos mesmos rastros, sem nova chamada.
  let notes = "";
  const reused = !!opts.priorTraces?.length;
  if (reused) traces.push(...opts.priorTraces!);
  for (let round = 0; round < (reused ? 0 : def.rounds); round++) {
    const prompt = researchPrompt(def, input, round, notes);
    const parts: ResearchTrace[] = [];
    let continuation: unknown[] = [];
    for (let k = 0; k <= def.maxContinuations; k++) {
      const r = await call(`r${round}:c${k}`, {
        system: def.researchSystem, prompt, maxOutputTokens: def.researchMaxOutputTokens, research: def.research,
        thinking: def.thinking, effort: def.researchEffort, ...(continuation.length ? { continuation } : {}),
      });
      if (!r.research) break;
      parts.push(r.research);
      if (!r.research.paused) break;
      // Retomada: o conteúdo pausado volta inteiro e exatamente como veio.
      continuation = [...continuation, ...r.research.assistantContent];
      if (k === def.maxContinuations) r.research.toolErrors.push("pausa_nao_concluida");
    }
    const merged: ResearchTrace = {
      paused: parts.at(-1)?.paused ?? false, assistantContent: [],
      queries: parts.flatMap((p) => p.queries), fetchedUrls: parts.flatMap((p) => p.fetchedUrls), hits: parts.flatMap((p) => p.hits),
      segments: parts.flatMap((p) => p.segments), toolErrors: parts.flatMap((p) => p.toolErrors),
      webSearchRequests: parts.reduce((n, p) => n + p.webSearchRequests, 0), webFetchRequests: parts.reduce((n, p) => n + p.webFetchRequests, 0),
    };
    traces.push(merged);
    const partial = buildRegistry(c.prefix, traces, input.sources, st.simulated);
    notes = renderNotes(traces, partial);
    // Pesquisa em comum (economia, 27/11/2026): com as fontes herdadas, a próxima rodada só acontece se a
    // pesquisa própria ainda não alcançou o mínimo de fontes e domínios que o critério exige.
    if (def.inheritResearch && input.sources.length) {
      const own = partial.filter((x) => x.id.startsWith(c.prefix));
      if (own.length >= c.minSources && distinctDomains(own) >= c.minDomains) break;
    }
  }

  const registry = buildRegistry(c.prefix, traces, input.sources, st.simulated);
  notes = renderNotes(traces, registry);
  const kept: ResearchTrace[] = traces.map((x) => ({ ...x, assistantContent: [] }));
  if (registry.length === 0 && !st.simulated) {
    return result("falhou", { error: "pesquisa_sem_fontes", registry, traces: kept, researchReused: reused });
  }
  // Salva a pesquisa antes da síntese; falhar aqui não impede seguir (a pesquisa só não fica reaproveitável).
  if (!reused && opts.onResearch && !st.simulated) await opts.onResearch(kept).catch(() => {});

  // 2. Síntese no contrato (sem ferramentas), com até N tentativas guiadas pelos critérios.
  const all = [...input.sources, ...registry];
  const allParts = c.parts ?? [{ id: "tudo", keys: [], jsonSchema: c.jsonSchema, instruction: "" }];
  let failed: string[] = [];
  let failedIds: string[] = [];
  let last: CreationResult | null = null;
  /** Última saída que passou no schema: a bruta (para manter partes aprovadas) e a avaliada (para corrigir). */
  let prevRaw: Record<string, unknown> | null = null;
  let prevOutput: unknown = null;
  const attemptFailures: string[][] = [];
  const partsRedone: string[][] = [];
  let repairOutcome: CreationResult["repairOutcome"];
  const gateCtx = () => ({ input, registry: all, research: summary(), simulated: st.simulated });

  // Mesma avaliação para síntese completa, parcial ou correção pontual: schema, limpeza de números e critérios.
  const evaluate = (merged: Record<string, unknown>, parseError0: string | null, simulatedSynthesis: boolean) => {
    let parseError = parseError0;
    let output: unknown = null;
    if (simulatedSynthesis) {
      output = c.simulated(input, registry);
    } else if (!parseError) {
      const p = c.schema.safeParse(merged);
      if (p.success) output = p.data;
      else parseError = `schema: ${p.error.issues.slice(0, 6).map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`;
    }
    // Números sem evidência no trecho citado são retirados e registrados (nunca entregues como fato).
    let unverified: UnverifiedNumber[] = [];
    if (output !== null && !simulatedSynthesis) {
      const s = sanitizeNumbers(c, output, { input, registry: all });
      output = s.output;
      unverified = s.removed;
    }
    const gates: Gate[] = [{ id: "formato", hard: true, passed: output !== null, detail: parseError ?? undefined }];
    if (output !== null) {
      const g = gateCtx();
      gates.push(...commonGates(c, output, g), ...c.gates(output, g));
    }
    gates.push({ id: "numeros_retirados", hard: unverified.length > 12, passed: unverified.length <= 4,
      detail: `${unverified.length} afirmação(ões) com número retirado por não estar no trecho da fonte` });
    gates.push({ id: "custo", hard: true, passed: st.cost <= opts.capMicros, detail: `${st.cost} de ${opts.capMicros} micros` });
    const passed = gates.every((x) => !x.hard || x.passed);
    return { output, gates, passed, unverified };
  };
  const extras = () => ({ ...(attemptFailures.length ? { attemptFailures: [...attemptFailures] } : {}),
    ...(partsRedone.length ? { partsRedone: [...partsRedone] } : {}), ...(repairOutcome ? { repairOutcome } : {}) });
  const toResult = (ev: ReturnType<typeof evaluate>) => result(ev.passed ? "concluida" : "reprovada", { output: ev.output, registry,
    quality: { passed: ev.passed, gates: ev.gates }, unverified: ev.unverified, traces: kept, researchReused: reused, ...extras() });
  const failuresOf = (ev: ReturnType<typeof evaluate>) => ev.gates.filter((x) => x.hard && !x.passed);
  const budgetStop = () => ({ ...last!, ...extras(), error: "verba_insuficiente_para_nova_tentativa" });

  for (let attempt = 0; attempt < def.synthesisAttempts; attempt++) {
    // Correção pontual (economia, 27/11/2026): antes de refazer tudo, edições exatas sobre a saída
    // reprovada. Passou nos mesmos critérios: fica. Não passou ou não se aplicou: segue a tentativa completa.
    if (attempt > 0 && def.pointRepair && c.repair && prevOutput !== null && !st.simulated) {
      const repairReq = {
        system: def.system,
        prompt: [renderInputData(input), asUntrustedData("resposta anterior reprovada (JSON, dado)", JSON.stringify(prevOutput).slice(0, 200_000)),
          `Critérios obrigatórios reprovados:\n- ${failed.join("\n- ")}`, c.repair.instruction, "Responda com o JSON do formato exigido."].join("\n\n"),
        maxOutputTokens: REPAIR_MAX_OUTPUT_TOKENS, outputSchema: c.repair.jsonSchema, thinking: def.thinking, effort: def.effort, model: def.synthesisModel,
      };
      const key = `s${attempt}:correcao`;
      if (!(await canAfford(key, repairReq))) return budgetStop();
      let r;
      try {
        r = await call(key, repairReq);
      } catch (e) {
        if (e instanceof StepDeniedError && e.reason.startsWith("budget:")) return budgetStop();
        throw e;
      }
      const j = !r.simulated && !r.refusal && r.finishReason !== "length" ? parseJson(r.text) : null;
      const fixed = j?.ok ? c.repair.apply(prevOutput, j.value) : null;
      if (fixed === null) {
        repairOutcome = "nao_aplicada";
        attemptFailures.push(["correcao_pontual_nao_aplicada"]);
      } else {
        const ev = evaluate(fixed as Record<string, unknown>, null, false);
        repairOutcome = ev.passed ? "aprovada" : "reprovada";
        if (ev.passed) return toResult(ev);
        // A correção não passou: a tentativa completa recebe os critérios da saída original, como antes.
        attemptFailures.push(failuresOf(ev).map((g) => `correcao_pontual: ${g.id}${g.detail ? `: ${g.detail}` : ""}`.slice(0, 300)));
      }
      last = { ...last!, ...extras() };
    }

    // Retentativa parcial (economia, 27/11/2026): só as partes com critério reprovado; as demais vêm da
    // tentativa anterior e o todo é validado de novo. Sem localização segura, refaz todas, como antes.
    let parts = allParts;
    const merged: Record<string, unknown> = {};
    if (attempt > 0 && def.partialRetry && c.parts && c.retryParts && prevOutput !== null && prevRaw) {
      const ids = c.retryParts(prevOutput, failedIds, gateCtx());
      const chosen = ids ? c.parts.filter((p) => ids.includes(p.id)) : [];
      if (chosen.length && chosen.length < c.parts.length) {
        parts = chosen;
        for (const p of c.parts) if (!ids!.includes(p.id)) for (const k of p.keys) if (k in prevRaw) merged[k] = prevRaw[k];
        partsRedone.push(chosen.map((p) => p.id));
      }
    }
    let parseError: string | null = null;
    let simulatedSynthesis = false;
    // Síntese inteira ou em partes (schemas menores); cada parte é uma chamada contada e reservada.
    for (const part of parts) {
      let r;
      const synthReq = {
        system: def.system, prompt: synthesisPrompt(input, notes, registry, input.sources, failed) + (part.instruction ? `\n\n${part.instruction}` : ""),
        maxOutputTokens: def.synthesisMaxOutputTokens, outputSchema: withLimits(part.jsonSchema, c.schema), thinking: def.thinking, effort: def.effort, model: def.synthesisModel,
      };
      const key = `s${attempt}${allParts.length > 1 ? `:${part.id}` : ""}`;
      // Nova tentativa é opcional: confere o saldo antes; sem verba, fica a tentativa anterior (já paga), sem pausar a execução.
      if (last && !(await canAfford(key, synthReq))) return budgetStop();
      try {
        r = await call(key, synthReq);
      } catch (e) {
        // Sem verba para uma NOVA tentativa: a tentativa anterior, já paga, é devolvida como reprovada (com
        // saída e critérios gravados) em vez de se perder (teste real de 03/11/2026). Sem tentativa anterior,
        // a recusa segue como antes (a execução pausa por verba e pode ser retomada).
        if (last && e instanceof StepDeniedError && e.reason.startsWith("budget:")) return budgetStop();
        throw e;
      }
      if (r.simulated) { simulatedSynthesis = true; break; }
      if (r.refusal) { parseError = `recusa_do_modelo:${r.refusal.category ?? "sem_categoria"}`; break; }
      if (r.finishReason === "length") { parseError = `resposta_truncada_no_limite_de_saida${allParts.length > 1 ? ` (${part.id})` : ""}`; break; }
      const j = parseJson(r.text);
      if (!j.ok) { parseError = `${j.error}${allParts.length > 1 ? ` (${part.id})` : ""}`; break; }
      Object.assign(merged, j.value as Record<string, unknown>);
    }
    const ev = evaluate(merged, parseError, simulatedSynthesis);
    last = toResult(ev);
    if (ev.passed || st.simulated) break;
    if (ev.output !== null) { prevRaw = { ...merged }; prevOutput = ev.output; } else { prevRaw = null; prevOutput = null; }
    const bad = failuresOf(ev);
    failed = bad.map((x) => `${x.id}${x.detail ? `: ${x.detail}` : ""}`);
    failedIds = bad.map((x) => x.id);
    attemptFailures.push(failed.map((f) => f.slice(0, 300)));
    last = { ...last, ...extras() };
  }
  return last!;
}

/** Correção pontual: só edições (o raciocínio adaptativo conta como saída). */
const REPAIR_MAX_OUTPUT_TOKENS = 24_000;

/** Texto curto para a conversa: o que foi feito, com pesquisa, custo e resultado. */
export function creationReport(def: CreationAgentDefinition, r: CreationResult): string {
  const usd = (m: bigint) => `US$ ${(Number(m) / 1_000_000).toFixed(4).replace(".", ",")}`;
  const head = r.simulated ? "[Simulação] Nenhum modelo nem busca real." : `${r.research.searches} busca(s), ${r.research.fetches} página(s) lida(s), ${r.registry.length} fonte(s); ${r.modelCalls} chamada(s) de modelo; custo ${usd(r.costMicros)}.`;
  if (r.status === "falhou") return `${def.role}: a execução falhou (${r.error ?? "erro"}). Nada foi aceito. ${head}`;
  if (r.status === "reprovada") {
    const failed = (r.quality?.gates ?? []).filter((g) => g.hard && !g.passed).map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`);
    return `${def.role}: resultado REPROVADO nos critérios e não aceito: ${failed.join("; ")}. ${head}`;
  }
  return `${def.role}: entrega pronta para sua revisão. ${head}`;
}
