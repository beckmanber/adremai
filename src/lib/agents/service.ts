import type pg from "pg";
import { z } from "zod";
import { providerStatus } from "../ai/providers";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";
import { AGENTS, getAgent, promptHash, type AgentDefinition } from "./registry";
import { CompanyContext } from "./schema";

// Operações do laboratório de agentes em nome de um ator verificado. A autorização final é do
// banco (owner, empresa sintética, catálogo de ferramentas, teto, kill switch, sobreposição).

export const AgentRunInput = z.object({
  agentId: z.enum(Object.keys(AGENTS) as [keyof typeof AGENTS, ...(keyof typeof AGENTS)[]]),
  objective: z.string().trim().min(10, "Descreva o pedido em pelo menos 10 caracteres.").max(2000),
  clientId: z.uuid(),
});

export async function startAgentRun(pool: pg.Pool, actor: Actor, s: Scope, input: z.infer<typeof AgentRunInput>) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta autoriza execuções de agente (consomem verba).");
  const def = getAgent(input.agentId);
  if (!def) throw new AppError(400, "agente_desconhecido", "Agente desconhecido.");
  return enqueueAgent(pool, actor, s, def, input.objective, `agente:${input.clientId}`);
}

/** Enfileira uma execução de uma definição (também usada pelas avaliações com variantes de benchmark). */
export function enqueueAgent(pool: pg.Pool, actor: Actor, s: Scope, def: AgentDefinition, objective: string, idempotencyKey: string) {
  return callFn<{ agent_run_id: string; run_id: string; replayed: boolean }>(pool, "enqueue_agent_run", [actor.userId, s.tenantId, s.companyId,
    def.id, def.version, promptHash(def), def.model.provider, def.model.model, objective, JSON.stringify(def.tools),
    def.perRunCapMicros.toString(), def.maxOutputTokens, idempotencyKey]);
}

/** O painel de agentes mostra só as análises (analista e revisor); agentes de criação têm entregas próprias (D33). */
const ANALYSIS_AGENTS: unknown[] = [Object.keys(AGENTS)];

export async function createSyntheticCompany(pool: pg.Pool, actor: Actor, tenantId: string, name: string, context: unknown) {
  const content = CompanyContext.parse(context);
  return callFn<string>(pool, "create_synthetic_company", [actor.userId, tenantId, name, JSON.stringify(content)]);
}

/** Estado do laboratório (RLS do usuário): agentes, contexto, execuções, tarefas e verba do tenant. */
export async function loadAgentsState(pool: pg.Pool, actor: Actor, companyId: string) {
  // Liberação por agente e versão para empresas reais (D32). Lista da plataforma, sem dado de cliente.
  const released = (await pool.query("select agent_id, agent_version, prompt_hash from app_private.agents_released")).rows as { agent_id: string; agent_version: string; prompt_hash: string }[];
  return withUserRls(pool, actor.userId, async (c) => {
    const q = async (sql: string, extra: unknown[] = []) => (await c.query(sql, [companyId, ...extra])).rows;
    const [company] = await q("select data_class, tenant_id from public.companies where id = $1");
    const [context] = await q("select version, content, origin, created_at from public.company_contexts where company_id = $1 order by version desc limit 1");
    const runs = await q(`select a.id, a.agent_id, a.agent_version, a.provider, a.model, a.objective, a.trigger, a.status, a.skip_reason, a.context_version,
        a.model_calls, a.max_model_calls, a.cap_micros, a.result, a.quality, a.usage, a.simulated, a.cost_micros, a.error, a.created_at, a.finished_at
      from public.agent_runs a where a.company_id = $1 and a.agent_id = any($2) order by a.created_at desc limit 30`, ANALYSIS_AGENTS);
    const tasks = await q(`select id, title, description, kind, priority, status, evidence, created_at from public.tasks
      where company_id = $1 and origin = 'agente' order by (status = 'aberta') desc, created_at desc limit 50`);
    const budget = company ? (await c.query("select cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'tenant' and tenant_id = $1 and currency = 'USD'",
      [company.tenant_id])).rows[0] ?? null : null;
    return {
      dataClass: company?.data_class ?? null,
      provider: providerStatus(),
      agents: Object.values(AGENTS).map((a) => ({ id: a.id, version: a.version, role: a.role, description: a.description, model: a.model.model,
        maxOutputTokens: a.maxOutputTokens, perRunCapMicros: a.perRunCapMicros.toString(), defaultObjective: a.defaultObjective, stage: a.stage,
        releasedForReal: released.some((r) => r.agent_id === a.id && r.agent_version === a.version && r.prompt_hash === promptHash(a)) })),
      context: context ?? null,
      runs,
      tasks,
      tenantBudget: budget,
    };
  });
}
