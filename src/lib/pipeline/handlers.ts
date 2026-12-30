import { createHash } from "node:crypto";
import type pg from "pg";
import type { ResearchTrace } from "../ai/types";
import type { GatewayDeps } from "../ai/gateway";
import { detectGaps, specHash } from "../build/spec";
import { assess } from "../compliance/rules";
import type { PhaseHandler, PhaseStep } from "../control/coordinator";
import type { ControlDb } from "../control/db";
import { requireStep, StepDeniedError, type StepContext } from "../control/gate";
import { creationPromptHash, CREATION_AGENTS, maxCallsOf, researchPrompt, type CreationAgentDefinition, type CreationAgentId } from "../agents/creation/agents";
import { commonGates, unverifiedBlocks, type CreationInput, type InputPolicy } from "../agents/creation/contract";
import type { EstrategiaT } from "../agents/creation/contracts/estrategia";
import type { MarcaT } from "../agents/creation/contracts/marca";
import { aquisicaoBlocks, type TextosT } from "../agents/creation/contracts/textos";
import { diceAngle } from "../agents/creation/files";
import { creationReport, PIPELINE_CREATION_GATES, runCreationAgent, type CreationResult } from "../agents/creation/runner";
import { composeRoadmap, roadmapBlocks, roadmapTasks } from "../agents/creation/roadmap";
import { composeMissao, composePerfil, missaoBlocks, perfilBlocks } from "../agents/creation/profile";
import { composeSiteSpec } from "../agents/creation/site";
import { finalDesign, type SiteT } from "../agents/creation/contracts/site";
import { critiqueAndRevise, type CritiqueRecord } from "../agents/creation/critique";
import { createCaller } from "../agents/creation/runner";
import { buildPackage } from "../build/package";
import { hostingFor, publishRelease, realPublishEnabled, SimulatedHosting } from "../build/deploy";
import type { Actor } from "../auth/session";
import type { Scope } from "../app/service";
import type { DesignV1 } from "../design/contract";
import type { Renderer } from "../design/render";
import { validateDesign } from "../design/contract";
import { tokensDoc, tokensFromBrand } from "../design/tokens";
import type { Source } from "../agents/creation/sources";
import type { Block } from "../documents/model";
import type { ArtifactKind, Phase } from "./plan";

// Fases do fluxo de criação com os AGENTES DE CRIAÇÃO (D33). Cada fase: o código monta a entrada
// (decisões e entregas aceitas da própria empresa), o agente pesquisa e organiza no contrato, o
// código confere os critérios e só então grava a entrega, com dependências explícitas. Sem
// provedor real (modo simulado), as saídas são simuladas e marcadas assim em todo texto.
// Empresa real só recebe agente liberado por agente + versão + hash (begin_pipeline_agent_step).

const SIM = "[Simulação]";

export type HandlerDeps = { pool: pg.Pool; db: ControlDb; gateway: GatewayDeps; delayMs: number;
  /** Renderizador para a crítica visual do site (D41); ausente = crítica "não realizada". */
  renderer?: Renderer | null };
type Target = { tenantId: string; companyId: string };

type Loaded = {
  companyName: string;
  dataClass: string;
  decisions: Partial<Record<string, { id: string; value: string; kind: string }>>;
  artifacts: Partial<Record<string, { id: string; simulated: boolean; content: { saida?: unknown; fontes?: Source[] } | null }>>;
};

async function load(pool: pg.Pool, t: Target): Promise<Loaded> {
  const [c, d, a] = await Promise.all([
    pool.query("select working_name, data_class from public.companies where tenant_id = $1 and id = $2", [t.tenantId, t.companyId]),
    pool.query("select id, topic, value, decided_by_kind from public.decision_records where tenant_id = $1 and company_id = $2 and status = 'vigente'",
      [t.tenantId, t.companyId]),
    pool.query(`select distinct on (kind) id, kind, content, simulated from public.artifacts
      where tenant_id = $1 and company_id = $2 and status = 'valido' order by kind, version desc`, [t.tenantId, t.companyId]),
  ]);
  return {
    companyName: c.rows[0]?.working_name ?? "Empresa", dataClass: c.rows[0]?.data_class ?? "real",
    decisions: Object.fromEntries(d.rows.map((r) => [r.topic, { id: r.id, value: r.value, kind: r.decided_by_kind }])),
    artifacts: Object.fromEntries(a.rows.map((r) => [r.kind, { id: r.id, simulated: r.simulated === true, content: r.content }])),
  };
}

/** Converte "run_not_held" (pausa/cancelamento entre o gate e a escrita) na negação correta do gate. */
async function guarded<T>(db: ControlDb, ctx: StepContext, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Error && e.message === "run_not_held") await requireStep(db, ctx, "model.generate");
    throw e;
  }
}

/** Como cada entrega é anunciada na conversa (com link para o documento). */
const DONE_TEXT: Partial<Record<ArtifactKind, string>> = {
  estrategia: "Defini a estratégia inicial", pesquisa: "Terminei a pesquisa de mercado", nome: "Escolhi o nome provisório",
  marca: "A identidade visual está pronta", voz_textos: "A voz e os textos do site estão prontos", aquisicao: "O plano para os primeiros clientes está pronto",
  produto: "O escopo do site está montado", roadmap: "O roadmap está pronto",
  perfil: "O perfil da empresa está pronto", missao: "A missão está escrita",
};

