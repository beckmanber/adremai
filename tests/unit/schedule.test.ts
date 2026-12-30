import { describe, expect, it } from "vitest";
import { nextOccurrence, periodStart, ScheduleSchema, zonedToUtc } from "@/lib/routines/schedule";

// Agenda com fuso IANA (R-01, R-04): horário ambíguo executa uma vez; inexistente é pulado com registro.
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

describe("conversão de horário local", () => {
  it("São Paulo (sem horário de verão desde 2019): 02:00 local = 05:00 UTC", () => {
    expect(zonedToUtc({ y: 2026, m: 10, d: 27, hh: 2, mm: 0 }, "America/Sao_Paulo").map(iso)).toEqual(["2026-10-27T05:00:00.000Z"]);
  });
  it("Nova York, início do horário de verão (08/03/2026): 02:30 não existe", () => {
    expect(zonedToUtc({ y: 2026, m: 3, d: 8, hh: 2, mm: 30 }, "America/New_York")).toEqual([]);
  });
  it("Nova York, fim do horário de verão (01/11/2026): 01:30 acontece duas vezes", () => {
    expect(zonedToUtc({ y: 2026, m: 11, d: 1, hh: 1, mm: 30 }, "America/New_York").map(iso))
      .toEqual(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  });
});

describe("próxima ocorrência", () => {
  it("diária às 02:00 em São Paulo", () => {
    const r = nextOccurrence({ frequency: "diaria", time: "02:00" }, "America/Sao_Paulo", new Date("2026-10-27T05:00:00Z"));
    expect(iso(r.at)).toBe("2026-10-28T05:00:00.000Z");
    expect(r.skipped).toEqual([]);
  });

  it("horário ambíguo executa uma única vez (a primeira)", () => {
    const s = { frequency: "diaria" as const, time: "01:30" };
    const first = nextOccurrence(s, "America/New_York", new Date("2026-11-01T00:00:00Z"));
    expect(iso(first.at)).toBe("2026-11-01T05:30:00.000Z");
    const after = nextOccurrence(s, "America/New_York", first.at!);
    expect(iso(after.at)).toBe("2026-11-02T06:30:00.000Z");
  });

  it("horário inexistente é pulado e registrado", () => {
    const r = nextOccurrence({ frequency: "diaria", time: "02:30" }, "America/New_York", new Date("2026-03-08T05:00:00Z"));
    expect(iso(r.at)).toBe("2026-03-09T06:30:00.000Z");
    expect(r.skipped).toEqual([{ local: "2026-03-08 02:30", reason: "horario_inexistente", at: new Date("2026-03-08T07:00:00.000Z") }]);
  });

  it("semanal nas segundas e quintas às 08:15", () => {
    const s = { frequency: "semanal" as const, time: "08:15", weekdays: [1, 4] };
    const a = nextOccurrence(s, "America/Sao_Paulo", new Date("2026-10-27T12:00:00Z")); // terça
    expect(iso(a.at)).toBe("2026-10-29T11:15:00.000Z"); // quinta
    expect(iso(nextOccurrence(s, "America/Sao_Paulo", a.at!).at)).toBe("2026-11-02T11:15:00.000Z"); // segunda
  });

  it("mensal no dia 5 às 09:00", () => {
    const r = nextOccurrence({ frequency: "mensal", time: "09:00", dayOfMonth: 5 }, "America/Sao_Paulo", new Date("2026-10-27T00:00:00Z"));
    expect(iso(r.at)).toBe("2026-11-05T12:00:00.000Z");
  });

  it("a cada 6 horas no minuto 10", () => {
    const s = { frequency: "horaria" as const, minute: 10, everyHours: 6 as const };
    const r = nextOccurrence(s, "America/Sao_Paulo", new Date("2026-10-27T10:00:00Z")); // 07:00 local
    expect(iso(r.at)).toBe("2026-10-27T15:10:00.000Z"); // 12:10 local
  });

  it("schema recusa formatos inválidos e fuso desconhecido é rejeitado", () => {
    expect(ScheduleSchema.safeParse({ frequency: "diaria", time: "25:00" }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ frequency: "semanal", time: "08:00", weekdays: [] }).success).toBe(false);
    expect(ScheduleSchema.safeParse({ frequency: "mensal", time: "08:00", dayOfMonth: 31 }).success).toBe(false);
    expect(() => nextOccurrence({ frequency: "diaria", time: "08:00" }, "Marte/Olimpo", new Date())).toThrow(/fuso/);
  });
});

describe("início do período (verba)", () => {
  it("dia, semana (segunda) e mês no fuso da rotina", () => {
    const at = new Date("2026-10-28T02:00:00Z"); // 27/10 23:00 em São Paulo (terça)
    expect(iso(periodStart("dia", "America/Sao_Paulo", at))).toBe("2026-10-27T03:00:00.000Z");
    expect(iso(periodStart("semana", "America/Sao_Paulo", at))).toBe("2026-10-26T03:00:00.000Z");
    expect(iso(periodStart("mes", "America/Sao_Paulo", at))).toBe("2026-10-01T03:00:00.000Z");
  });
});
