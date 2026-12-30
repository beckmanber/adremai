import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";
import { givePlan, one } from "../support/fixtures";

// Rotas de rotinas e tarefas (F3) com sessão simulada e Postgres real. Modelo simulado e
// consulta externa desligada (padrão sem ADREMAI_COMPLIANCE_FETCH=http).

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
const pending = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => pending.push(fn) }));

const { setPoolForTests } = await import("@/lib/server/db");
const companies = await import("@/app/api/companies/route");
const routines = await import("@/app/api/companies/[id]/routines/route");
const routineOne = await import("@/app/api/companies/[id]/routines/[routineId]/route");
const control = await import("@/app/api/companies/[id]/routines/[routineId]/control/route");
const run = await import("@/app/api/companies/[id]/routines/[routineId]/run/route");
const task = await import("@/app/api/companies/[id]/tasks/[taskId]/route");
const tasksRoute = await import("@/app/api/companies/[id]/tasks/route");
const { createRoutine, RoutineInput } = await import("@/lib/routines/service");

const ORIGIN = "http://localhost:3000";
const req = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST", origin: string | null = ORIGIN) => {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (origin) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const drain = async () => { while (pending.length) await pending.shift()!(); };

describe("API de rotinas (F3)", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let company: string;
  let routineId: string;
  type S = { routines: { id: string; status: string; tools: string[]; version: number }[]; occurrences: { status: string; summary: string; trigger: string }[];
    tasks: { id: string; status: string; title: string }[] };
  const getState = async () => (await (await routines.GET(req(`/api/companies/${company}/routines`), ctx({ id: company }))).json()) as S;

  beforeAll(async () => {
    setPoolForTests(db.pool);
    ana = await db.createUser("ana@test.local");
    bruno = await db.createUser("bruno@test.local");
    // Mais de uma empresa ativa pede plano (ADR 0039).
    await givePlan(db.pool, ana);
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => { session.actor = { userId: ana, email: null }; });

  it("cria Night Shift; recusa ferramenta externa, CSRF e agenda inválida", async () => {
    company = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "Floricultura de bairro com entrega" }))).json()).companyId;
    pending.length = 0;
    const p = ctx({ id: company });
    const path = `/api/companies/${company}/routines`;
    expect((await routines.POST(req(path, { kind: "night_shift" }, "POST", "https://evil.example"), p)).status).toBe(403);
    expect((await routines.POST(req(path, { kind: "night_shift", tools: ["deploy.publish"] }), p)).status).toBe(400);
    expect((await routines.POST(req(path, { kind: "night_shift", schedule: { frequency: "diaria", time: "25:00" } }), p)).status).toBe(400);
    const badTz = await routines.POST(req(path, { kind: "night_shift", timezone: "Marte/Olimpo" }), p);
    expect((await badTz.json()).error).toBe("fuso_invalido");
    const r = await routines.POST(req(path, { kind: "night_shift", tools: ["preview.expire"] }), p);
    expect(r.status).toBe(201);
    routineId = (await r.json()).routineId;
    const s = await getState();
    expect(s.routines[0].tools.sort()).toEqual(["preview.expire", "report.write", "tasks.write"]);
  });

  it("executar agora roda depois da resposta, cria tarefas e registra o histórico", async () => {
    const p = ctx({ id: company, routineId });
    const r = await run.POST(req(`/api/companies/${company}/routines/${routineId}/run`, { confirm: true }), p);
    expect(r.status).toBe(202);
    await drain();
    const s = await getState();
    expect(s.occurrences[0]).toMatchObject({ status: "concluida", trigger: "manual" });
    expect(s.tasks.length).toBeGreaterThan(0);
    const t = s.tasks[0];
    // D44: o cliente não conclui nem fecha tarefa à mão; pendência do turno da noite não é tarefa executável da fila.
    expect((await task.POST(req(`/api/companies/${company}/tasks/${t.id}`, { status: "concluida" }), ctx({ id: company, taskId: t.id }))).status).toBe(400);
    expect((await task.POST(req(`/api/companies/${company}/tasks/${t.id}`, { action: "apagar" }), ctx({ id: company, taskId: t.id }))).status).toBe(409);
    expect((await getState()).tasks.find((x) => x.id === t.id)!.status).toBe("aberta");
  });

  it("mudar ferramentas com um ciclo rodando é recusado (não interrompe o ciclo)", async () => {
    const p = ctx({ id: company, routineId });
    const r = await run.POST(req(`/api/companies/${company}/routines/${routineId}/run`, { confirm: true }), p);
    expect(r.status).toBe(202);
    // Ciclo ainda na fila (antes de drenar): a mudança de ferramentas espera.
    const e = await routineOne.PATCH(req(`/api/companies/${company}/routines/${routineId}`, { tools: ["tasks.write", "report.write", "pipeline.advance"] }, "PATCH"), p);
    expect(e.status).toBe(409);
    expect((await e.json()).error).toBe("ciclo_em_andamento");
    await drain();
    expect((await routineOne.PATCH(req(`/api/companies/${company}/routines/${routineId}`, { tools: ["tasks.write", "report.write", "pipeline.advance"] }, "PATCH"), p)).status).toBe(200);
  });

  it("editar, pausar e cancelar; outro usuário recebe 404; viewer não gerencia", async () => {
    const p = ctx({ id: company, routineId });
    const e = await routineOne.PATCH(req(`/api/companies/${company}/routines/${routineId}`, { name: "Turno da noite" }, "PATCH"), p);
    expect(e.status).toBe(200);
    expect((await control.POST(req(`/api/companies/${company}/routines/${routineId}/control`, { action: "pause" }), p)).status).toBe(200);
    const paused = await run.POST(req(`/api/companies/${company}/routines/${routineId}/run`, { confirm: true }), p);
    expect((await paused.json()).error).toBe("routine_not_runnable");

    session.actor = { userId: bruno, email: null };
    expect((await routines.GET(req(`/api/companies/${company}/routines`), ctx({ id: company }))).status).toBe(404);
    expect((await control.POST(req(`/api/companies/${company}/routines/${routineId}/control`, { action: "cancel" }), p)).status).toBe(404);
    const viewer = await db.createUser();
    const { tenant_id } = await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [company]);
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [tenant_id, viewer]);
    session.actor = { userId: viewer, email: null };
    expect((await getState()).routines).toHaveLength(1);
    expect((await control.POST(req(`/api/companies/${company}/routines/${routineId}/control`, { action: "cancel" }), p)).status).toBe(404);

    session.actor = { userId: ana, email: null };
    expect((await control.POST(req(`/api/companies/${company}/routines/${routineId}/control`, { action: "cancel" }), p)).status).toBe(200);
    expect((await getState()).routines[0].status).toBe("cancelada");
  });

  it("monitor de normas é backoffice (D30): a API do cliente não cria, não mostra e não opera", async () => {
    const c = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "SaaS de cobrança para agências" }))).json()).companyId;
    pending.length = 0;
    const p = ctx({ id: c });
    const r = await routines.POST(req(`/api/companies/${c}/routines`, { kind: "compliance_monitor" }), p);
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe("rotina_interna");
    // Criada pelo backend (como a plataforma faria), continua existindo no banco...
    const { tenant_id } = await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [c]);
    const { routineId: internal } = await createRoutine(db.pool, { userId: ana, email: null }, { tenantId: tenant_id, companyId: c, role: "owner" },
      RoutineInput.parse({ kind: "compliance_monitor" }));
    await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder)
      values ($1, $2, 'compliance_monitor', 'compliance:fonte:L1:x', 'Revisar possível mudança na LGPD', 'revisao_juridica', true)`, [tenant_id, c]);
    // ...mas não aparece no workspace nem pode ser operada por ele (404, como inexistente).
    const st = await (await routines.GET(req(`/api/companies/${c}/routines`), p)).json();
    expect(st.routines.map((x: { kind: string }) => x.kind)).not.toContain("compliance_monitor");
    expect(st).not.toHaveProperty("findings");
    expect(st).not.toHaveProperty("sources");
    expect(st.tasks.map((t: { origin: string }) => t.origin)).not.toContain("compliance_monitor");
    const tl = await (await tasksRoute.GET(req(`/api/companies/${c}/tasks`), p)).json();
    expect(JSON.stringify(tl)).not.toContain("Revisar possível mudança na LGPD");
    const ip = ctx({ id: c, routineId: internal });
    expect((await run.POST(req(`/api/companies/${c}/routines/${internal}/run`, { confirm: true }), ip)).status).toBe(404);
    expect((await control.POST(req(`/api/companies/${c}/routines/${internal}/control`, { action: "cancel" }), ip)).status).toBe(404);
    expect((await routineOne.PATCH(req(`/api/companies/${c}/routines/${internal}`, { name: "x" }, "PATCH"), ip)).status).toBe(404);
    expect((await db.pool.query("select status from public.routines where id = $1", [internal])).rows[0].status).toBe("ativa");
  });
});
