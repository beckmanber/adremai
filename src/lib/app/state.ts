import type pg from "pg";
import { clientVisibleKind } from "../documents/visibility";
import { withUserRls } from "../server/db";
import { computeNext, type NextStep } from "../pipeline/plan";
import type { Actor } from "../auth/session";
import { previewOffer, type PreviewOffer } from "../build/preview-offer";
import { roadmapStatus, type Roadmap } from "../agents/creation/roadmap";

/** Diagnóstico técnico em mensagens anteriores a D37 (sem refs.audience): critérios, custos, chamadas, repontuação. */
const LEGACY_INTERNAL = String.raw`(crit[ée]rios|REPROVADO|repontuad|chamada\(s\) de modelo|busca\(s\), \d+ p[áa]gina|US\$ \d+,\d{4}|tokens de entrada|Modelo claude|agente_reprovada)`;

// Modelo de leitura das telas. Tudo passa pela RLS do usuário (papel authenticated
// com o sub verificado da sessão): o banco decide o que é visível.

export type SiteState = {
  stage: "nenhum" | "escopo" | "construindo" | "construido" | "falhou";
  version: number | null;
  updatedAt: string | null;
  execution: "e2b" | "simulado" | null;
  preview: { id: string; expiresAt: string; execution: string } | null;
  /** Última prévia que expirou ou foi encerrada (para oferecer uma nova). */
  lastPreviewEndedAt: string | null;
  published: { url: string | null; at: string } | null;
  /** Construção aprovada que pode abrir uma prévia nova (encerra a anterior), com duração e custo máximo (D37). */
  newPreview: ({ buildId: string } & PreviewOffer) | null;
};

export type CompanySummary = { id: string; name: string; entryMode: string; createdAt: string; status: string;
  /** Empresa fictícia (laboratório/avaliação) e entregas reais (não simuladas) aceitas. */
  synthetic: boolean; realDeliverables: number; simulatedDeliverables: number;
  archived: boolean; idea: string | null; siteBuilt: boolean; previewLive: boolean;
  /** Portfólio (D38): dias desde a criação e métricas do site público. Sem site publicado, visitas,
   * usuários e lucro são zero por construção (não há site público nem cobrança); publicado e ainda
   * sem medição, null ("—"), nunca um número inventado. */
  description: string | null; days: number; published: boolean; views: number | null; users: number | null; profitCents: number | null };

export type CompanyState = {
  company: { id: string; workingName: string; displayName: string; entryMode: string; stage: string; dataClass: "real" | "sintetica";
    /** Nome escolhido por execução SIMULADA: nunca vira o nome de exibição da empresa. */
    simulatedName: string | null;
    /** D38: dias desde a criação e site publicado (sem publicação, métricas do site são zero). */
    days: number; published: boolean };
  role: string;
  /** feed (D38): "atividade" vai para o terminal do painel ("criando…", "pronto"); "chat" é conversa. */
  messages: { id: string; seq: number; role: string; kind: string; body: string; simulated: boolean; createdAt: string; artifactId?: string | null; previewId?: string | null; feed: "chat" | "atividade" }[];
  runs: { id: string; phase: string; state: string; purpose: string; createdAt: string; updatedAt: string }[];
  decisions: { id: string; topic: string; version: number; value: string; rationale: string | null; status: string; by: string; createdAt: string; simulated: boolean }[];
  artifacts: { id: string; kind: string; version: number; title: string; summary: string; status: string; simulated: boolean; obsoleteReason: unknown; createdAt: string }[];
  readiness: { key: string; label: string; state: string; justification: string | null; artifactId: string | null }[];
  gates: Record<string, { satisfied: boolean; blockers: { key: string; reason: string }[] }>;
  mandate: { id: string; kind: string; delegate: boolean; validUntil: string } | null;
  next: NextStep;
  simulated: boolean;
  /** Site canônico (D37): todas as telas derivam daqui, nunca de texto fixo. */
  site: SiteState;
  /** Empresa fictícia criada por um onboarding completo de demonstração (não é avaliação isolada). */
  demo: boolean;
  /** Andamento do agente na fase em execução (D33): chamadas, buscas e início. */
  activity: { phase: string; agentId: string; calls: number; maxCalls: number; searches: number; startedAt: string; minutes: number } | null;
  /** Progresso do Roadmap vigente (D40): resultado feito só com evidência do banco. */
  roadmap: { done: number; total: number } | null;
};

const iso = (v: unknown) => new Date(v as string).toISOString();

