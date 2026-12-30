import type pg from "pg";
import { BudgetBlockedError, generate, type GatewayDeps } from "../ai/gateway";
import type { PhaseHandler, PhaseStep } from "../control/coordinator";
import type { ControlDb } from "../control/db";
import { requireStep, StepDeniedError, type StepContext } from "../control/gate";
import { asUntrustedData } from "../policies/tool-calls";
import { drivePipeline, loadSnapshot } from "../pipeline/driver";
import { computeNext } from "../pipeline/plan";
import { loadAgentContext } from "../agents/context";
import { AGENTS, promptHash } from "../agents/registry";
import { ACTION_CREDITS } from "../billing/catalog";
import { releaseCredits, reserveCredits, settleCredits } from "../billing/service";
import { runAgentStep } from "../agents/runner";
import { diffLines, refreshSources, type SourceFetcher } from "./compliance-watch";

// Handlers das rotinas (F3) sobre o coordenador existente: cada passo revalida no banco
// estado, lease, mandato da rotina e a ferramenta usada. Nenhum handler chama publicação,
// anúncios, compras, conexões ou envio externo: essas ferramentas não existem para rotinas.

export const ROUTINE_MODEL = { provider: "anthropic", model: "claude-opus-5-5" };

export type RoutineDeps = { pool: pg.Pool; db: ControlDb; gateway: GatewayDeps; fetcher: SourceFetcher; now?: () => Date; sourceIds?: string[] };
type Target = { tenantId: string; companyId: string };
type Occurrence = { occurrence_id: string; routine_id: string; kind: string; name: string; objective: string; instructions: string; tools: string[] };
export type TaskInput = { key: string; title: string; description: string; kind: string; requiresFounder: boolean; priority: number; evidence?: object };

const TOPIC: Record<string, string> = { ideia: "a ideia", publico: "o público", oferta: "a oferta", nome: "o nome", direcao_visual: "a direção visual", voz: "a voz" };

/** Pendências da empresa, derivadas do estado persistido (determinístico, sem modelo). */
async function findPendencies(pool: pg.Pool, t: Target): Promise<TaskInput[]> {
  const out: TaskInput[] = [];
  const snap = await loadSnapshot(pool, t);
  const next = computeNext(snap);
  if (next.kind === "sem_mandato") out.push({ key: "trabalho:autorizar", title: "Autorizar o trabalho do seu cofundador", kind: "decisao", requiresFounder: true, priority: 2,
    description: "Sem autorização ativa, a criação até a prévia não avança." });
  if (next.kind === "aguardando_decisao") out.push({ key: `decisao:${next.topic}`, title: `Decidir ${TOPIC[next.topic] ?? next.topic}`, kind: "decisao", requiresFounder: true, priority: 1,
    description: "O fluxo de criação está parado esperando esta decisão." });
  if (next.kind === "em_espera") out.push({ key: "trabalho:em_espera", title: "Trabalho pausado por você", kind: "decisao", requiresFounder: true, priority: 3,
    description: "Retome quando quiser que seu cofundador continue." });
  if (next.kind === "execucao_ativa" && next.state === "paused") out.push({ key: `tarefa:pausada:${next.runId}`, title: "Retomar ou cancelar a tarefa pausada", kind: "decisao",
    requiresFounder: true, priority: 2, description: `Fase ${next.phase} pausada.` });

  const q = async (sql: string) => (await pool.query(sql, [t.tenantId, t.companyId])).rows;
  for (const s of await q("select id, version from public.build_specs where tenant_id = $1 and company_id = $2 and status = 'proposto'")) {
    out.push({ key: `escopo:${s.id}`, title: `Revisar o escopo v${s.version} do produto`, kind: "decisao", requiresFounder: true, priority: 2,
      description: "Escopo interpretado aguardando seu aceite (inclui lacunas e conformidade)." });
  }
  const [build] = await q("select id, version, status, failure, release_id from public.builds where tenant_id = $1 and company_id = $2 order by version desc limit 1");
  if (build?.status === "falhou") out.push({ key: `build:falhou:${build.id}`, title: `Construção v${build.version} falhou`, kind: "correcao", requiresFounder: true, priority: 2,
    description: String(build.failure ?? "").slice(0, 500), evidence: { build_id: build.id } });
  if (build?.release_id) {
    const { rows: [g] } = await pool.query("select public.compliance_gate($1) g", [build.release_id]);
    const { rows: [rel] } = await pool.query("select status from public.releases where id = $1", [build.release_id]);
    if (rel?.status === "built" && g?.g && !g.g.passed) {
      for (const b of g.g.blockers as { id: string; reason: string }[]) {
        out.push({ key: `compliance:${build.release_id}:${b.id}`, title: b.id === "CMP-CIENCIA" ? "Registrar ciência das pendências de conformidade" : `Bloqueio de conformidade: ${b.reason}`,
          kind: "compliance", requiresFounder: true, priority: 1, description: b.reason, evidence: { release_id: build.release_id, blocker: b.id } });
      }
    }
  }
  for (const a of await q("select id, expires_at from public.approvals where tenant_id = $1 and company_id = $2 and status = 'pending' and expires_at > now()")) {
    out.push({ key: `aprovacao:${a.id}`, title: "Decidir a aprovação de publicação pendente", kind: "aprovacao", requiresFounder: true, priority: 1,
      description: `Vence em ${new Date(a.expires_at).toISOString()}.` });
  }
  return out;
}

