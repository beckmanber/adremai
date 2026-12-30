import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";

// Rotas do módulo Tasks do workspace (D29) com sessão simulada e Postgres real.

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));

const { setPoolForTests } = await import("@/lib/server/db");
const companies = await import("@/app/api/companies/route");
const tasks = await import("@/app/api/companies/[id]/tasks/route");

const ORIGIN = "http://localhost:3000";
const req = (path: string, body?: unknown, origin: string | null = ORIGIN) => {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (origin) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("API do módulo Tasks (W1)", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let company: string;
  beforeAll(async () => {
    setPoolForTests(db.pool);
    ana = await db.createUser("ana-tasks@test.local");
    bruno = await db.createUser("bruno-tasks@test.local");
    session.actor = { userId: ana, email: null };
    company = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "Floricultura de bairro com entrega" }))).json()).companyId;
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => { session.actor = { userId: ana, email: null }; });

  it("D44: fila só com tarefas que o Adremai faz sozinho; cliente não cria nem conclui tarefa; CSRF recusado", async () => {
    const list = await (await tasks.GET(req(`/api/companies/${company}/tasks`), ctx(company))).json();
    expect(list.tasks).toHaveLength(4);
    expect(list.tasks.every((t: { executor: string; state: string }) => ["documento", "tweet", "analise"].includes(t.executor) && t.state === "a_fazer")).toBe(true);
    const more = await tasks.POST(req(`/api/companies/${company}/tasks`, { propose: true }), ctx(company));
    expect(await more.json()).toEqual({ added: 3 });
    expect((await tasks.POST(req(`/api/companies/${company}/tasks`, { title: "Revisar fornecedores", kind: "acompanhamento" }), ctx(company))).status).toBe(400);
    expect((await tasks.POST(req(`/api/companies/${company}/tasks`, { propose: true }, "https://evil.example"), ctx(company))).status).toBe(403);
  });

  it("outro usuário não lista nem cria tarefas na empresa (404)", async () => {
    session.actor = { userId: bruno, email: null };
    expect((await tasks.GET(req(`/api/companies/${company}/tasks`), ctx(company))).status).toBe(404);
    expect((await tasks.POST(req(`/api/companies/${company}/tasks`, { propose: true }), ctx(company))).status).toBe(404);
  });
});
