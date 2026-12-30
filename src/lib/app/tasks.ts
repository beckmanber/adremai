import type pg from "pg";
import { proposalTitle } from "../tasks/catalog";
import { chosenName } from "./company-name";
import type { Actor } from "../auth/session";
import { withUserRls } from "../server/db";

/** Estado de uma tarefa executável, calculado do banco (nunca marcado pelo cliente). */
export type TaskState = "a_fazer" | "na_fila" | "em_andamento" | "feita";

/**
 * Tarefas do cliente (D44): só as que o Adremai executa sozinho. Estado pela execução real (agente ou tweet) e,
 * quando feita, a entrega para abrir em Documentos. Tarefas antigas que dependiam do cliente ficam fora da tela.
 */
export async function listClientTasks(pool: pg.Pool, actor: Actor, companyId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows } = await c.query(`select t.id, t.origin, t.title, t.description, t.status, t.priority, t.evidence, t.created_at, t.closed_at,
        a.status as run_status, a.id as run_agent_id, a.agent_id as run_agent, a.simulated as run_simulated,
        case when a.agent_id = 'redator_entregas' and a.status = 'concluida' then a.result end as entrega,
        k.status as campaign_status
      from public.tasks t
      left join public.agent_runs a on a.company_id = t.company_id and a.id::text = coalesce(t.evidence ->> 'resultado_agent_run_id', t.evidence ->> 'agent_run_id')
      left join public.x_campaigns k on k.company_id = t.company_id and k.id::text = t.evidence ->> 'campaign_id'
      where t.company_id = $1 and t.evidence ? 'executor' and t.status <> 'descartada'
      order by (t.status = 'aberta') desc, t.priority, t.created_at desc limit 100`, [companyId]);
    const nome = await chosenName(c, companyId);
    return rows.map((t) => {
      const running = t.status === "aberta" && (t.evidence.run_id || t.evidence.campaign_id);
      if (t.origin === "proposta") t.title = proposalTitle(t.evidence.modelo, t.title, nome);
      const state: TaskState = t.status === "concluida" ? "feita" : running ? "em_andamento" : t.evidence.escolhida_em ? "na_fila" : "a_fazer";
      return { id: t.id, title: t.title, description: t.description, status: t.status, priority: t.priority, createdAt: t.created_at, closedAt: t.closed_at,
        executor: t.evidence.executor as string, modelo: t.evidence.modelo as string, categoria: t.evidence.categoria as string, simulated: t.evidence.simulada === true || t.run_simulated === true,
        state, lastFailure: typeof t.evidence.ultima_falha === "string" ? t.evidence.ultima_falha : null,
        analysisRunId: t.run_agent === "analista_contexto" && t.run_status === "concluida" ? t.run_agent_id : null,
        entrega: t.entrega ? { titulo: t.entrega.titulo, resumo: t.entrega.resumo, documento: t.entrega.documento } : null };
    });
  });
}