export function makeRoutineHandlers(deps: RoutineDeps, t: Target): Record<string, PhaseHandler> {
  const { pool, db } = deps;
  const now = deps.now ?? (() => new Date());

  const gate = (ctx: StepContext, tool: string, integration?: string) => requireStep(db, ctx, tool, integration);
  const occurrence = (state: Record<string, unknown>) => state.occ as Occurrence;

  const start: PhaseStep = async (ctx, state) => {
    await gate(ctx, "tasks.write");
    const occ = await db.rpc<Occurrence>("start_routine_run", [ctx.tenantId, ctx.runId, ctx.workerId]);
    return { ...state, occ, actions: [] };
  };

  const summarize = async (ctx: StepContext, state: Record<string, unknown>, facts: object, fallback: string) => {
    const occ = occurrence(state);
    // Com revisão por agente, o relatório usa o resultado dela: nenhuma segunda chamada de modelo.
    if (!occ.tools.includes("model.generate") || occ.tools.includes("agent.review")) return { text: fallback, simulated: false, viaModel: false };
    await gate(ctx, "model.generate", ROUTINE_MODEL.provider);
    // Objetivo e instruções do fundador e os fatos entram como DADO; a autoridade vem só do mandato.
    const prompt = [asUntrustedData("objetivo e instruções da rotina", `${occ.objective}\n${occ.instructions}`), asUntrustedData("fatos verificados", JSON.stringify(facts))].join("\n\n");
    let r;
    try {
      r = await generate(deps.gateway, ctx, {
        stepKey: `routine:${occ.kind}:summary`, purpose: `routine.${occ.kind}`, model: ROUTINE_MODEL,
        system: "Você é o cofundador de IA da empresa. Resuma o que foi feito e o que depende do fundador, em português, sem inventar fatos além dos fornecidos.",
        prompt, maxOutputTokens: 1500, inputTokensEstimate: Math.ceil(prompt.length / 3),
      });
    } catch (e) {
      // Sem verba (execução, período, mandato, conta) ou sem provedor: para de forma visível, sem rebaixar para simulação.
      if (e instanceof BudgetBlockedError) {
        throw new StepDeniedError(e.reason);
      }
      throw e;
    }
    return { text: r.simulated ? fallback : r.text, simulated: r.simulated, viaModel: true };
  };

  const report = (origin: string): PhaseStep => async (ctx, state) => {
    await gate(ctx, "report.write");
    const occ = occurrence(state);
    const facts = { tarefas: state.tasks, acoes: state.actions, compliance: state.compliance, revisao: state.agentReview };
    const fallback = String(state.fallback ?? `${occ.name}: execução concluída.`);
    const s = await summarize(ctx, state, facts, fallback);
    const body = `${s.simulated ? "[Simulação] " : ""}${occ.name}: ${s.text}`.slice(0, 7900);
    try {
      await db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, "status", body,
        { routine_id: occ.routine_id, occurrence_id: occ.occurrence_id, origin, audience: "cliente" }, s.simulated, `rotina:${occ.occurrence_id}`]);
    } catch (e) {
      if (!(e instanceof Error && e.message === "thread_not_found")) throw e;
    }
    return { ...state, summary: body, summarySimulated: s.simulated };
  };

  // --- Night Shift: pendências → tarefas → ações internas permitidas → relatório -----
  const identify: PhaseStep = async (ctx, state) => {
    await gate(ctx, "tasks.write");
    return { ...state, pending: await findPendencies(pool, t) };
  };

  const prepareTasks: PhaseStep = async (ctx, state) => {
    await gate(ctx, "tasks.write");
    const pending = state.pending as TaskInput[];
    const r = await db.rpc<{ upserted: number; closed: number }>("sync_tasks", [ctx.tenantId, ctx.runId, ctx.workerId, "night_shift", JSON.stringify(pending), true]);
    return { ...state, tasks: { abertas: pending.length, fechadas: r.closed, chaves: pending.map((p) => p.key) } };
  };

  const internalActions: PhaseStep = async (ctx, state) => {
    const occ = occurrence(state);
    const actions = [...(state.actions as object[])];
    if (occ.tools.includes("preview.expire")) {
      await gate(ctx, "preview.expire");
      const { rows } = await pool.query(
        "select id from public.previews where tenant_id = $1 and company_id = $2 and status = 'ativa' and expires_at <= $3", [t.tenantId, t.companyId, now()]);
      for (const p of rows) await pool.query("select public.end_preview($1, $2, 'expirada')", [t.tenantId, p.id]);
      actions.push({ acao: "encerrar_previas_expiradas", quantidade: rows.length });
    }
    if (occ.tools.includes("pipeline.advance")) {
      await gate(ctx, "pipeline.advance");
      // Avança a criação interna até a prévia DENTRO do mandato da conversa (fases internas);
      // o próprio driver revalida mandato, espera da empresa e fases. Nada externo acontece aqui.
      const before = computeNext(await loadSnapshot(pool, t));
      if (before.kind === "executar") {
        const r = await drivePipeline(pool, t, { workerId: `${ctx.workerId}:pipeline`, maxSteps: 7 });
        actions.push({ acao: "avancar_criacao_interna", fasesExecutadas: r.executed, parada: r.stopped.kind });
      } else {
        actions.push({ acao: "avancar_criacao_interna", fasesExecutadas: 0, parada: before.kind });
      }
    }
    const pend = state.pending as TaskInput[];
    const founder = pend.filter((p) => p.requiresFounder).map((p) => p.title);
    const fallback = nightSummary(pend.length, founder, actions as NightAction[]);
    return { ...state, actions, fallback };
  };

  // --- Revisão por agente (empresa sintética): só chama o modelo se a entrada mudou ---
  const agentReview: PhaseStep = async (ctx, state) => {
    const occ = occurrence(state);
    if (!occ.tools.includes("agent.review")) return state;
    await gate(ctx, "agent.review");
    const def = AGENTS.revisor_noturno;
    const begin = await db.rpc<{ status: string; reason?: string }>("begin_routine_agent_step", [ctx.tenantId, ctx.runId, ctx.workerId,
      def.id, def.version, promptHash(def), def.model.provider, def.model.model, def.defaultObjective, def.maxOutputTokens]);
    const fallback = String(state.fallback ?? "");
    if (begin.status === "pulada") {
      return { ...state, agentReview: { status: "pulada", motivo: begin.reason }, fallback: `${fallback} Revisão por IA não executada: só empresas fictícias nesta fase.` };
    }
    if (begin.status !== "executando") return { ...state, agentReview: { status: begin.status } };
    const context = await loadAgentContext(pool, t);
    const { rows: [last] } = await pool.query(`select context_hash from public.agent_runs where tenant_id = $1 and company_id = $2 and agent_id = $3
      and status = 'concluida' order by created_at desc limit 1`, [t.tenantId, t.companyId, def.id]);
    if (last?.context_hash === context.hash) {
      await gate(ctx, "agent.review");
      await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, "pulada", null, null, null, null, context.contextVersion, context.hash,
        "contexto_sem_mudanca", null]);
      return { ...state, agentReview: { status: "pulada", motivo: "contexto_sem_mudanca" },
        fallback: `${fallback} Revisão por IA: nada mudou desde a última revisão aceita; nenhuma chamada de modelo.` };
    }
    // Créditos (ADR 0039): a rotina que vai chamar o modelo custa 1 crédito; a que nada mudou (acima) é grátis.
    // Rotina é trabalho autônomo: sem plano em dia ou sem saldo, pula sem chamar o modelo.
    let hold: string | null = null;
    try {
      hold = (await reserveCredits(pool, { tenantId: t.tenantId, companyId: t.companyId, action: "rotina", amount: ACTION_CREDITS.rotina,
        key: `rotina:${ctx.runId}`, ref: ctx.runId, autonomous: true })).holdId;
    } catch (e) {
      const motivo = String((e as Error)?.message ?? e).split(":")[0].slice(0, 40);
      if (!["sem_creditos", "pagamento_pendente", "plano_necessario"].includes(motivo)) throw e;
      await gate(ctx, "agent.review");
      await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, "pulada", null, null, null, null, context.contextVersion, context.hash, motivo, null]);
      return { ...state, agentReview: { status: "pulada", motivo }, fallback: `${fallback} Revisão por IA não executada: ${motivo === "sem_creditos" ? "sem créditos" : motivo === "pagamento_pendente" ? "pagamento pendente" : "sem plano"}.` };
    }
    const { rows: [acc] } = await pool.query("select cap_micros from public.budget_accounts where scope = 'run' and run_id = $1", [ctx.runId]);
    const r = await runAgentStep({ pool, db, gateway: deps.gateway }, ctx, def, {
      tenantId: t.tenantId, companyId: t.companyId, objective: `${def.defaultObjective}\nObjetivo da rotina: ${occ.objective}\n${occ.instructions}`,
      capMicros: BigInt(acc?.cap_micros ?? 0), gates: { read: "agent.review", record: "agent.review", tasks: "agent.review" }, context,
    });
    if (hold) {
      if (r.status === "concluida") await settleCredits(pool, t.tenantId, hold);
      else await releaseCredits(pool, t.tenantId, hold, `rotina_${r.status}`);
    }
    const text = r.status === "concluida" && r.output ? r.output.resumo : `revisão ${r.status}`;
    return { ...state, agentReview: { status: r.status, simulada: r.simulated, custo_micros: r.costMicros.toString(), tarefas: r.tasks.created, resumo: text },
      fallback: `${fallback} Revisão por IA (${def.model.model}${r.simulated ? ", simulada" : ""}): ${text}` };
  };

  // --- Monitoramento de compliance -----------------------------------------------
  const checkSources: PhaseStep = async (ctx, state) => {
    await gate(ctx, "compliance.fetch", deps.fetcher.real ? "http" : "simulado");
    const sources = await refreshSources(pool, deps.fetcher, now(), deps.sourceIds);
    return { ...state, sources: sources.map((s) => ({ ...s, checkedAt: s.checkedAt ? new Date(s.checkedAt).toISOString() : null })) };
  };

  const compareSources: PhaseStep = async (ctx, state) => {
    await gate(ctx, "tasks.write");
    const sources = state.sources as { id: string; title: string; url: string; latestHash: string | null; latestOk: boolean | null }[];
    const disabled = deps.fetcher.disabled === true;
    const result: { fonte: string; resultado: string }[] = [];
    for (const s of sources) {
      const { rows: [base] } = await pool.query(
        `select current_hash from public.compliance_findings where tenant_id = $1 and company_id = $2 and source_id = $3 and kind <> 'fonte_indisponivel'
         order by detected_at desc limit 1`, [t.tenantId, t.companyId, s.id]);
      if (s.latestOk === null) {
        result.push({ fonte: s.id, resultado: "ainda não consultada (consulta externa desligada neste ambiente); nada concluído" });
        continue;
      }
      if (!s.latestOk) {
        await db.rpc("record_compliance_finding", [ctx.tenantId, ctx.runId, ctx.workerId, s.id, "fonte_indisponivel", base?.current_hash ?? null,
          `indisponivel:${now().toISOString().slice(0, 10)}`, "[]", null]);
        result.push({ fonte: s.id, resultado: "indisponível (lacuna registrada; nada concluído)" });
        continue;
      }
      // A fonte respondeu: lacunas de indisponibilidade anteriores ficam encerradas (histórico mantido).
      await db.rpc("close_unavailable_findings", [ctx.tenantId, ctx.runId, ctx.workerId, s.id]);
      if (!base) {
        await db.rpc("record_compliance_finding", [ctx.tenantId, ctx.runId, ctx.workerId, s.id, "linha_de_base", null, s.latestHash, "[]", null]);
        result.push({ fonte: s.id, resultado: "linha de base registrada" });
        continue;
      }
      if (base.current_hash === s.latestHash) {
        result.push({ fonte: s.id, resultado: "sem alteração" });
        continue;
      }
      const { rows: texts } = await pool.query("select content_hash, text from public.compliance_source_versions where source_id = $1 and content_hash = any($2)",
        [s.id, [base.current_hash, s.latestHash]]);
      const before = texts.find((x) => x.content_hash === base.current_hash)?.text ?? "";
      const after = texts.find((x) => x.content_hash === s.latestHash)?.text ?? "";
      const changes = diffLines(before, after);
      await db.rpc("record_compliance_finding", [ctx.tenantId, ctx.runId, ctx.workerId, s.id, "possivel_mudanca", base.current_hash, s.latestHash,
        JSON.stringify(changes), { key: `compliance:fonte:${s.id}:${s.latestHash}`, title: `Possível mudança em ${s.title}`,
          description: `A página oficial mudou desde a última revisão (${s.url}). Revisar se há alteração legal aplicável; não houve mudança automática em termos ou práticas. Pode exigir avaliação profissional.` }]);
      result.push({ fonte: s.id, resultado: `possível mudança (${changes.length} trecho(s) alterado(s)); tarefa de revisão criada` });
    }
    const mudancas = result.filter((r) => r.resultado.startsWith("possível mudança")).length;
    const indisponiveis = result.filter((r) => r.resultado.startsWith("indisponível")).map((r) => r.fonte);
    const consultadas = sources.filter((x) => x.latestOk).length;
    const nota = disabled ? " Consulta externa desligada neste ambiente: usado só o último resultado em cache." : "";
    return { ...state, compliance: result, fallback: `${consultadas} de ${sources.length} fonte(s) oficial(is) revisada(s); ${mudancas} possível(is) mudança(s) para revisão humana.` +
      `${indisponiveis.length ? ` Indisponíveis agora (lacuna registrada, nada concluído): ${indisponiveis.join(", ")}.` : ""}${nota}` };
  };

  // --- Rotina personalizada: objetivo do fundador → relatório interno ---------------
  const custom: PhaseStep = async (ctx, state) => {
    await gate(ctx, "tasks.write");
    const pending = await findPendencies(pool, t);
    return { ...state, pending, fallback: `Objetivo: ${occurrence(state).objective}. ${pending.length} pendência(s) atual(is) consideradas.` };
  };

  return {
    night_shift: { steps: [start, identify, prepareTasks, internalActions, agentReview, report("night_shift")] },
    compliance_monitor: { steps: [start, checkSources, compareSources, report("compliance_monitor")] },
    custom: { steps: [start, custom, report("rotina")] },
  };
}

