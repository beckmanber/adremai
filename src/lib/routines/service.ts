import type pg from "pg";
import { z } from "zod";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";
import { assertTimezone, nextOccurrence, periodStart, ScheduleSchema, type Schedule } from "./schedule";

// Operações de rotinas em nome de um ator verificado (F3). Toda autorização final é do banco
// (owner, tenant, mandato, lista de ferramentas internas); aqui só validação e defaults.

const ROUTINE_TOOLS = ["model.generate", "tasks.write", "report.write", "pipeline.advance", "preview.expire", "compliance.fetch", "agent.review"] as const;
const REQUIRED_TOOLS = ["tasks.write", "report.write"];
const MANDATE_DAYS = 90;
const PERIOD_DAYS = { dia: 1, semana: 7, mes: 31 } as const;

const PRESETS = {
  night_shift: {
    name: "Turno da noite", objective: "Revisar pendências da empresa, preparar tarefas e executar o trabalho interno permitido enquanto você não está.",
    schedule: { frequency: "diaria", time: "00:00" } as Schedule, tools: ["tasks.write", "report.write", "preview.expire"],
  },
  compliance_monitor: {
    name: "Monitoramento de conformidade", objective: "Revisar as fontes oficiais de LGPD, consumidor, acessibilidade e plataformas e registrar possíveis mudanças para revisão humana.",
    schedule: { frequency: "diaria", time: "06:00" } as Schedule, tools: ["tasks.write", "report.write", "compliance.fetch"],
  },
  custom: { name: "Rotina", objective: "", schedule: { frequency: "diaria", time: "09:00" } as Schedule, tools: ["tasks.write", "report.write"] },
} as const;

export const RoutineInput = z.object({
  kind: z.enum(["night_shift", "compliance_monitor", "custom"]),
  name: z.string().trim().min(1).max(120).optional(),
  objective: z.string().trim().min(1).max(1000).optional(),
  instructions: z.string().max(4000).default(""),
  schedule: ScheduleSchema.optional(),
  timezone: z.string().min(1).max(64).default("America/Sao_Paulo"),
  tools: z.array(z.enum(ROUTINE_TOOLS)).max(ROUTINE_TOOLS.length).optional(),
  perRunCapMicros: z.number().int().min(0).max(5_000_000).default(0),
  period: z.enum(["dia", "semana", "mes"]).default("mes"),
  periodCapMicros: z.number().int().min(0).max(50_000_000).default(0),
});
export type RoutineInputT = z.infer<typeof RoutineInput>;

export const RoutinePatch = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  objective: z.string().trim().min(1).max(1000).optional(),
  instructions: z.string().max(4000).optional(),
  schedule: ScheduleSchema.optional(),
  timezone: z.string().min(1).max(64).optional(),
  tools: z.array(z.enum(ROUTINE_TOOLS)).max(ROUTINE_TOOLS.length).optional(),
  perRunCapMicros: z.number().int().min(0).max(5_000_000).optional(),
  period: z.enum(["dia", "semana", "mes"]).optional(),
  periodCapMicros: z.number().int().min(0).max(50_000_000).optional(),
});

const owner = (s: Scope) => {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta pode gerenciar rotinas.");
};

function checkTools(tools: readonly string[]) {
  const set = [...new Set(tools)];
  for (const t of REQUIRED_TOOLS) if (!set.includes(t)) set.push(t);
  // A revisão por agente usa modelo: a verba da rotina precisa cobrir a chamada.
  if (set.includes("agent.review") && !set.includes("model.generate")) set.push("model.generate");
  return set;
}

function nextRun(schedule: Schedule, tz: string, now = new Date()) {
  try {
    assertTimezone(tz);
  } catch {
    throw new AppError(400, "fuso_invalido", "Fuso horário inválido. Use um nome IANA, como America/Sao_Paulo.");
  }
  const n = nextOccurrence(schedule, tz, now).at;
  if (!n) throw new AppError(400, "agenda_sem_ocorrencia", "Esta agenda não tem próxima execução.");
  return n;
}

function mandateCap(period: keyof typeof PERIOD_DAYS, periodCap: number) {
  return BigInt(periodCap) * BigInt(Math.ceil(MANDATE_DAYS / PERIOD_DAYS[period]));
}

