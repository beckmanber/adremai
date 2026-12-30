import { randomUUID } from "node:crypto";
import { after } from "next/server";
import type pg from "pg";
import { driveAgentRun } from "../agents/driver";
import { resolveCompany } from "../app/service";
import { driveBuildRun } from "../build/driver";
import { drivePipeline } from "../pipeline/driver";
import { processErasure } from "../privacy/erasure";
import { supabaseAuthAdmin } from "../supabase/admin";
import { driveRoutineRun } from "../routines/driver";
import { driveTaskRun } from "../tasks/driver";
import { activateTask, nextQueued, type Started } from "../tasks/service";
import { getPool } from "./db";

// Trabalho iniciado por uma rota roda depois da resposta, no próprio processo (mesma lógica do worker do
// Trigger.dev). Modo observação (ADREMAI_OBSERVE_ONLY=1): o servidor só mostra o estado e não avança execuções,
// para assistir a um laboratório real (B2) sem que o app local, em modo simulado, pegue a próxima etapa
// (incidente de 09/11/2026).

type Target = { tenantId: string; companyId: string };

function afterResponse(label: string, work: (pool: pg.Pool, workerId: string) => Promise<unknown>) {
  if (process.env.ADREMAI_OBSERVE_ONLY === "1") return;
  after(async () => {
    try {
      await work(getPool(), `inline:${randomUUID()}`);
    } catch (e) {
      console.error(`[${label}]`, e instanceof Error ? e.message : "erro");
    }
  });
}

/** Avança o fluxo de criação (despacho no processo enquanto o Trigger.dev não está ligado). */
// Um driver do fluxo por empresa neste processo: a tela consulta o estado a cada poucos segundos e pode pedir
// a retomada várias vezes; o banco já impede execução dupla (chave idempotente e lease), isto só evita trabalho à toa.
const drivingPipeline = new Set<string>();

export const driveAfterResponse = (target: Target, opts: { retryNonce?: string } = {}) => {
  if (process.env.ADREMAI_OBSERVE_ONLY === "1") return;
  if (!opts.retryNonce && drivingPipeline.has(target.companyId)) return;
  drivingPipeline.add(target.companyId);
  afterResponse("pipeline", async (pool, workerId) => {
    try {
      return await drivePipeline(pool, target, {
        workerId, delayMs: Number(process.env.ADREMAI_SIMULATION_DELAY_MS ?? 1500), retryNonce: opts.retryNonce,
      });
    } finally {
      drivingPipeline.delete(target.companyId);
    }
  });
};

/** Execução de agente pedida na tela. */
export const driveAgentAfterResponse = (tenantId: string, runId: string) =>
  afterResponse("agente", (pool, workerId) => driveAgentRun(pool, tenantId, runId, { workerId }));

export const driveBuildAfterResponse = (target: Target, runId: string) =>
  afterResponse("build", (pool, workerId) => driveBuildRun(pool, target, runId, { workerId }));

/** "Executar agora" de uma rotina. */
export const driveRoutineAfterResponse = (tenantId: string, runId: string) =>
  afterResponse("rotina", (pool, workerId) => driveRoutineRun(pool, tenantId, runId, { workerId }));

/**
 * Exclusão de conta (R16): expurgo do banco e remoção do login logo depois da resposta. Os tweets ficam para o worker,
 * que tem as chaves do X; o worker também repete o que falhar aqui.
 */
export const driveErasureAfterResponse = (userId: string) =>
  afterResponse("exclusao", async (pool) => {
    const r = await processErasure(pool, userId, { auth: supabaseAuthAdmin() ?? undefined });
    if (r.error) console.error("[exclusao]", r.error);
  });

/** Encadeamento máximo de tarefas da fila numa mesma resposta. */
const MAX_CHAIN = 5;

/**
 * Tarefa ativada: roda o executor, fecha a tarefa com a evidência do banco (aprovada → concluída; reprovada ou
 * falha → volta para a fila) e começa a próxima da fila, se houver.
 */
export function driveTaskAfterResponse(target: Target, started: Started, actor: string) {
  if (started.kind === "fila") return;
  afterResponse("tarefa", async (pool) => {
    let s: Started = started;
    let actorId = actor;
    for (let i = 0; i < MAX_CHAIN && s.kind !== "fila"; i++) {
      // Tweet sai pelo worker do X; os demais rodam aqui.
      if (s.kind !== "tweet") {
        const workerId = `inline:${randomUUID()}`;
        try {
          if (s.driver === "documento") await driveTaskRun(pool, target.tenantId, s.runId, { workerId });
          else await driveAgentRun(pool, target.tenantId, s.runId, { workerId });
        } catch (e) {
          console.error("[tarefa]", e instanceof Error ? e.message : "erro");
        }
        const fin = await pool.query("select public.finish_task_run($1, $2) as r", [target.tenantId, s.runId]).then((q) => q.rows[0]?.r, () => null);
        // A análise não fala na conversa pelo próprio agente (diagnóstico é interno): o resultado entra aqui.
        if (s.driver === "analise" && fin?.status === "concluida" && fin.task_id) {
          await pool.query(`select public.post_system_message($1, $2, (select id from public.conversation_threads where tenant_id = $2 and company_id = $3), 'texto',
            'Terminei a análise de posicionamento e a estratégia de crescimento. Está em Documentos.', $4, false, $5)`,
            [actorId, target.tenantId, target.companyId, JSON.stringify({ feed: "chat", task_id: fin.task_id }), `tarefa:${s.runId}`]).catch(() => {});
        }
      }
      const next = await nextQueued(pool, target).catch(() => null);
      if (!next) break;
      try {
        const nextActor = { userId: next.actorId, email: null };
        s = await activateTask(pool, nextActor, await resolveCompany(pool, nextActor, target.companyId, ["owner"]), next.taskId);
        actorId = next.actorId;
      } catch (e) {
        console.error("[tarefa:fila]", e instanceof Error ? e.message : "erro");
        break;
      }
    }
  });
}
