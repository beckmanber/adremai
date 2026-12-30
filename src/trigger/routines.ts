import { schedules, task } from "@trigger.dev/sdk";
import { driveRoutineRun } from "@/lib/routines/driver";
import { agentRun } from "./agents";
import { tick } from "@/lib/routines/scheduler";
import { getPool } from "@/lib/server/db";

// Rotinas (F3) no worker durável: não dependem de navegador aberto nem do servidor do Next.
// O tick roda a cada minuto, cria ocorrências de forma idempotente no banco e despacha cada
// execução com idempotencyKey por run_id; mesmo um despacho duplicado é inofensivo, porque
// o coordenador só deixa um worker reivindicar a run (lease).

export const routineRun = task({
  id: "routine-run",
  maxDuration: 900,
  run: async (payload: { tenantId: string; runId: string }, { ctx }) => {
    const r = await driveRoutineRun(getPool(), payload.tenantId, payload.runId, { workerId: `trigger:${ctx.run.id}` });
    return { outcome: r.outcome, occurrence: r.occurrence };
  },
});

// Sem cron declarado (20/11/2026): a tarefa sobe com o worker, mas fica desligada. Ligar é decisão do fundador
// (custo de uma execução por minuto): agendamento imperativo no painel da Trigger.dev, tarefa routine-tick,
// cron de minuto, janela 0 (a padrão do 4.8 é de até 60 min de atraso). Desligar = apagar o agendamento, sem deploy.
export const routineTick = schedules.task({
  id: "routine-tick",
  maxDuration: 120,
  run: async (payload) => {
    const pool = getPool();
    const results = await tick(pool, new Date());
    // Também retoma ocorrências enfileiradas que ficaram sem worker (queda entre o tick e o despacho).
    const { rows: pending } = await pool.query(
      `select x.tenant_id, x.run_id from public.routine_runs x join public.runs u on u.id = x.run_id
       where x.status in ('enfileirada', 'executando') and (u.state in ('queued', 'cancel_requested')
         or (u.state = 'running' and u.lease_expires_at < now())) limit 50`);
    for (const p of pending) {
      await routineRun.trigger({ tenantId: p.tenant_id, runId: p.run_id }, { idempotencyKey: `routine-run:${p.run_id}`, idempotencyKeyTTL: "15m" });
    }
    // Execuções de agente pedidas pelo fundador que ficaram sem worker (fila ou lease vencido).
    const { rows: agents } = await pool.query(
      `select a.tenant_id, a.run_id from public.agent_runs a join public.runs u on u.id = a.run_id
       where a.trigger = 'fundador' and a.status in ('enfileirada', 'executando') and (u.state in ('queued', 'cancel_requested')
         or (u.state = 'running' and u.lease_expires_at < now())) and u.created_at < now() - interval '30 seconds' limit 20`);
    for (const a of agents) {
      await agentRun.trigger({ tenantId: a.tenant_id, runId: a.run_id }, { idempotencyKey: `agent-run:${a.run_id}`, idempotencyKeyTTL: "15m" });
    }
    return { at: payload.timestamp, scheduled: results, dispatched: pending.length, agents: agents.length };
  },
});