export async function createRoutine(pool: pg.Pool, actor: Actor, s: Scope, input: RoutineInputT) {
  owner(s);
  const preset = PRESETS[input.kind];
  const objective = input.objective ?? preset.objective;
  if (!objective) throw new AppError(400, "objetivo_obrigatorio", "Descreva o objetivo da rotina.");
  if (input.periodCapMicros < input.perRunCapMicros) {
    throw new AppError(400, "verba_inconsistente", "A verba do período precisa ser maior ou igual à verba por execução.");
  }
  const schedule = input.schedule ?? preset.schedule;
  const tools = checkTools(input.tools ?? preset.tools);
  const id = await callFn<string>(pool, "create_routine", [actor.userId, s.tenantId, s.companyId, input.kind, input.name ?? preset.name, objective,
    input.instructions, schedule, input.timezone, JSON.stringify(tools), "USD", input.perRunCapMicros, input.period, input.periodCapMicros,
    mandateCap(input.period, input.periodCapMicros).toString(), new Date(Date.now() + MANDATE_DAYS * 86400_000), nextRun(schedule, input.timezone)]);
  return { routineId: id };
}

export async function updateRoutine(pool: pg.Pool, actor: Actor, s: Scope, routineId: string, patch: z.infer<typeof RoutinePatch>) {
  owner(s);
  const { rows: [r] } = await pool.query("select * from public.routines where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, routineId]);
  if (!r) throw new AppError(404, "routine_not_found", "Rotina não encontrada.");
  const schedule = patch.schedule ?? r.schedule;
  const tz = patch.timezone ?? r.timezone;
  const period = patch.period ?? r.period;
  const perRun = patch.perRunCapMicros ?? Number(r.per_run_cap_micros);
  const periodCap = patch.periodCapMicros ?? Number(r.period_cap_micros);
  if (periodCap < perRun) throw new AppError(400, "verba_inconsistente", "A verba do período precisa ser maior ou igual à verba por execução.");
  const tools = patch.tools ? checkTools(patch.tools) : undefined;
  // Ferramentas ou verba novas renovam a autorização da rotina e encerrariam o ciclo em andamento: espera ele terminar.
  if ((tools || patch.periodCapMicros !== undefined || patch.period !== undefined || patch.perRunCapMicros !== undefined)) {
    const { rowCount } = await pool.query("select 1 from public.routine_runs where tenant_id = $1 and routine_id = $2 and status in ('enfileirada', 'executando')", [s.tenantId, routineId]);
    if (rowCount) throw new AppError(409, "ciclo_em_andamento", "Há um ciclo rodando agora. Mude isso quando ele terminar, para não interrompê-lo.");
  }
  const moneyChanged = patch.periodCapMicros !== undefined || patch.period !== undefined;
  const dbPatch = {
    name: patch.name, objective: patch.objective, instructions: patch.instructions, schedule: patch.schedule, timezone: patch.timezone, tools,
    per_run_cap_micros: patch.perRunCapMicros, period: patch.period, period_cap_micros: patch.periodCapMicros,
  };
  const scheduleChanged = patch.schedule !== undefined || patch.timezone !== undefined;
  return callFn(pool, "update_routine", [actor.userId, s.tenantId, routineId, JSON.stringify(dbPatch),
    scheduleChanged || r.status === "requer_renovacao" ? nextRun(schedule, tz) : null,
    moneyChanged ? mandateCap(period, periodCap).toString() : null, new Date(Date.now() + MANDATE_DAYS * 86400_000)]);
}

export async function controlRoutine(pool: pg.Pool, actor: Actor, s: Scope, routineId: string, action: "pause" | "resume" | "cancel") {
  owner(s);
  const { rows: [r] } = await pool.query("select schedule, timezone from public.routines where tenant_id = $1 and company_id = $2 and id = $3",
    [s.tenantId, s.companyId, routineId]);
  if (!r) throw new AppError(404, "routine_not_found", "Rotina não encontrada.");
  // Retomar não executa o que foi perdido durante a pausa: agenda a próxima ocorrência futura.
  const next = action === "resume" ? nextRun(ScheduleSchema.parse(r.schedule), r.timezone) : null;
  return { status: await callFn<string>(pool, "control_routine", [actor.userId, s.tenantId, routineId, action, next]) };
}

export async function runRoutineNow(pool: pg.Pool, actor: Actor, s: Scope, routineId: string) {
  owner(s);
  const { rows: [r] } = await pool.query("select period, timezone from public.routines where tenant_id = $1 and company_id = $2 and id = $3",
    [s.tenantId, s.companyId, routineId]);
  if (!r) throw new AppError(404, "routine_not_found", "Rotina não encontrada.");
  return callFn<{ status: string; reason?: string; run_id?: string; occurrence_id?: string }>(pool, "run_routine_now",
    [actor.userId, s.tenantId, routineId, periodStart(r.period, r.timezone, new Date())]);
}

/**
 * Rotinas internas da plataforma (D30, ADR 0012): o monitoramento de normas e de políticas de
 * provedores é backoffice do operador, não rotina do cliente. O backend continua igual; a API
 * do workspace não cria, não mostra e não opera essas rotinas.
 */
const INTERNAL_ROUTINE_KINDS = ["compliance_monitor"] as const;
const INTERNAL_TASK_ORIGINS = ["compliance_monitor"];
export const isInternalRoutine = (kind: string) => (INTERNAL_ROUTINE_KINDS as readonly string[]).includes(kind);

/** Recusa operar, pelo workspace, uma rotina interna (404 indistinguível de inexistente). */
export async function assertClientRoutine(pool: pg.Pool, s: Scope, routineId: string) {
  const { rows: [r] } = await pool.query("select kind from public.routines where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, routineId]);
  if (!r || isInternalRoutine(r.kind)) throw new AppError(404, "routine_not_found", "Rotina não encontrada.");
}

/** Visão do workspace: sem rotinas internas, suas ocorrências, tarefas, achados e fontes. */
export function clientRoutinesView(st: Awaited<ReturnType<typeof loadRoutinesState>>) {
  const internal = new Set(st.routines.filter((r) => isInternalRoutine(r.kind)).map((r) => r.id));
  return {
    routines: st.routines.filter((r) => !internal.has(r.id)),
    occurrences: st.occurrences.filter((o) => !internal.has(o.routine_id)),
    tasks: st.tasks.filter((t) => !INTERNAL_TASK_ORIGINS.includes(t.origin)),
  };
}

/** Estado das rotinas, ocorrências, tarefas e achados de compliance (RLS do usuário). */
export async function loadRoutinesState(pool: pg.Pool, actor: Actor, companyId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const q = async (sql: string) => (await c.query(sql, [companyId])).rows;
    const routines = await q(`select r.id, r.kind, r.name, r.objective, r.instructions, r.schedule, r.timezone, r.tools, r.currency,
        r.per_run_cap_micros, r.period, r.period_cap_micros, r.status, r.next_run_at, r.version, r.created_at, r.updated_at
      from public.routines r where r.company_id = $1 order by r.created_at`);
    const occurrences = await q(`select x.id, x.routine_id, x.scheduled_for, x.trigger, x.status, x.skip_reason, x.summary, x.result, x.cost_micros,
        x.created_at, x.finished_at, x.run_id from public.routine_runs x join public.routines r on r.id = x.routine_id
      where r.company_id = $1 order by x.scheduled_for desc limit 60`);
    const tasks = await q(`select id, origin, title, description, kind, requires_founder, priority, status, evidence, created_at, closed_at
      from public.tasks where company_id = $1 order by (status = 'aberta') desc, priority, created_at desc limit 100`);
    const findings = await q(`select f.id, f.source_id, s.title as source_title, s.url, f.kind, f.status, f.changes, f.detected_at, f.task_id
      from public.compliance_findings f join public.compliance_sources s on s.id = f.source_id where f.company_id = $1 order by f.detected_at desc limit 50`);
    const sources = (await c.query(`select s.id, s.title, s.url, k.checked_at, k.ok, k.error from public.compliance_sources s
      left join lateral (select * from public.compliance_source_checks k where k.source_id = s.id order by k.checked_at desc limit 1) k on true
      where s.active order by s.id`)).rows;
    return { routines, occurrences, tasks, findings, sources };
  });
}