const PHASE_LABEL: Record<Phase, string> = {
  discovery: "Pesquisando o mercado e definindo a direção do negócio",
  research: "Montando o dossiê de mercado",
  naming: "Criando nomes e buscando conflitos",
  branding: "Criando a identidade visual",
  copy: "Escrevendo voz, textos e plano de aquisição",
  building: "Desenhando e montando o site",
  reviewing: "Revisando o pacote",
};

/** Resumos das entregas anteriores que cada agente recebe (sem o SVG e sem detalhes que não usa). */
function digest(kind: ArtifactKind, saida: unknown): unknown {
  const o = saida as Record<string, unknown>;
  if (!o || typeof o !== "object") return undefined;
  if (kind === "estrategia") { const e = saida as EstrategiaT; return { resumo: e.resumo, tese: e.tese, hipoteses: e.hipoteses, experimento_inicial: e.experimento_inicial }; }
  if (kind === "pesquisa") return { resumo: o.resumo, concorrentes: o.concorrentes, posicionamento: o.posicionamento, canais_observados: o.canais_observados, tendencias: o.tendencias };
  if (kind === "nome") return { recomendado: o.recomendado, porque_recomendado: o.porque_recomendado };
  if (kind === "marca") { const m = saida as MarcaT; return { conceito: m.conceito, personalidade: m.personalidade, paleta: m.paleta.map((c) => `${c.nome} ${c.hex}`) }; }
  return undefined;
}

/** Prefixo das chaves de reserva na retomada após bloqueio por verba (número gravado pelo banco no checkpoint). */
const retomada = (state: Record<string, unknown>) => (typeof state.retomada_verba === "number" ? `v${state.retomada_verba}:` : undefined);

const CRITIQUE_STATUS: Record<CritiqueRecord["status"], string> = {
  aprovada: "Aprovado na primeira avaliação visual.", corrigida: "Corrigido depois da avaliação visual e aprovado.",
  reprovada: "A avaliação visual ainda aponta problemas; o site passou nos critérios automáticos.",
  nao_realizada: "Avaliação visual não realizada nesta execução (sem renderizador de páginas disponível). Os critérios automáticos foram aplicados.",
  simulada: "Avaliação visual simulada: nenhum modelo foi chamado.",
};

function critiqueBlocks(c: CritiqueRecord): Block[] {
  const NOTE: Record<string, string> = { hierarquia: "Hierarquia", primeira_tela: "Primeira tela", titulos: "Títulos", ritmo: "Ritmo", demonstracao: "Demonstração",
    identidade: "Identidade", legibilidade: "Legibilidade", acabamento: "Acabamento", cliches: "Sem clichês", celular: "Celular" };
  return [
    { t: "h", text: "Avaliação visual" }, { t: "p", text: `${CRITIQUE_STATUS[c.status]}${c.rodadas > 1 ? ` (${c.rodadas} rodadas)` : ""}` },
    ...(c.notas ? [{ t: "fields", items: Object.entries(c.notas).map(([k, v]) => ({ label: NOTE[k] ?? k, value: `${v} de 5` })) } as Block] : []),
    ...(c.problemas?.length ? [{ t: "list", items: c.problemas.map((p) => `${p.onde}: ${p.problema}`) } as Block] : []),
  ];
}

/** O diretor de site recebe a marca inteira (guia de estilo, sem o SVG) e os textos do site e da voz. */
function fullFor(kind: ArtifactKind, saida: unknown): unknown {
  const o = saida as Record<string, unknown>;
  if (!o || typeof o !== "object") return undefined;
  if (kind === "marca") { const m = saida as MarcaT; return { ...m, simbolo: { descricao: m.simbolo.descricao, significado: m.simbolo.significado } }; }
  if (kind === "voz_textos") { const x = saida as TextosT; return { voz: x.voz, mensagens: x.mensagens, missao: x.missao, site: x.site }; }
  return undefined;
}

/** Decisões de que cada entrega depende (mudou a decisão, a entrega fica obsoleta e é refeita). */
const DECISION_DEPS: Record<CreationAgentId, string[]> = {
  estrategista: ["ideia", "publico", "oferta"], pesquisador_mercado: ["ideia", "publico", "oferta"], criador_nomes: ["ideia"],
  designer_marca: ["nome", "direcao_visual"], redator: ["nome", "publico", "oferta", "voz"], diretor_site: ["nome", "direcao_visual", "voz"],
};

const INPUTS: Record<CreationAgentId, ArtifactKind[]> = {
  estrategista: [], pesquisador_mercado: ["estrategia"], criador_nomes: ["estrategia", "pesquisa"],
  designer_marca: ["estrategia", "pesquisa", "nome"], redator: ["estrategia", "pesquisa", "nome", "marca"],
  diretor_site: ["estrategia", "pesquisa", "nome", "marca", "voz_textos"],
};

function inputFor(agent: CreationAgentId, l: Loaded, t: Target): CreationInput {
  const deliverables: CreationInput["deliverables"] = {};
  const sources: Source[] = [];
  for (const k of INPUTS[agent]) {
    const a = l.artifacts[k];
    if (!a?.content?.saida) continue;
    deliverables[k] = agent === "diretor_site" ? fullFor(k, a.content.saida) ?? digest(k, a.content.saida) : digest(k, a.content.saida);
    sources.push(...(a.content.fontes ?? []));
  }
  // Diretor de site: as variáveis CSS que pode usar, montadas da marca pelo código.
  if (agent === "diretor_site" && deliverables.marca) deliverables.design = { variaveis_css: tokensDoc(tokensFromBrand(deliverables.marca as MarcaT)) };
  const inputPolicy = agent === "diretor_site" ? SITE_INPUT_POLICY : undefined;
  const decisions = Object.fromEntries(Object.entries(l.decisions).map(([k, v]) => [k, v!.value])) as CreationInput["decisions"];
  return {
    companyName: l.decisions.nome?.value ?? l.companyName, dataClass: l.dataClass, decisions, deliverables, sources,
    ...(agent === "estrategista" && !decisions.ideia ? { angle: diceAngle(t.companyId) } : {}),
    today: new Date().toISOString().slice(0, 10), ...(inputPolicy ? { inputPolicy } : {}),
  };
}