// Mensagens anteriores a D38 (append-only) sem refs.feed: o resumo final era "status" e o registro
// da autorização era "decisao"; reconhecidos pelo texto.
const LEGACY_FINAL = /^(?:\[Simulação\]\s*)?(?:A primeira versão está pronta|Pacote de demonstração concluído|As entregas estão prontas)/;

type FeedRefs = { feed?: unknown; in_reply_to?: unknown; decision_id?: unknown; preview_id?: unknown; routine_id?: unknown; entry_mode?: unknown };

/**
 * Registro de atividade (terminal) ou conversa (fundador, 09/11/2026: "o Adremai só fala no chat quando uma
 * tarefa foi feita e diz o resultado, ou quando o site fica pronto"). Lista fechada do que é conversa: falas do
 * fundador e as respostas a elas, a confirmação de uma decisão dele, a boas-vindas, o resumo final da criação,
 * a prévia do site pronta e o resumo de um ciclo de rotina. Todo o resto (andamento, escolhas internas,
 * avisos de etapa) vai para o terminal; alertas também viram notificação.
 */
export function feedOf(m: { kind: string; role: string; body: string; simulated?: boolean; refs?: FeedRefs | null }): "chat" | "atividade" {
  const r = m.refs ?? {};
  if (r.feed === "chat" || m.role === "fundador") return "chat";
  if (m.role === "sistema" && (r.in_reply_to || r.entry_mode || (m.kind === "decisao" && r.decision_id))) return "chat";
  if (m.role === "cofundadora" && ((r.preview_id && !m.simulated) || r.routine_id)) return "chat";
  if (m.kind === "status" && LEGACY_FINAL.test(m.body)) return "chat";
  return "atividade";
}

export async function listCompanies(pool: pg.Pool, actor: Actor): Promise<CompanySummary[]> {
  return withUserRls(pool, actor.userId, async (c) => {
    // Portfólio do cliente (D37): empresas reais e demonstrações completas. Avaliações isoladas de agentes
    // (empresas fictícias sem fluxo de criação) são da área interna e não aparecem aqui.
    const { rows } = await c.query(
      `select c.id, coalesce(d.value, c.working_name) as name, c.entry_mode, c.created_at, c.data_class, c.archived_at,
              (select count(*) from public.runs r where r.company_id = c.id and r.state in ('queued','running')) as active,
              (select count(*) from public.artifacts a where a.company_id = c.id and a.status = 'valido' and not a.simulated) as real_arts,
              (select count(*) from public.artifacts a where a.company_id = c.id and a.status = 'valido' and a.simulated) as sim_arts,
              exists (select 1 from public.runs r where r.company_id = c.id and r.purpose = 'pipeline') as has_pipeline,
              (select i.value from public.decision_records i where i.company_id = c.id and i.topic = 'ideia' and i.status = 'vigente') as ideia,
              (select b.status from public.builds b where b.company_id = c.id order by b.version desc limit 1) as build_status,
              exists (select 1 from public.previews p where p.company_id = c.id and p.status = 'ativa' and p.expires_at > now()) as preview_live,
              exists (select 1 from public.deployments x where x.company_id = c.id and x.status = 'publicado' and not x.simulated) as published,
              (select a.content #>> '{saida,tese,proposta_de_valor}' from public.artifacts a where a.company_id = c.id and a.kind = 'estrategia' and a.status = 'valido'
                 and not a.simulated order by a.version desc limit 1) as tese,
              floor(extract(epoch from now() - c.created_at) / 86400)::int as days
       from public.companies c
       left join public.decision_records d on d.company_id = c.id and d.topic = 'nome' and d.status = 'vigente'
         and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated)
       order by c.created_at desc`);
    return rows.filter((r) => r.data_class !== "sintetica" || r.has_pipeline).map((r) => ({
      id: r.id, name: r.name, entryMode: r.entry_mode, createdAt: iso(r.created_at), status: Number(r.active) > 0 ? "em_andamento" : "parado",
      synthetic: r.data_class === "sintetica", realDeliverables: Number(r.real_arts), simulatedDeliverables: Number(r.sim_arts),
      archived: r.archived_at !== null, idea: r.ideia ?? null, siteBuilt: r.build_status === "aprovado_nos_testes", previewLive: r.preview_live === true,
      description: (r.tese ?? r.ideia ?? null)?.replace(/^\[Simulação\]\s*/, "") ?? null, days: Math.max(0, Number(r.days)), published: r.published === true,
      ...(r.published ? { views: null, users: null, profitCents: null } : { views: 0, users: 0, profitCents: 0 }) }));
  });
}

