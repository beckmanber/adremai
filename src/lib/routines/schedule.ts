import { z } from "zod";

// Agenda das rotinas (R-01, R-04) em fuso IANA, sem dependências. Regras:
// - horário local ambíguo (relógio volta): executa UMA vez, na primeira ocorrência;
// - horário local inexistente (relógio pula): pulado e devolvido em `skipped` para registro.

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const ScheduleSchema = z.discriminatedUnion("frequency", [
  z.object({ frequency: z.literal("diaria"), time: HHMM }),
  z.object({ frequency: z.literal("semanal"), time: HHMM, weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
  z.object({ frequency: z.literal("mensal"), time: HHMM, dayOfMonth: z.number().int().min(1).max(28) }),
  z.object({ frequency: z.literal("horaria"), minute: z.number().int().min(0).max(59), everyHours: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12)]) }),
]);
export type Schedule = z.infer<typeof ScheduleSchema>;
type Local = { y: number; m: number; d: number; hh: number; mm: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short" });
    } catch {
      throw new Error(`fuso horário inválido: ${tz}`);
    }
    formatters.set(tz, f);
  }
  return f;
}

export function assertTimezone(tz: string) {
  fmt(tz);
}

function localParts(instant: Date, tz: string) {
  const p = Object.fromEntries(fmt(tz).formatToParts(instant).map((x) => [x.type, x.value]));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute, ss: +p.second, wd };
}

function offsetMs(instant: Date, tz: string) {
  const p = localParts(instant, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss) - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Instantes UTC correspondentes a um horário local: [] (inexistente), 1 (normal) ou 2 (ambíguo). */
export function zonedToUtc(l: Local, tz: string): Date[] {
  const guess = Date.UTC(l.y, l.m - 1, l.d, l.hh, l.mm);
  const out = new Set<number>();
  for (const probe of [guess - 86_400_000, guess, guess + 86_400_000]) {
    const t = guess - offsetMs(new Date(probe), tz);
    const p = localParts(new Date(t), tz);
    if (p.y === l.y && p.m === l.m && p.d === l.d && p.hh === l.hh && p.mm === l.mm) out.add(t);
  }
  return [...out].sort((a, b) => a - b).map((t) => new Date(t));
}

const pad = (n: number) => String(n).padStart(2, "0");

function addDays(l: { y: number; m: number; d: number }, n: number) {
  const t = new Date(Date.UTC(l.y, l.m - 1, l.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay() };
}

function timesOfDay(s: Schedule): [number, number][] {
  if (s.frequency === "horaria") return Array.from({ length: 24 / s.everyHours }, (_, i) => [i * s.everyHours, s.minute]);
  const [hh, mm] = s.time.split(":").map(Number);
  return [[hh, mm]];
}

function dayMatches(s: Schedule, day: { d: number; wd: number }) {
  if (s.frequency === "semanal") return s.weekdays.includes(day.wd);
  if (s.frequency === "mensal") return day.d === s.dayOfMonth;
  return true;
}

export type Skipped = { local: string; reason: "horario_inexistente"; at: Date };

/**
 * Próxima ocorrência estritamente depois de `after`. Ambíguo: só a primeira instância conta,
 * e a segunda é ignorada. Inexistente: pulado e devolvido em `skipped` (instante de referência:
 * o início do salto, para registro).
 */
export function nextOccurrence(s: Schedule, tz: string, after: Date): { at: Date | null; skipped: Skipped[] } {
  const start = localParts(after, tz);
  const skipped: Skipped[] = [];
  for (let i = 0; i < 400; i++) {
    const day = addDays(start, i);
    if (!dayMatches(s, day)) continue;
    for (const [hh, mm] of timesOfDay(s)) {
      const local = { y: day.y, m: day.m, d: day.d, hh, mm };
      const instants = zonedToUtc(local, tz);
      if (instants.length === 0) {
        // Referência para registro: o primeiro minuto válido depois do horário pedido.
        let ref: Date | null = null;
        for (let k = 1; k <= 180 && !ref; k++) {
          const t = new Date(Date.UTC(day.y, day.m - 1, day.d, hh, mm + k));
          const c = zonedToUtc({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes() }, tz);
          if (c.length) ref = c[0];
        }
        if (ref && ref > after) skipped.push({ local: `${day.y}-${pad(day.m)}-${pad(day.d)} ${pad(hh)}:${pad(mm)}`, reason: "horario_inexistente", at: ref });
        continue;
      }
      const first = instants[0];
      if (first > after) return { at: first, skipped };
    }
  }
  return { at: null, skipped };
}

/** Início do período de verba (dia, semana iniciando na segunda, mês) no fuso da rotina. */
export function periodStart(period: "dia" | "semana" | "mes", tz: string, at: Date): Date {
  const p = localParts(at, tz);
  let day = { y: p.y, m: p.m, d: p.d };
  if (period === "semana") day = addDays(day, -((p.wd + 6) % 7));
  if (period === "mes") day = { y: p.y, m: p.m, d: 1 };
  for (let h = 0; h < 4; h++) {
    const c = zonedToUtc({ ...day, hh: h, mm: 0 }, tz);
    if (c.length) return c[0];
  }
  throw new Error("início de período não encontrado");
}
