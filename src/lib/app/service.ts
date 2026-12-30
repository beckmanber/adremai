import type pg from "pg";
import { providerMode } from "../config";
import { callFn } from "../server/db";
import { INTERNAL_PHASES, type DecisionTopic } from "../pipeline/plan";
import { parseChangeIntent } from "./chat-intent";
import { AppError, notFound } from "./errors";
import type { Actor } from "../auth/session";

// Operações do cofundador em nome de um ator verificado. O tenant vem sempre da
// membership no banco; IDs enviados pelo navegador só identificam o recurso.

export type EntryMode = "guiado" | "dado" | "existente";
export type Scope = { tenantId: string; companyId: string; role: string };

const TOPIC_LABEL: Record<DecisionTopic, string> = {
  ideia: "Ideia", publico: "Público", oferta: "Oferta", nome: "Nome", direcao_visual: "Direção visual", voz: "Voz",
};
const KIND_LABEL: Record<string, string> = {
  estrategia: "Estratégia", pesquisa: "Pesquisa", nome: "Nomes", marca: "Identidade visual",
  voz_textos: "Voz e textos", produto: "Escopo do site", lancamento: "Lançamento", aquisicao: "Plano de aquisição", roadmap: "Roadmap",
};

/** Resolve a empresa para o ator. Sem membership, responde como inexistente e audita. */
export async function resolveCompany(pool: pg.Pool, actor: Actor, companyId: string, roles = ["owner", "member", "viewer"]): Promise<Scope> {
  const { rows } = await pool.query(
    `select c.tenant_id, m.role from public.companies c
     left join public.memberships m on m.tenant_id = c.tenant_id and m.user_id = $2
     join public.workspaces w on w.id = c.tenant_id and w.status = 'active'
     where c.id = $1`, [companyId, actor.userId]);
  const row = rows[0];
  if (!row?.role || !roles.includes(row.role)) {
    await callFn(pool, "audit_denied", [actor.userId, row?.tenant_id ?? null, "company.access",
      { company_id: companyId, reason: row ? (row.role ? "role" : "not_member") : "not_found" }]);
    throw notFound();
  }
  return { tenantId: row.tenant_id, companyId, role: row.role };
}

async function ensureWorkspace(pool: pg.Pool, actor: Actor): Promise<string> {
  const { rows } = await pool.query(
    "select tenant_id from public.memberships where user_id = $1 and role = 'owner' order by created_at limit 1", [actor.userId]);
  if (rows[0]) return rows[0].tenant_id;
  return callFn<string>(pool, "create_workspace", [actor.userId, "Meu espaço"]);
}

// D38: começar já autoriza (D36). O cliente vê tudo pronto e muda o que quiser pela conversa; nada de
// aprovar entrega por entrega. Efeitos externos (publicar, conectar, comprar, anunciar) seguem à parte.
const AFTER_START = "Se discordar de algo, me diga aqui (por exemplo, “muda o nome para Lumen”) que eu refaço. Publicar, conectar contas, comprar ou anunciar pedem autorização própria.";
const WELCOME: Record<EntryMode, string> = {
  dado: "Vou criar um negócio do zero: ideia, pesquisa, nome, marca, voz, textos, site e roadmap. Tudo aparece pronto no painel. " + AFTER_START,
  guiado: "Vou desenvolver a sua ideia: pesquisa, nome, marca, voz, textos, site e roadmap. Tudo aparece pronto no painel. " + AFTER_START,
  existente: "Vou desenvolver a sua empresa a partir do que já existe, sem recriar o que funciona. Tudo aparece pronto no painel. " + AFTER_START,
};
const WELCOME_NO_START: Record<EntryMode, string> = {
  dado: "Vamos criar um negócio do zero. Para eu começar, autorize o trabalho com escopo e teto.",
  guiado: "Vamos desenvolver a sua ideia. Para eu começar, autorize o trabalho com escopo e teto.",
  existente: "Vamos desenvolver a sua empresa a partir do que já existe. Para eu começar, autorize o trabalho com escopo e teto.",
};

