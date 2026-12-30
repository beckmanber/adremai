// Agenda diária no fuso America/Sao_Paulo (D42). Funções puras: dado "agora" e a configuração,
// dizem qual é o próximo horário de publicação, quando gerar e o que já passou. Nunca há fila
// atrasada: horário perdido não é publicado depois, a operação segue para o próximo.

export type ScheduleSettings = {
  publishTime: string; // "HH:MM" ou "HH:MM:SS"
  timezone: string;
  startDate: string; // "YYYY-MM-DD"
  leadHours: number;
  graceMinutes: number;
};

/** Partes de data/hora de um instante no fuso pedido. */
function zonedParts(at: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

/** Instante UTC de uma data e hora locais no fuso (resolve o deslocamento pelo próprio Intl, sem tabela fixa). */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm, ss = 0] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss);
  let t = guess;
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(new Date(t), timeZone);
    const [py, pm, pd] = p.date.split("-").map(Number);
    const [ph, pmin, ps] = p.time.split(":").map(Number);
    const shown = Date.UTC(py, pm - 1, pd, ph, pmin, ps);
    t += guess - shown;
  }
  return new Date(t);
}

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export type Slot = { date: string; scheduledAt: Date; generateFrom: Date; deadline: Date };

export function slotFor(date: string, s: ScheduleSettings): Slot {
  const scheduledAt = zonedToUtc(date, s.publishTime, s.timezone);
  return {
    date,
    scheduledAt,
    generateFrom: new Date(scheduledAt.getTime() - s.leadHours * 3_600_000),
    deadline: new Date(scheduledAt.getTime() + s.graceMinutes * 60_000),
  };
}

/**
 * Próximo horário ainda publicável: o de hoje se ainda não passou do prazo de tolerância, senão o de
 * amanhã. Nunca antes da data de início.
 */
export function currentSlot(now: Date, s: ScheduleSettings): Slot {
  const today = zonedParts(now, s.timezone).date;
  let date = today < s.startDate ? s.startDate : today;
  let slot = slotFor(date, s);
  if (now.getTime() > slot.deadline.getTime()) {
    date = addDays(date, 1);
    slot = slotFor(date, s);
  }
  return slot;
}

export type TickDecision = {
  slot: Slot;
  /** Criar/gerar o conteúdo deste horário agora (já dentro da janela de geração antecipada). */
  generate: boolean;
  /** Já é hora de publicar (entre o horário e o prazo). */
  publishWindow: boolean;
};

export function decide(now: Date, s: ScheduleSettings): TickDecision {
  const slot = currentSlot(now, s);
  const t = now.getTime();
  return { slot, generate: t >= slot.generateFrom.getTime(), publishWindow: t >= slot.scheduledAt.getTime() && t <= slot.deadline.getTime() };
}