export async function loadCompanyState(pool: pg.Pool, actor: Actor, companyId: string): Promise<CompanyState | null> {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows: [company] } = await c.query(
      `select c.id, c.tenant_id, c.working_name, c.entry_mode, c.stage, c.work_hold, c.data_class, m.role,
              floor(extract(epoch from now() - c.created_at) / 86400)::int as days,
              exists (select 1 from public.deployments x where x.company_id = c.id and x.status = 'publicado' and not x.simulated) as published
       from public.companies c join public.memberships m on m.tenant_id = c.tenant_id and m.user_id = $2
       where c.id = $1`, [companyId, actor.userId]);
    if (!company) return null;

    // Mesma conexão e mesma transação: consultas em sequência (pg não aceita concorrência no cliente).
    const q = (sql: string) => c.query(sql, [companyId]);
    // Conversa do cliente (D37): mensagens internas de diagnóstico ficam fora (continuam no banco). As novas
    // levam refs.audience = 'interno'; as anteriores a D37 (messages é append-only) são reconhecidas pelo texto.
    const messages = await q(`select m.id, m.seq, m.role, m.kind, m.body, m.simulated, m.created_at, m.refs from public.messages m
               join public.conversation_threads t on t.id = m.thread_id where t.company_id = $1
                 and coalesce(m.refs ->> 'audience', '') <> 'interno'
                 and not (not (m.refs ? 'audience') and m.role = 'cofundadora' and m.body ~* '${LEGACY_INTERNAL}')
               order by m.seq desc limit 300`);
    const spec = (await q("select status, version, created_at from public.build_specs where company_id = $1 order by version desc limit 1")).rows[0];
    const build = (await q("select id, status, version, execution, created_at, finished_at from public.builds where company_id = $1 order by version desc limit 1")).rows[0];
    const previews = (await q(`select id, status, execution, expires_at, ended_at, created_at from public.previews where company_id = $1 order by created_at desc limit 5`)).rows;
    const dep = (await q("select url, created_at from public.deployments where company_id = $1 and status = 'publicado' and not simulated order by created_at desc limit 1")).rows[0];
    const buildRunning = (await q("select 1 from public.runs where company_id = $1 and purpose = 'build' and phase = 'building' and state in ('queued','running') limit 1")).rows.length > 0;
    const live = previews.find((p) => p.status === "ativa" && new Date(p.expires_at).getTime() > Date.now());
    const ended = previews.find((p) => p !== live);
    const site: SiteState = {
      stage: buildRunning || build?.status === "executando" ? "construindo" : build?.status === "aprovado_nos_testes" ? "construido"
        : build?.status === "falhou" ? "falhou" : spec ? "escopo" : "nenhum",
      version: build?.version ?? null, updatedAt: build ? iso(build.finished_at ?? build.created_at) : spec ? iso(spec.created_at) : null,
      execution: build?.execution ?? null,
      preview: live ? { id: live.id, expiresAt: iso(live.expires_at), execution: live.execution } : null,
      lastPreviewEndedAt: !live && ended ? iso(ended.ended_at ?? ended.expires_at) : null,
      published: dep ? { url: dep.url, at: iso(dep.created_at) } : null,
      newPreview: build?.status === "aprovado_nos_testes" ? { buildId: build.id, ...previewOffer(build.execution) } : null,
    };
    const demo = company.data_class === "sintetica" && (await q("select 1 from public.runs where company_id = $1 and purpose = 'pipeline' limit 1")).rows.length > 0;
    const runs = await q("select id, phase, state, purpose, created_at, updated_at from public.runs where company_id = $1 and purpose not in ('routine', 'agent') order by created_at desc");
    // Decisão tomada por execução simulada (artefato simulado da mesma run) é marcada como simulação.
    const decisions = await q(`select d.id, d.topic, d.version, d.value, d.rationale, d.status, d.decided_by_kind, d.created_at,
               exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) as simulated
               from public.decision_records d where d.company_id = $1 order by d.topic, d.version desc`);
    const artifacts = await q(`select id, kind, version, title, summary, status, simulated, obsolete_reason, created_at from public.artifacts
               where company_id = $1 order by kind, version desc`);
    const rmRow = (await q("select content -> 'saida' as saida from public.artifacts where company_id = $1 and kind = 'roadmap' and status = 'valido' order by version desc limit 1")).rows[0];
    const rmStatus = rmRow?.saida && Array.isArray(rmRow.saida.resultados)
      ? roadmapStatus(rmRow.saida as Roadmap, { buildApproved: build?.status === "aprovado_nos_testes", previewActive: !!live, published: !!dep }) : null;
    const readiness = await q(`select i.key, i.label, i.state, i.justification, i.artifact_id from public.readiness_items i
               join public.readiness_manifests m on m.id = i.manifest_id where m.company_id = $1 order by i.position`);
    const mandate = await q(`select id, kind, scope, granted_by, valid_until from public.mandates
               where company_id = $1 and purpose = 'pipeline' and status = 'active' and valid_until > now() order by granted_at desc limit 1`);
    const gates: CompanyState["gates"] = {};
    for (const g of ["pronto_para_revisao", "pronto_para_lancar", "publicado_e_validado"]) {
      gates[g] = (await c.query("select public.readiness_report($1, $2) r", [companyId, g])).rows[0].r;
    }
    const active = runs.rows.find((r) => r.state === "running" && r.purpose === "pipeline");
    const act = active ? (await c.query(`select a.agent_id, a.model_calls, a.max_model_calls, a.created_at,
        (select coalesce(sum((l.usage ->> 'webSearches')::int), 0) from public.usage_ledger l where l.run_id = a.run_id and l.kind = 'settle')::int as searches
      from public.agent_runs a where a.run_id = $1`, [active.id])).rows[0] : null;
    const m = mandate.rows[0];
    const next = computeNext({
      artifacts: artifacts.rows, decisions: decisions.rows, runs: runs.rows,
      mandate: m ? { id: m.id, scope: m.scope, granted_by: m.granted_by } : null,
      onHold: company.work_hold === true,
    });
    // Entregas internas (visibility.ts): ficam fora da lista e das mensagens do cliente; computeNext as vê.
    const hiddenIds = new Set(artifacts.rows.filter((r) => !clientVisibleKind(r.kind)).map((r) => r.id as string));
    const nameDecision = decisions.rows.find((d) => d.topic === "nome" && d.status === "vigente");
    const currentName = nameDecision && !nameDecision.simulated ? nameDecision.value : undefined;
    return {
      company: { id: company.id, workingName: company.working_name, displayName: currentName ?? company.working_name, entryMode: company.entry_mode, stage: company.stage, dataClass: company.data_class as "real" | "sintetica",
        simulatedName: nameDecision?.simulated ? nameDecision.value : null, days: Math.max(0, Number(company.days)), published: company.published === true },
      role: company.role,
      messages: messages.rows.reverse().filter((r) => !(typeof r.refs?.artifact_id === "string" && hiddenIds.has(r.refs.artifact_id))).map((r) => ({ id: r.id, seq: Number(r.seq), role: r.role, kind: r.kind, body: r.body, simulated: r.simulated, createdAt: iso(r.created_at),
        artifactId: typeof r.refs?.artifact_id === "string" ? r.refs.artifact_id : null, previewId: typeof r.refs?.preview_id === "string" ? r.refs.preview_id : null,
        feed: feedOf(r) })),
      runs: runs.rows.map((r) => ({ id: r.id, phase: r.phase, state: r.state, purpose: r.purpose, createdAt: iso(r.created_at), updatedAt: iso(r.updated_at) })),
      decisions: decisions.rows.map((r) => ({ id: r.id, topic: r.topic, version: r.version, value: r.value, rationale: r.rationale, status: r.status, by: r.decided_by_kind, createdAt: iso(r.created_at), simulated: r.simulated === true })),
      artifacts: artifacts.rows.filter((r) => clientVisibleKind(r.kind)).map((r) => ({ id: r.id, kind: r.kind, version: r.version, title: r.title, summary: r.summary, status: r.status, simulated: r.simulated, obsoleteReason: r.obsolete_reason, createdAt: iso(r.created_at) })),
      readiness: readiness.rows.map((r) => ({ key: r.key, label: r.label, state: r.state, justification: r.justification, artifactId: r.artifact_id })),
      gates,
      mandate: m ? { id: m.id, kind: m.kind, delegate: (m.scope.tools as string[]).includes("decision.delegate"), validUntil: iso(m.valid_until) } : null,
      next,
      simulated: true,
      site, demo,
      activity: act ? { phase: active!.phase, agentId: act.agent_id, calls: act.model_calls, maxCalls: act.max_model_calls, searches: act.searches, startedAt: iso(act.created_at),
        minutes: Math.max(1, Math.round((Date.now() - new Date(act.created_at).getTime()) / 60000)) } : null,
      roadmap: rmStatus ? { done: rmStatus.filter((x) => x.feito).length, total: rmStatus.length } : null,
    };
  });
}