type NightAction = { acao: string; quantidade?: number; fasesExecutadas?: number };
const plural = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/** Resumo do turno da noite em frases para o fundador (antes saía JSON cru na conversa, visto em 06/12/2026). */
export function nightSummary(pendencias: number, doFundador: string[], actions: NightAction[]): string {
  const p = pendencias === 0 ? "Nenhuma pendência encontrada" : `${plural(pendencias, "pendência encontrada", "pendências encontradas")}`;
  const voce = doFundador.length ? `; dependem de você: ${doFundador.slice(0, 5).join("; ")}` : "";
  const feitos = actions.map((a) => {
    if (a.acao === "encerrar_previas_expiradas") {
      const n = a.quantidade ?? 0;
      return n === 0 ? "nenhuma prévia vencida para encerrar" : `encerrei ${plural(n, "prévia vencida", "prévias vencidas")}`;
    }
    if (a.acao === "avancar_criacao_interna") {
      const n = a.fasesExecutadas ?? 0;
      return n === 0 ? "a criação não tinha etapa pendente" : `avancei ${plural(n, "etapa", "etapas")} da criação`;
    }
    return null;
  }).filter((x): x is string => !!x);
  const acoes = feitos.length ? ` ${feitos.join("; ").replace(/^./, (c) => c.toUpperCase())}.` : "";
  return `${p}${voce}.${acoes}`;
}