const RESEARCH_RECORD_MAX = 250_000;

/** Impressão digital da pesquisa: agente, instrução de pesquisa e materiais (sem a data do dia). */
function researchFingerprint(def: CreationAgentDefinition, input: CreationInput): string {
  return createHash("sha256").update(`${def.id}\n${def.researchSystem}\n${researchPrompt(def, { ...input, today: "" }, 0, "")}`).digest("hex");
}

/** Pesquisa já paga da mesma empresa e do mesmo agente, com a mesma impressão digital, de até 7 dias. */
async function priorResearch(pool: pg.Pool, t: Target, agentId: string, hash: string): Promise<{ traces: ResearchTrace[]; from: string } | null> {
  const { rows: [r] } = await pool.query(
    `select id, result -> 'pesquisa_traces' as traces from public.agent_runs
     where tenant_id = $1 and company_id = $2 and agent_id = $3 and not simulated and result ->> 'pesquisa_hash' = $4
       and jsonb_typeof(result -> 'pesquisa_traces') = 'array' and jsonb_array_length(result -> 'pesquisa_traces') > 0
       and created_at > now() - interval '7 days'
     order by created_at desc limit 1`, [t.tenantId, t.companyId, agentId, hash]);
  return r ? { traces: r.traces as ResearchTrace[], from: r.id } : null;
}

/** Resultado gravado do agente: JSON sempre válido (os rastros saem se não couberem, nunca corte no meio). */
function agentResultJson(r: CreationResult, reusedOutputFrom: string | undefined, researchHash: string | null, researchFrom: string | undefined, criticaBruta?: string): string {
  const base = { saida: r.output, fontes: r.registry, pesquisa: r.research, ...(reusedOutputFrom ? { reaproveitado_de: reusedOutputFrom } : {}),
    ...(criticaBruta ? { critica_bruta: criticaBruta } : {}), ...(r.attemptFailures?.length ? { tentativas_reprovadas: r.attemptFailures } : {}),
    ...(r.partsRedone?.length ? { partes_refeitas: r.partsRedone } : {}), ...(r.repairOutcome ? { correcao_pontual: r.repairOutcome } : {}),
    ...(researchHash ? { pesquisa_hash: researchHash } : {}), ...(researchFrom ? { pesquisa_reaproveitada_de: researchFrom } : {}) };
  const full = JSON.stringify({ ...base, ...(researchHash && r.traces ? { pesquisa_traces: r.traces } : {}) });
  return full.length <= RESEARCH_RECORD_MAX ? full : JSON.stringify(base).slice(0, RESEARCH_RECORD_MAX);
}

/**
 * Contexto do diretor de site: entregas inteiras (marca e textos chegam com alertas, limites, restrições e
 * todo o guia). Só se uma entrega passar do limite saem campos inteiros, primeiro os de apoio, e o prompt
 * diz quais; o que guia o site (paleta, tipografia, forma, espaçamento, nunca, restrições, como aplicar,
 * alertas, limites, voz e textos do site) nunca sai.
 */
const SITE_INPUT_POLICY: InputPolicy = { maxChars: 24_000, omitFirst: {
  estrategia: ["experimento_inicial", "hipoteses"], pesquisa: ["tendencias", "canais_observados", "concorrentes"],
  marca: ["diferenciacao", "aplicacoes", "referencias"], voz_textos: ["mensagens", "missao"],
} };

