import type pg from "pg";
import { nextOccurrence, periodStart, ScheduleSchema } from "./schedule";

// Agendador (R-04): chamado a cada minuto pelo cron do worker. Idempotente: a ocorrência é
// única por (rotina, instante previsto) e o avanço de next_run_at usa lock otimista no banco,
// então dois agendadores simultâneos (ou um tick repetido) não duplicam execuções.

/** Atraso máximo tolerado: depois disso a ocorrência é registrada como perdida, não executada fora de hora. */
const LATE_TOLERANCE_MS = 15 * 60_000;

export type TickResult = { routineId: string; tenantId: string; scheduledFor: string; status: string; reason?: string; runId?: string }[];

export async function tick(pool: pg.Pool, now = new Date(), limit = 50): Promise<TickResult> {
  const { rows } = await pool.query("select * from public.due_routines($1, $2)", [now, limit]);
  const out: TickResult = [];
  for (const r of rows) {
    const scheduledFor = new Date(r.next_run_at);
    const parsed = ScheduleSchema.safeParse(r.schedule);
    if (!parsed.success) {
      // Agenda inválida não roda nem some: fica registrada e a rotina deixa de vencer.
      await pool.query("select public.enqueue_routine_occurrence($1, $2, null, 'agenda', $2, true)", [r.id, scheduledFor]);
      out.push({ routineId: r.id, tenantId: r.tenant_id, scheduledFor: scheduledFor.toISOString(), status: "pulada", reason: "agenda_invalida" });
      continue;
    }
    const late = now.getTime() - scheduledFor.getTime() > LATE_TOLERANCE_MS;
    const after = late ? now : scheduledFor;
    const next = nextOccurrence(parsed.data, r.timezone, after);
    for (const s of next.skipped) await pool.query("select public.record_routine_skip($1, $2, $3)", [r.id, s.at, s.reason]);
    const ps = periodStart(r.period, r.timezone, scheduledFor);
    const { rows: [res] } = await pool.query("select public.enqueue_routine_occurrence($1, $2, $3, 'agenda', $4, $5) as r",
      [r.id, scheduledFor, next.at, ps, late]);
    out.push({ routineId: r.id, tenantId: r.tenant_id, scheduledFor: scheduledFor.toISOString(), status: res.r.status, reason: res.r.reason, runId: res.r.run_id });
  }
  return out;
}