const listPt = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`);

const SIMULATION_NOTE =
  "Esta é uma versão de teste com agentes simulados: nenhuma IA, pesquisa ou geração real é executada e nada aqui conta como entrega.";

export async function createCompany(pool: pg.Pool, actor: Actor, input: { mode: EntryMode; idea?: string; name?: string; start?: boolean }) {
  const tenantId = await ensureWorkspace(pool, actor);
  const stage = input.mode === "dado" ? "sem_ideia" : input.mode === "existente" ? "empresa_existente" : "ideia_vaga";
  const workingName = input.name?.trim() || (input.mode === "dado" ? "Nova empresa" : (input.idea ?? "").trim().slice(0, 60) || "Minha ideia");
  // Limite de empresas ativas do plano (sem plano: 1), conferido no banco com a conta travada (ADR 0039).
  const companyId = await callFn<string>(pool, "create_company_within_plan", [actor.userId, tenantId, workingName, stage, input.mode]);
  const { thread_id: threadId } = await callFn<{ thread_id: string }>(pool, "start_conversation", [actor.userId, tenantId, companyId]);
  await callFn(pool, "post_system_message", [actor.userId, tenantId, threadId, "texto", (input.start ? WELCOME : WELCOME_NO_START)[input.mode], { entry_mode: input.mode }, false, "welcome"]);
  if (providerMode() === "mock") {
    await callFn(pool, "post_system_message", [actor.userId, tenantId, threadId, "alerta", SIMULATION_NOTE, {}, true, "simulation-note"]);
  }
  if (input.idea?.trim()) {
    const msg = await callFn<{ message_id: string }>(pool, "post_founder_message", [actor.userId, tenantId, threadId, input.idea.trim(), "initial-idea"]);
    await callFn(pool, "record_founder_decision", [actor.userId, tenantId, companyId, "ideia", input.idea.trim().slice(0, 2000), "Ideia inicial informada pelo fundador.", msg.message_id]);
  }
  if (input.name?.trim()) {
    await callFn(pool, "record_founder_decision", [actor.userId, tenantId, companyId, "nome", input.name.trim(), "Nome informado pelo fundador.", null]);
  }
  return { companyId, tenantId };
}

async function threadOf(pool: pg.Pool, s: Scope): Promise<string> {
  const { rows } = await pool.query("select id from public.conversation_threads where tenant_id = $1 and company_id = $2", [s.tenantId, s.companyId]);
  if (!rows[0]) throw notFound();
  return rows[0].id;
}

async function activeMandate(pool: pg.Pool, s: Scope) {
  const { rows } = await pool.query(
    `select id, kind, scope, budget_cap_micros, currency, valid_until from public.mandates
     where tenant_id = $1 and company_id = $2 and purpose = 'pipeline' and status = 'active' and valid_until > now() order by granted_at desc limit 1`,
    [s.tenantId, s.companyId]);
  return rows[0] ?? null;
}

/**
 * Teto da construção autorizada no início (D36): na sandbox simulada, zero; na E2B real, o valor
 * configurado no servidor (ADREMAI_BUILD_CAP_MICROS), nunca escolhido pelo navegador.
 */
function startBuildCap(): number {
  if (process.env.ADREMAI_SANDBOX_MODE !== "e2b") return 0;
  const v = Number(process.env.ADREMAI_BUILD_CAP_MICROS ?? 0);
  return Number.isInteger(v) && v >= 0 && v <= 2_000_000 ? v : 0;
}

/**
 * Autoriza a criação interna até a prévia (§4.2, §9). No modo simulado o teto é zero
 * e nada é cobrado. Modo real exige teto configurado: até lá, recusa explicitamente.
 */
/**
 * Teto de IA real por criação no app LOCAL (fundador, 11/12/2026: teste ponta a ponta com IA real).
 * Vem só do servidor (ADREMAI_ONBOARDING_CAP_MICROS, até US$ 10); em produção é sempre 0 até a verba
 * vir dos créditos do plano. Sem teto, o modo real continua recusado.
 */
function onboardingLiveCap(env: NodeJS.ProcessEnv = process.env): number {
  if (env.NODE_ENV === "production") return 0;
  const v = Number(env.ADREMAI_ONBOARDING_CAP_MICROS ?? 0);
  return Number.isInteger(v) && v > 0 && v <= 10_000_000 ? v : 0;
}

export async function authorizeStart(pool: pg.Pool, actor: Actor, s: Scope, opts: { delegate: boolean; autoBuild?: boolean }) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta pode autorizar o trabalho.");
  const live = providerMode() !== "mock";
  const liveCap = live ? onboardingLiveCap() : 0;
  if (live && !liveCap) {
    throw new AppError(409, "teto_nao_configurado", "O consumo real ainda não tem teto aprovado. A autorização fica bloqueada até isso ser definido.");
  }
  const { rows: [company] } = await pool.query("select entry_mode, data_class from public.companies where tenant_id = $1 and id = $2", [s.tenantId, s.companyId]);
  // Empresa fictícia é só do laboratório de agentes: o fluxo de criação simulado inventaria ideia e nome
  // ignorando o contexto (origem da mistura "Silubel"). O banco também recusa a execução.
  if (company?.data_class === "sintetica") {
    throw new AppError(409, "empresa_ficticia", "Esta é uma empresa fictícia de teste, usada só pelo laboratório de agentes. O fluxo de criação não roda aqui.");
  }
  const existing = await activeMandate(pool, s);
  if (existing) return { mandateId: existing.id as string, created: false };
  const scope = { phases: INTERNAL_PHASES, tools: ["model.generate", "research.web_search", "research.web_fetch", ...(opts.delegate ? ["decision.delegate"] : []),
    ...(opts.autoBuild ? ["build.auto"] : [])], ...(opts.autoBuild ? { build_cap_micros: startBuildCap() } : {}) };
  const validUntil = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  // Verba da conta (exigida pelo banco para consumo real): criada uma vez, com o mesmo teto do servidor.
  if (live) {
    await pool.query(`insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', $2)
      on conflict (tenant_id, currency) where scope = 'tenant' do nothing`, [s.tenantId, liveCap]);
  }
  let mandateId: string;
  if (company.entry_mode === "dado") {
    mandateId = await callFn(pool, "grant_mandate", [actor.userId, s.tenantId, s.companyId, "autonomo", null, scope, "USD", liveCap, validUntil]);
  } else {
    const plan = await callFn<string>(pool, "create_plan", [actor.userId, s.tenantId, s.companyId, {
      escopo: "criação interna até a prévia", fases: INTERNAL_PHASES, delegacao: opts.delegate, simulado: !live,
    }]);
    await callFn(pool, "approve_plan", [actor.userId, s.tenantId, plan]);
    mandateId = await callFn(pool, "grant_mandate", [actor.userId, s.tenantId, s.companyId, "plano_aprovado", plan, scope, "USD", liveCap, validUntil]);
  }
  const thread = await threadOf(pool, s);
  // Registro de atividade (D38): vai para o terminal do painel, não para a conversa.
  await callFn(pool, "post_system_message", [actor.userId, s.tenantId, thread, "status",
    `Trabalho autorizado até ${new Date(validUntil).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}: criação completa até a prévia privada${opts.autoBuild ? ", com construção e testes do site" : ""}. ` +
    (live ? `Teto de IA US$ ${(liveCap / 1_000_000).toFixed(2).replace(".", ",")}. ` : "Teto US$ 0 (simulação). ") + `${opts.delegate ? "Decisões internas comigo." : "Ideia e nome ficam com você."} Não inclui publicar, conectar contas, comprar ou anunciar.`,
    { mandate_id: mandateId }, false, `mandate:${mandateId}`]);
  return { mandateId, created: true };
}

export async function sendMessage(pool: pg.Pool, actor: Actor, s: Scope, text: string, clientId: string) {
  if (s.role === "viewer") throw new AppError(403, "somente_leitura", "Seu acesso é somente leitura.");
  const thread = await threadOf(pool, s);
  const r = await callFn<{ message_id: string; replayed: boolean }>(pool, "post_founder_message", [actor.userId, s.tenantId, thread, text, `client:${clientId}`]);
  if (r.replayed) return { ...r, changed: false };
  // D38: discordou de algo? "muda o nome para X" vira decisão sua e o fluxo refaz as entregas afetadas.
  const intent = parseChangeIntent(text);
  if (intent && s.role === "owner") {
    const d = await recordDecision(pool, actor, s, intent.topic, intent.value, "Pedido na conversa.", r.message_id);
    if (d.unchanged) {
      await callFn(pool, "post_system_message", [actor.userId, s.tenantId, thread, "texto",
        `${TOPIC_LABEL[intent.topic]} já é “${intent.value}”: nada a mudar.`, { in_reply_to: r.message_id }, false, `reply:${r.message_id}`]);
    }
    return { ...r, changed: !d.unchanged };
  }
  const reply = intent
    ? `Entendi que você quer mudar ${TOPIC_LABEL[intent.topic].toLowerCase()} para “${intent.value}”, mas só o titular da conta pode mudar isso.`
    : (await activeMandate(pool, s))
      ? "Anotei no contexto da empresa. Para eu mudar uma entrega, diga o que trocar e pelo quê, por exemplo: “muda o nome para Lumen”, “o público deve ser agências de até 20 pessoas” ou “quero que a voz seja mais direta”."
      : "Anotei. Assim que o trabalho começar, eu uso isso no contexto da empresa.";
  await callFn(pool, "post_system_message", [actor.userId, s.tenantId, thread, "texto", reply, { in_reply_to: r.message_id }, providerMode() === "mock", `reply:${r.message_id}`]);
  return { ...r, changed: false };
}

export async function recordDecision(pool: pg.Pool, actor: Actor, s: Scope, topic: DecisionTopic, value: string, rationale: string | null, messageId: string | null = null) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta registra decisões.");
  const r = await callFn<{ decision_id: string; version: number; unchanged: boolean; invalidated: { kind: string; version: number }[] }>(
    pool, "record_founder_decision", [actor.userId, s.tenantId, s.companyId, topic, value, rationale, messageId]);
  if (!r.unchanged) {
    const thread = await threadOf(pool, s);
    const affected = [...new Set(r.invalidated.map((x) => (KIND_LABEL[x.kind] ?? x.kind).toLowerCase()))];
    const redo = affected.length > 0 && !!(await activeMandate(pool, s));
    await callFn(pool, "post_system_message", [actor.userId, s.tenantId, thread, "decisao",
      `Combinado: ${TOPIC_LABEL[topic].toLowerCase()} agora é “${value}”.` +
      (!affected.length ? " Nenhuma entrega precisou mudar."
        : redo ? ` Estou refazendo ${listPt(affected)} e aviso aqui quando terminar.`
        : ` Ficaram desatualizadas: ${listPt(affected)}.`),
      { decision_id: r.decision_id, invalidated: r.invalidated }, false, `decision:${r.decision_id}`]);
  }
  return r;
}

export async function setReadiness(pool: pg.Pool, actor: Actor, s: Scope, key: string, state: string, justification: string | null) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta aprova entregas.");
  return callFn(pool, "set_readiness_item", [actor.userId, s.tenantId, s.companyId, key, state, justification]);
}

export async function claimReadiness(pool: pg.Pool, actor: Actor, s: Scope, gate: string) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta declara prontidão.");
  return callFn<{ satisfied: boolean; blockers: { key: string; reason: string }[] }>(pool, "claim_readiness", [actor.userId, s.tenantId, s.companyId, gate]);
}

/**
 * Pausa, retoma ou cancela o trabalho da empresa. A tarefa afetada é resolvida no
 * banco no momento do pedido (com a empresa travada), nunca por um ID que a tela
 * conhecia: entre a atualização e o clique, a fase pode ter mudado.
 */
export async function controlCompany(pool: pg.Pool, actor: Actor, s: Scope, action: "pause" | "cancel" | "resume") {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta controla as tarefas.");
  return callFn<{ action: string; run_id: string | null; state: string | null }>(pool, "request_company_control",
    [actor.userId, s.tenantId, s.companyId, action]);
}