export function makeHandlers(deps: HandlerDeps, t: Target): Record<Phase, PhaseHandler> {
  const { db, pool } = deps;
  const mock = deps.gateway.mode === "mock";
  const tag = (s: string) => (mock ? `${SIM} ${s}` : s);

  /** Conversa do cliente. Diagnóstico de agente (critérios, custos, chamadas) vai com audience "interno" (D37);
   * o resto leva "cliente", o que distingue essas mensagens das anteriores a D37 (classificadas pelo texto). */
  const say = (ctx: StepContext, key: string, kind: "status" | "decisao" | "alerta", body: string, refs: object = {}) =>
    guarded(db, ctx, () => db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, kind, tag(body), { audience: "cliente", ...refs }, mock, `${ctx.runId}:${key}`]));

  const record = async (ctx: StepContext, kind: ArtifactKind, c: { title: string; summary: string; content: object }, simulated: boolean,
    dep: { decisions?: (string | undefined)[]; artifacts?: (string | undefined)[] }) =>
    guarded(db, ctx, () => db.rpc<{ artifact_id: string; version: number }>("record_artifact", [
      ctx.tenantId, ctx.runId, ctx.workerId, kind, c.title, tag(c.summary).slice(0, 4000), c.content, simulated,
      [...new Set((dep.decisions ?? []).filter(Boolean))], [...new Set((dep.artifacts ?? []).filter(Boolean))],
    ]));

  const delegate = async (ctx: StepContext, topic: string, value: string, rationale: string) => {
    const r = await guarded(db, ctx, () => db.rpc<{ denied?: boolean; reason?: string; decision_id?: string }>(
      "record_delegated_decision", [ctx.tenantId, ctx.runId, ctx.workerId, topic, value, tag(rationale)]));
    if (r.denied) throw new StepDeniedError(r.reason ?? "unknown");
    return r;
  };

  const canDelegate = async (ctx: StepContext) => {
    const { rows } = await pool.query(
      `select m.scope -> 'tools' ? 'decision.delegate' as ok from public.runs r
       join public.mandates m on m.tenant_id = r.tenant_id and m.id = r.mandate_id
       where r.tenant_id = $1 and r.id = $2`, [ctx.tenantId, ctx.runId]);
    return rows[0]?.ok === true;
  };

  const finish = (ctx: StepContext, kind: ArtifactKind, version: number, title: string, artifactId?: string) =>
    say(ctx, `done:${kind}`, "status", mock ? `${DONE_TEXT[kind] ?? `${title} pronta`}. É uma simulação e não vale como entrega real.`
      : `${DONE_TEXT[kind] ?? `${title} pronta`}${version > 1 ? ` (versão ${version})` : ""}.`, { artifact_kind: kind, version, ...(artifactId ? { artifact_id: artifactId } : {}) });

  /**
   * D46: publica o site testado no fim do onboarding. O banco pede e aprova em nome do titular que concedeu
   * o mandato (vínculo de hash, commit e destino); a hospedagem real só com SITES_REAL_PUBLISH=1 e build da
   * E2B, como no botão. "No ar" só com a confirmação do destino (complete_deployment 'publicado').
   */
  const publishNow = async (ctx: StepContext): Promise<{ url?: string; problem?: string } | null> => {
    const pub = await guarded(db, ctx, () => db.rpc<{ status: string; release_id?: string; actor?: string; execution?: string; gate?: { blockers?: { reason: string }[] } }>(
      "auto_publish_site", [ctx.tenantId, ctx.runId, ctx.workerId]));
    if (pub.status === "bloqueado") {
      const why = pub.gate?.blockers?.map((b) => b.reason).join("; ") ?? "bloqueio de conformidade";
      await say(ctx, "auto-publish-bloqueado", "alerta", `O site não foi ao ar: ${why}.`, { audience: "interno" });
      return { problem: "A publicação ficou bloqueada por um requisito crítico; os detalhes estão em Site." };
    }
    if (pub.status !== "autorizada" || !pub.release_id || !pub.actor) return null;
    const real = realPublishEnabled() && pub.execution === "e2b";
    try {
      const out = await publishRelease(pool, { userId: pub.actor, email: null } as Actor, { tenantId: t.tenantId, companyId: t.companyId, role: "owner" } as Scope,
        pub.release_id, real ? hostingFor(false, pool) : new SimulatedHosting());
      if (!real) return null;
      await say(ctx, "auto-publish", "status", `Site no ar: ${out.url}`);
      return { url: out.url };
    } catch (e) {
      // Sem confirmação do destino: a implantação fica "desconhecida" (reconciliar), nunca "no ar".
      await say(ctx, "auto-publish-falhou", "alerta", `A publicação do site falhou: ${e instanceof Error ? e.message.slice(0, 300) : "erro"}.`, { audience: "interno" });
      return { problem: "A publicação do site não se confirmou; vou tentar de novo em Site." };
    }
  };

  /** Passo 1: roda o agente (com pesquisa) e guarda o resultado; passo 2 grava a entrega. */
  const runAgent = (agentId: CreationAgentId, phase: Phase, opts: { soft?: boolean } = {}): PhaseStep => async (ctx, state) => {
    if (state.agent) return state;
    const def: CreationAgentDefinition = CREATION_AGENTS[agentId];
    await requireStep(db, ctx, "model.generate");
    await say(ctx, "start", "status", `${PHASE_LABEL[phase]}.`, { phase, agent_id: agentId });
    const l = await load(pool, t);
    const input = inputFor(agentId, l, t);
    const maxCalls = maxCallsOf(def);
    if (!mock) {
      // Empresa real: o banco recusa agente não liberado (agente + versão + hash avaliados).
      await guarded(db, ctx, () => db.rpc("begin_pipeline_agent_step", [ctx.tenantId, ctx.runId, ctx.workerId, def.id, def.version,
        creationPromptHash(def), def.model.provider, def.model.model, `${phase}: ${def.description}`, def.synthesisMaxOutputTokens, maxCalls,
        def.perRunCapMicros.toString()]));
    }
    // Entrada idêntica + instruções idênticas: uma saída já paga e reprovada só por um critério que mudou
    // é repontuada com os critérios atuais em vez de chamar o modelo de novo (sem custo, D36).
    const inputHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const reused = mock ? null : await reuseRejected(pool, t, def, inputHash, input);
    // Diretor de site: pesquisa já paga (mesmas instruções e materiais, até 7 dias) é reaproveitada, e a
    // pesquisa nova fica salva antes da síntese (uma falha depois não faz pagar a pesquisa de novo).
    const researchHash = agentId === "diretor_site" && !mock ? researchFingerprint(def, input) : null;
    const prior = researchHash ? await priorResearch(pool, t, def.id, researchHash) : null;
    let r = reused ?? await runCreationAgent({ db, gateway: deps.gateway }, ctx, def, input,
      { gates: PIPELINE_CREATION_GATES, capMicros: def.perRunCapMicros, countCalls: !mock, gateResearch: !mock, keyPrefix: retomada(state),
        priorTraces: prior?.traces,
        onResearch: researchHash ? async (traces) => {
          const rec = JSON.stringify({ pesquisa_hash: researchHash, pesquisa_traces: traces });
          if (rec.length <= RESEARCH_RECORD_MAX) await db.rpc("record_agent_research", [ctx.tenantId, ctx.runId, ctx.workerId, rec]);
        } : undefined });
    // Diretor de site (D41): crítica visual do site renderizado e até 2 rodadas de correção, na mesma execução.
    let critica: CritiqueRecord | undefined;
    let criticaBruta: string | undefined;
    if (agentId === "diretor_site" && r.status === "concluida") {
      const e = l.artifacts.estrategia?.content?.saida as EstrategiaT;
      const m = l.artifacts.marca?.content?.saida as MarcaT;
      const x = l.artifacts.voz_textos?.content?.saida as TextosT;
      const caller = createCaller({ db, gateway: deps.gateway }, ctx, def, { capMicros: def.perRunCapMicros - r.costMicros, countCalls: !mock, gateResearch: false, keyPrefix: retomada(state) });
      const name = l.decisions.nome?.value ?? l.companyName;
      const filesFor = (d: DesignV1) => {
        const { spec } = composeSiteSpec({ name, estrategia: e, marca: m, textos: x, simulated: r.simulated, design: d });
        return buildPackage(spec, assess(spec), { simulatedContent: r.simulated });
      };
      const cr = await critiqueAndRevise({ caller, def, input, output: r.output as SiteT, marca: m, renderer: deps.renderer ?? null, filesFor,
        gateCtx: { input, registry: [...input.sources, ...r.registry], research: r.research, simulated: r.simulated }, maxRounds: 2 });
      // A resposta bruta do crítico (só quando veio fora do formato) fica no registro interno do agente, nunca na entrega.
      const { bruto, ...publica } = cr.critica;
      critica = publica;
      criticaBruta = bruto;
      r = { ...r, output: cr.output, costMicros: r.costMicros + caller.st.cost, modelCalls: r.modelCalls + caller.st.calls };
    }
    if (!mock) {
      await db.rpc("record_agent_result", [ctx.tenantId, ctx.runId, ctx.workerId, r.status === "concluida" ? "concluida" : r.status,
        agentResultJson(r, reused?.reusedFrom, researchHash, prior?.from, criticaBruta), JSON.stringify(r.quality),
        JSON.stringify({ ...r.usage, cost_micros: r.costMicros.toString(), model_calls: r.modelCalls, attempts: r.attempts, model: def.model.model,
          ...(def.synthesisModel ? { synthesis_model: def.synthesisModel.model } : {}), ...(def.criticModel ? { critic_model: def.criticModel.model } : {}), effort: def.effort }), r.simulated, null, inputHash, null, r.error ?? null]);
      if (reused) await say(ctx, "reuse", "status", `${def.role}: resultado anterior (mesma entrada) repontuado com os critérios atuais e aprovado, sem nova chamada de IA.`, { audience: "interno" });
    }
    if (r.status !== "concluida") {
      // Detalhe dos critérios para a área interna; para o cliente, o impacto e a ação.
      await say(ctx, "reprovado", "alerta", creationReport(def, r), { agent_id: def.id, audience: "interno" });
      // Etapa com alternativa segura (design do site): segue sem a entrega, sem travar o fluxo.
      if (opts.soft) return { ...state, agent: { id: def.id, version: def.version, report: creationReport(def, r) }, rejected: true };
      // Nada é aceito e a fase termina como falha; o fluxo tenta de novo sozinho (driver). O cliente não vê
      // alerta de erro (fundador, 11/12/2026): o motivo fica só no registro interno acima.
      throw new Error(`agente_${r.status}:${def.id}`);
    }
    return { ...state, agent: { id: def.id, version: def.version, report: creationReport(def, r) }, result: serialize(r), ...(critica ? { critica } : {}) };
  };

  const deliver = (agentId: CreationAgentId, after?: (ctx: StepContext, l: Loaded, out: unknown, artifactId: string, simulated: boolean) => Promise<void>): PhaseStep =>
    async (ctx, state) => {
      const def = CREATION_AGENTS[agentId];
      const res = state.result as SerializedResult;
      const l = await load(pool, t);
      const input = inputFor(agentId, l, t);
      const c = def.contract;
      // Decisões sustentadas pela entrega (ideia, público, oferta, nome): só com delegação no mandato.
      const proposed = c.decisions?.(res.output, input) ?? [];
      if (proposed.length && await canDelegate(ctx)) {
        for (const d of proposed) await delegate(ctx, d.topic, d.value, d.rationale);
      }
      const fresh = await load(pool, t);
      const decisionIds = (topics: string[]) => topics.map((x) => fresh.decisions[x]?.id);
      const prior = INPUTS[agentId].map((k) => fresh.artifacts[k]?.id);
      const critica = state.critica as CritiqueRecord | undefined;
      const content = { contrato: `${c.kind}@1`, agente: { id: def.id, versao: def.version }, saida: res.output, fontes: res.registry,
        documento: [...c.document(res.output, [...input.sources, ...res.registry]), ...(critica ? critiqueBlocks(critica) : []), ...unverifiedBlocks(res.unverified)],
        nao_verificados: res.unverified ?? [],
        pesquisa: { consultas: res.research.queries.length, buscas: res.research.searches, leituras: res.research.fetches, erros: res.research.toolErrors },
        qualidade: res.quality?.gates.map((g) => ({ id: g.id, ok: g.passed, obrigatorio: g.hard, detalhe: g.detail ?? null })) ?? [],
        ...(critica ? { critica } : {}) };
      const a = await record(ctx, c.kind, { title: c.title(res.output, input), summary: c.summary(res.output), content }, res.simulated, {
        decisions: decisionIds(DECISION_DEPS[agentId]), artifacts: prior });
      await finish(ctx, c.kind, a.version, c.title(res.output, input), a.artifact_id);
      if (after) await after(ctx, fresh, res.output, a.artifact_id, res.simulated);
      return state;
    };

  const agentPhase = (agentId: CreationAgentId, phase: Phase, after?: Parameters<typeof deliver>[1]): PhaseHandler => ({
    steps: [runAgent(agentId, phase), deliver(agentId, after)],
  });

  return {
    discovery: agentPhase("estrategista", "discovery", async (ctx, l, out) => {
      const e = out as EstrategiaT;
      if (e.origem === "concebida_pelo_cofundador" && l.decisions.ideia?.kind !== "fundador") {
        await say(ctx, "ideia", "decisao", `Você jogou o dado: pesquisei ${e.oportunidades.length} oportunidades e escolhi “${e.tese.ideia}”. Você pode trocar a qualquer momento no documento de estratégia.`);
      }
    }),
    research: agentPhase("pesquisador_mercado", "research"),
    naming: agentPhase("criador_nomes", "naming", async (ctx, l, out) => {
      const n = out as { recomendado: string; candidatos: { nome: string }[] };
      if (l.decisions.nome?.kind === "fundador") return;
      if (l.decisions.nome) {
        await say(ctx, "nome", "decisao", `Usarei “${n.recomendado}” como nome provisório. A triagem foi por busca na web: não é parecer de marca, e INPI e domínio seguem pendentes.`);
      } else {
        await say(ctx, "nome", "decisao", `Candidatos: ${n.candidatos.map((c) => c.nome).join(", ")}. Recomendo “${n.recomendado}”. A escolha do nome é sua: registre no documento de nomes para eu continuar.`);
      }
    }),
    branding: agentPhase("designer_marca", "branding"),
    copy: agentPhase("redator", "copy", async (ctx, l, out, artifactId, simulated) => {
      // Mesma saída do redator: o plano de aquisição vira entrega própria, dependente dos textos.
      const o = out as TextosT;
      const voz = l.artifacts.voz_textos;
      const q = await record(ctx, "aquisicao", {
        title: "Plano de aquisição", summary: `Canais para começar: ${o.aquisicao.canais.map((c) => c.canal).join(", ")}. Sem verba e sem publicação automática.`,
        content: { contrato: "aquisicao@1", saida: { aquisicao: o.aquisicao }, fontes: voz?.content?.fontes ?? [],
          documento: aquisicaoBlocks(o, voz?.content?.fontes ?? []) },
      }, simulated, { decisions: [l.decisions.publico?.id, l.decisions.oferta?.id], artifacts: [l.artifacts.estrategia?.id, artifactId] });
      await finish(ctx, "aquisicao", q.version, "Plano de aquisição", q.artifact_id);
    }),

    building: { steps: [
      // 1. Diretor de site (D41): desenha o site; reprovado, o site usa o tema padrão da marca.
      runAgent("diretor_site", "building", { soft: true }),
      async (ctx, state) => {
        if (state.designRecorded) return state;
        if (!state.rejected) return { ...(await deliver("diretor_site")(ctx, state)), designRecorded: true };
        const l = await load(pool, t);
        const a = await record(ctx, "design", { title: "Design do site", summary: "O design próprio não passou nos critérios de qualidade; o site usa o tema padrão da marca.",
          content: { contrato: "design@1", aprovado: false, saida: null, documento: [{ t: "note", tone: "warn",
            text: "O design próprio deste site não passou nos critérios de qualidade e não foi usado. O site está com o tema padrão da marca; uma nova tentativa acontece quando a marca ou os textos mudarem." }] } },
          mock, { decisions: DECISION_DEPS.diretor_site.map((x) => l.decisions[x]?.id), artifacts: INPUTS.diretor_site.map((k) => l.artifacts[k]?.id) });
        await say(ctx, "design-padrao", "status", "O design próprio do site não passou nos critérios de qualidade; por enquanto o site usa o tema padrão da marca.", { artifact_id: a.artifact_id });
        return { ...state, designRecorded: true };
      },
      async (ctx, state) => {
      await requireStep(db, ctx, "model.generate");
      await say(ctx, "start", "status", `${PHASE_LABEL.building}.`, { phase: "building" });
      const l = await load(pool, t);
      const e = l.artifacts.estrategia?.content?.saida as EstrategiaT | undefined;
      const m = l.artifacts.marca?.content?.saida as MarcaT | undefined;
      const x = l.artifacts.voz_textos?.content?.saida as TextosT | undefined;
      if (!e || !m || !x) throw new Error("entregas_incompletas_para_o_site");
      const simulated = mock || [l.artifacts.estrategia, l.artifacts.marca, l.artifacts.voz_textos].some((a) => a?.simulated);
      const name = l.decisions.nome?.value ?? l.companyName;
      // Design aprovado (critérios do código) entra no escopo; revalidado aqui com a marca vigente.
      const dc = l.artifacts.design?.content as { saida?: SiteT | null } | null | undefined;
      // Imagens: geração real pendente de autorização; sem imagem gerada, as referências saem do design.
      const built = dc?.saida ? finalDesign(dc.saida, m, []) : null;
      const design = built?.ok && validateDesign(built.design, { email: null, brandFonts: { titulo: built.design.tokens.fonte_titulo, texto: built.design.tokens.fonte_texto },
        palette: built.design.tokens.cores }).length === 0 ? built.design : undefined;
      const { spec, pending } = composeSiteSpec({ name, estrategia: e, marca: m, textos: x, simulated, design });
      const description = `${e.tese.ideia} Público: ${e.tese.publico_alvo}. Oferta: ${e.tese.proposta_de_valor}`;
      const gaps = detectGaps(description, spec);
      const assessment = assess(spec, gaps.map((g) => g.capability));
      const s = await guarded(db, ctx, () => db.rpc<{ spec_id: string; version: number }>("record_build_spec",
        [ctx.tenantId, ctx.runId, ctx.workerId, description.slice(0, 4000), spec, specHash(spec), JSON.stringify(gaps), simulated, assessment]));
      const a = await record(ctx, "produto", {
        title: "Escopo do site", summary: `Site de lançamento de ${name}: ${spec.pages.hero.title}. ${gaps.length ? `${gaps.length} lacuna(s) fora do tipo de site homologado.` : "Sem lacunas fora do tipo homologado."} Construção na sandbox depois da sua aceitação.`,
        content: { contrato: "site@1", spec_id: s.spec_id, spec_versao: s.version, tipo: "T1: site de lançamento com captação e painel", pendencias: pending,
          lacunas: gaps.map((g) => ({ capacidade: g.label, proposta: g.proposal })), bloqueios_de_compliance: assessment.blockers.length,
          documento: siteBlocks(spec, pending, gaps, assessment.blockers.length) },
      }, simulated, { decisions: [l.decisions.oferta?.id, l.decisions.nome?.id], artifacts: [l.artifacts.marca?.id, l.artifacts.voz_textos?.id, l.artifacts.estrategia?.id, l.artifacts.design?.id] });
      await finish(ctx, "produto", a.version, "Escopo do site", a.artifact_id);
      // Autorizado no início (build.auto): o escopo é aceito e a construção entra na fila sem nova pergunta.
      const auto = await guarded(db, ctx, () => db.rpc<{ status: string }>("auto_accept_build_spec", [ctx.tenantId, ctx.runId, ctx.workerId, s.spec_id]));
      if (auto.status === "aceito") await say(ctx, "auto-build", "status", "Construindo o site na sandbox e rodando os testes. A prévia abre sozinha quando passar.");
      return state;
    }] },

    reviewing: { steps: [async (ctx, state) => {
      await requireStep(db, ctx, "model.generate");
      const l0 = await load(pool, t);
      // Roadmap por resultados, montado das entregas (sem modelo); o estado é verificado na hora de mostrar.
      const e0 = l0.artifacts.estrategia?.content?.saida as EstrategiaT | undefined;
      if (e0) {
        const tx = l0.artifacts.voz_textos?.content?.saida as TextosT | undefined;
        const pend = ((l0.artifacts.produto?.content as { pendencias?: string[] } | null)?.pendencias ?? []);
        const rm = composeRoadmap(e0, tx, pend);
        const simulated = mock || !!l0.artifacts.estrategia?.simulated;
        // Perfil e Missão (D40): montados das entregas, sem modelo. Destino só com publicação verificada (ainda não há).
        const perfil = composePerfil(e0, tx, null);
        const pa = await record(ctx, "perfil", { title: "Perfil da empresa", summary: perfil.o_que_e,
          content: { contrato: "perfil@1", saida: perfil, documento: perfilBlocks(perfil) } }, simulated || !!l0.artifacts.voz_textos?.simulated, {
          decisions: [l0.decisions.nome?.id], artifacts: [l0.artifacts.estrategia?.id, l0.artifacts.voz_textos?.id] });
        await finish(ctx, "perfil", pa.version, "Perfil da empresa", pa.artifact_id);
        const missao = composeMissao(tx);
        if (missao) {
          const ma = await record(ctx, "missao", { title: "Missão", summary: missao.missao,
            content: { contrato: "missao@1", saida: missao, documento: missaoBlocks(missao) } }, mock || !!l0.artifacts.voz_textos?.simulated, {
            decisions: [l0.decisions.nome?.id], artifacts: [l0.artifacts.voz_textos?.id] });
          await finish(ctx, "missao", ma.version, "Missão", ma.artifact_id);
        }
        const ra = await record(ctx, "roadmap", { title: "Roadmap", summary: `${rm.resultados.length} resultados com tarefas e critérios verificáveis, começando pela primeira página em prévia.`,
          content: { contrato: "roadmap@1", saida: rm, documento: roadmapBlocks(rm) } }, simulated, {
          artifacts: [l0.artifacts.estrategia?.id, l0.artifacts.voz_textos?.id, l0.artifacts.produto?.id] });
        await finish(ctx, "roadmap", ra.version, "Roadmap", ra.artifact_id);
        // Tarefas do roadmap na fila real (D37): as que o sistema mede são marcadas feitas na leitura, com evidência.
        await guarded(db, ctx, () => db.rpc("sync_roadmap_tasks", [ctx.tenantId, ctx.runId, ctx.workerId, ra.artifact_id, JSON.stringify(roadmapTasks(rm))]));
      }
      const pv = await guarded(db, ctx, () => db.rpc<{ status: string }>("auto_request_preview", [ctx.tenantId, ctx.runId, ctx.workerId]));
      if (pv.status === "pedida") await say(ctx, "auto-preview", "status", "Testes aprovados: abrindo a prévia privada do site.");
      // D46: o site vai ao ar na hora. Pendências do titular são aviso; só bloqueio crítico ou teste reprovado impede.
      const live = await publishNow(ctx);
      // Mensagem final DERIVADA do estado real (D37): nunca dizer que falta construir o que já foi construído.
      const { rows: [bs] } = await pool.query(`select b.status, (select count(*)::int from public.build_specs x where x.company_id = $2 and x.status = 'proposto') proposto
        from public.builds b where b.tenant_id = $1 and b.company_id = $2 order by b.version desc limit 1`, [t.tenantId, t.companyId]);
      const { rows: [sp] } = await pool.query("select status from public.build_specs where tenant_id = $1 and company_id = $2 order by version desc limit 1", [t.tenantId, t.companyId]);
      const final = mock
        ? "Sua empresa de demonstração está montada: estratégia, nome, identidade, textos, site e roadmap estão no painel. Todas as entregas são simulações, sem pesquisa, identidade ou código de verdade."
        : bs?.status === "aprovado_nos_testes"
          ? live?.url
            ? `Sua empresa está pronta e o site está no ar em ${live.url} — estratégia, pesquisa, nome, identidade, textos e roadmap estão no painel. Se quiser mudar algo, é só me dizer aqui.`
            : `Sua empresa está pronta: estratégia, pesquisa, nome, identidade, textos, roadmap e o site construído e testado${pv.status === "pedida" || pv.status === "previa_ativa" ? ", com a prévia privada no ar" : ""}.${live?.problem ? ` ${live.problem}` : ""} Se quiser mudar algo, é só me dizer aqui.`
          : bs?.status === "falhou" ? "As entregas estão prontas, mas a construção do site não passou nos testes. Em Andamento, “Tentar de novo” refaz a construção."
          : sp?.status === "proposto" ? "As entregas estão prontas e o escopo do site está montado. Em Site, aceite o escopo para eu construir e testar."
          : "As entregas estão prontas. O site entra em construção em seguida.";
      // A mensagem final é conversa (D38); os demais "status" vão para o terminal de atividade.
      await say(ctx, "review", "status", final, { feed: "chat" });
      return state;
    }] },
  };
}

