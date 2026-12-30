import type pg from "pg";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { enqueueAgent } from "../agents/service";
import { AGENTS } from "../agents/registry";
import { creditBalance, releaseCredits, reserveCredits } from "../billing/service";
import { callFn } from "../server/db";
import { startXCampaign } from "../social/x-campaigns";
import { chosenName } from "../app/company-name";
import { proposalTitle, templateOf } from "./catalog";
import { taskObjective } from "./driver";
import { WRITER_AGENT, WRITER_CAP_MICROS, WRITER_MAX_OUTPUT, WRITER_MODEL, WRITER_TOOLS, writerPromptHash } from "./writer";

// Ativar, deixar para depois e apagar tarefas (fundador, 09/11/2026). Ativar inicia o executor real da tarefa;
// se o Adremai já estiver executando outra, ela entra na fila e começa quando a anterior terminar.

export type Started = { kind: "agente"; runId: string; driver: "documento" | "analise" } | { kind: "tweet" } | { kind: "fila" };

type TaskRow = { id: string; title: string; status: string; evidence: Record<string, unknown> };

async function loadTask(pool: pg.Pool, s: Scope, taskId: string): Promise<TaskRow> {
  const { rows: [t] } = await pool.query("select id, title, status, evidence from public.tasks where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, taskId]);
  if (!t) throw new AppError(404, "tarefa_nao_encontrada", "Tarefa não encontrada.");
  if (t.status !== "aberta" || !t.evidence?.executor) throw new AppError(409, "tarefa_fechada", "Esta tarefa não está mais na fila.");
  if (t.evidence.run_id || t.evidence.campaign_id) throw new AppError(409, "tarefa_em_andamento", "Esta tarefa já está em andamento.");
  return t;
}

/** Ativa a tarefa agora. Ocupado com outra execução → fica na fila ("ativar depois"). */
export async function activateTask(pool: pg.Pool, actor: Actor, s: Scope, taskId: string): Promise<Started> {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta ativa tarefas.");
  const t = await loadTask(pool, s, taskId);
  const tpl = templateOf(t.evidence.modelo);
  if (!tpl) throw new AppError(409, "tarefa_sem_executor", "Esta tarefa não tem executor.");
  const key = `tarefa:${t.id}:${Date.now().toString(36)}`;
  // Ocupado com outra execução: vai para a fila sem gastar tentativa nem cota do dia.
  if (tpl.executor !== "tweet") {
    const { rowCount } = await pool.query(`select 1 from public.agent_runs where tenant_id = $1 and company_id = $2 and trigger = 'fundador'
      and status in ('enfileirada', 'executando') limit 1`, [s.tenantId, s.companyId]);
    if (rowCount) { await deferTask(pool, actor, s, taskId); return { kind: "fila" }; }
  }
  // Saldo conferido antes de gastar tentativa ou cota do dia. Tweet: o worker reserva o crédito na hora de escrever.
  await requireCredits(pool, s, tpl.creditos);
  // Reserva no banco antes de qualquer custo: até 10 execuções por conta em 24 h e 3 tentativas por tarefa.
  const attempt = await callFn<number>(pool, "reserve_task_start", [actor.userId, s.tenantId, s.companyId, t.id]);
  // Créditos (ADR 0039): reservados antes do executor; o fim da execução liquida (concluída) ou estorna (finish_task_run).
  let hold: string | null = null;
  try {
    if (tpl.executor !== "tweet") {
      hold = (await reserveCredits(pool, { tenantId: s.tenantId, companyId: s.companyId, action: "tarefa", amount: tpl.creditos,
        key: `tarefa:${t.id}:${attempt}`, autonomous: false })).holdId;
    }
  } catch (e) {
    await pool.query(`update public.tasks set evidence = evidence || jsonb_build_object('tentativas', greatest(0, coalesce((evidence ->> 'tentativas')::int, 1) - 1))
      where tenant_id = $1 and company_id = $2 and id = $3`, [s.tenantId, s.companyId, t.id]);
    throw e;
  }
  const withHold = (x: Record<string, unknown>) => JSON.stringify(hold ? { ...x, credit_hold: hold } : x);
  try {
    if (tpl.executor === "tweet") {
      const c = await startXCampaign(pool, actor, s, { frequency: "uma_vez", hour: 12 });
      await callFn(pool, "mark_task_started", [actor.userId, s.tenantId, s.companyId, t.id, JSON.stringify({ campaign_id: c.id })]);
      return { kind: "tweet" };
    }
    const r = tpl.executor === "analise"
      ? await enqueueAgent(pool, actor, s, AGENTS.analista_contexto, AGENTS.analista_contexto.defaultObjective, key)
      : await callFn<{ agent_run_id: string; run_id: string }>(pool, "enqueue_agent_run", [actor.userId, s.tenantId, s.companyId,
        WRITER_AGENT.id, WRITER_AGENT.version, writerPromptHash(), WRITER_MODEL.provider, WRITER_MODEL.model, taskObjective(tpl.id, proposalTitle(tpl.id, t.title, await chosenName(pool, s.companyId))),
        JSON.stringify(WRITER_TOOLS), WRITER_CAP_MICROS.toString(), WRITER_MAX_OUTPUT, key]);
    await callFn(pool, "mark_task_started", [actor.userId, s.tenantId, s.companyId, t.id, withHold({ run_id: r.run_id, agent_run_id: r.agent_run_id })]);
    return { kind: "agente", runId: r.run_id, driver: tpl.executor };
  } catch (e) {
    // Nada começou: o crédito volta.
    if (hold) await releaseCredits(pool, s.tenantId, hold, "nao_iniciada").catch(() => {});
    // Outra tarefa em execução: esta entra na fila e começa quando a anterior terminar.
    if (e instanceof Error && /agent_run_in_progress/.test(e.message)) {
      await deferTask(pool, actor, s, taskId);
      return { kind: "fila" };
    }
    if (e instanceof Error && /agent_lab_requires_synthetic_company/.test(e.message)) {
      throw new AppError(409, "executor_em_liberacao", "Este tipo de tarefa ainda está em liberação para empresas reais.");
    }
    throw e;
  }
}

/** Saldo suficiente para a ação (empresa fictícia não consome créditos). */
async function requireCredits(pool: pg.Pool, s: Scope, n: number) {
  const { rows: [c] } = await pool.query("select data_class from public.companies where tenant_id = $1 and id = $2", [s.tenantId, s.companyId]);
  if (c?.data_class !== "real") return;
  if ((await creditBalance(pool, s.tenantId)).total < n) throw new AppError(402, "sem_creditos", "Seus créditos acabaram. Compre um pacote ou mude de plano para seu cofundador continuar.");
}

/** "Ativar depois": entra na fila do Adremai, que a executa assim que terminar a tarefa atual. */
export async function deferTask(pool: pg.Pool, actor: Actor, s: Scope, taskId: string) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta ativa tarefas.");
  await loadTask(pool, s, taskId);
  await callFn(pool, "choose_task", [actor.userId, s.tenantId, taskId]);
  return { queued: true };
}

/** Próxima tarefa na fila desta empresa (a mais antiga escolhida), para começar quando a atual terminar. */
export async function nextQueued(pool: pg.Pool, t: { tenantId: string; companyId: string }) {
  const { rows: [n] } = await pool.query(`select id, evidence ->> 'escolhida_por' as actor from public.tasks
    where tenant_id = $1 and company_id = $2 and status = 'aberta' and evidence ? 'executor' and evidence ? 'escolhida_em'
      and not (evidence ? 'run_id') and not (evidence ? 'campaign_id') order by evidence ->> 'escolhida_em' limit 1`, [t.tenantId, t.companyId]);
  return n ? { taskId: n.id as string, actorId: n.actor as string } : null;
}

/** Apagar: sai da fila e não volta (a chave fica usada). Em andamento não se apaga. */
export async function discardTask(pool: pg.Pool, actor: Actor, s: Scope, taskId: string) {
  if (s.role === "viewer") throw new AppError(403, "somente_leitura", "Seu acesso é somente leitura.");
  await loadTask(pool, s, taskId);
  await callFn(pool, "set_task_status", [actor.userId, s.tenantId, taskId, "descartada"]);
  return { removed: true };
}