function siteBlocks(spec: ReturnType<typeof composeSiteSpec>["spec"], pending: string[], gaps: ReturnType<typeof detectGaps>, blockers: number): Block[] {
  return [
    { t: "h", text: "O que será construído" },
    { t: "p", text: "Site de lançamento (tipo T1): páginas públicas com os textos e a identidade aprovados, formulário de captação com aviso de finalidade, painel para você ver e exportar os contatos, políticas geradas da matriz de dados e página de acessibilidade. A construção e os testes acontecem na sandbox depois que você aceitar este escopo." },
    { t: "fields", items: [
      { label: "Título", value: spec.pages.hero.title }, { label: "Subtítulo", value: spec.pages.hero.subtitle },
      { label: "Formulário", value: `${spec.form.title}: ${spec.form.fields.map((f) => f.label).join(", ")}` },
      { label: "Cores", value: `primária ${spec.theme.primary}, fundo ${spec.theme.background}, texto ${spec.theme.text}` },
      { label: "Símbolo no cabeçalho", value: spec.brand ? "sim" : "não (o SVG não passou na validação)" },
    ] },
    ...(gaps.length ? [{ t: "h" as const, text: "Fora do tipo de site homologado" }, { t: "list" as const, items: gaps.map((g) => `${g.label}: ${g.proposal}`) }] : []),
    { t: "h", text: "Pendências antes de publicar" }, { t: "list", items: [...pending, ...(blockers ? [`${blockers} bloqueio(s) de compliance a resolver`] : [])] },
  ];
}

/** Assinatura da entrada de um agente de criação (a mesma usada na execução), para reaproveitamento e auditoria. */
export async function creationInputHash(pool: pg.Pool, t: Target, agentId: CreationAgentId): Promise<string> {
  return createHash("sha256").update(JSON.stringify(inputFor(agentId, await load(pool, t), t))).digest("hex");
}

/** Última saída reprovada com a mesma entrada e as mesmas instruções; aprovada pelos critérios atuais = reaproveitada. */
async function reuseRejected(pool: pg.Pool, t: Target, def: CreationAgentDefinition, inputHash: string, input: CreationInput):
  Promise<(CreationResult & { reusedFrom: string }) | null> {
  const { rows: [prev] } = await pool.query(`select id, result from public.agent_runs where tenant_id = $1 and company_id = $2 and agent_id = $3
    and agent_version = $4 and prompt_hash = $5 and context_hash = $6 and status = 'reprovada' and result ? 'saida' order by created_at desc limit 1`,
    [t.tenantId, t.companyId, def.id, def.version, creationPromptHash(def), inputHash]);
  if (!prev) return null;
  const c = def.contract;
  const parsed = c.schema.safeParse(prev.result.saida);
  if (!parsed.success) return null;
  const research = { queries: prev.result.pesquisa?.queries ?? [], searches: prev.result.pesquisa?.searches ?? 0, fetches: prev.result.pesquisa?.fetches ?? 0,
    toolErrors: prev.result.pesquisa?.toolErrors ?? [] };
  const registry = (prev.result.fontes ?? []) as Source[];
  const g = { input, registry: [...input.sources, ...registry], research, simulated: false };
  const gates = [...commonGates(c, parsed.data, g), ...c.gates(parsed.data, g)];
  if (!gates.every((x) => !x.hard || x.passed)) return null;
  return { status: "concluida", output: parsed.data, registry, quality: { passed: true, gates }, research, simulated: false, costMicros: 0n, modelCalls: 0,
    usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, webSearches: 0 }, attempts: { research: 0, continuations: 0, synthesis: 0 },
    reusedFrom: prev.id };
}

type SerializedResult = Omit<CreationResult, "costMicros"> & { costMicros: string };
const serialize = (r: CreationResult): SerializedResult => ({ ...r, costMicros: r.costMicros.toString() });
