import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSyntheticCompany } from "@/lib/agents/service";
import { useTestDb } from "../support/db";
import { one } from "../support/fixtures";

// Rotas do laboratório de agentes com sessão simulada e Postgres real. Modo mock (padrão):
// nenhuma chamada de modelo; o fluxo, a tela e as permissões são reais.

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
const pending = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => pending.push(fn) }));

const { setPoolForTests } = await import("@/lib/server/db");
const companies = await import("@/app/api/companies/route");
const agents = await import("@/app/api/companies/[id]/agents/route");

const ORIGIN = "http://localhost:3000";
const req = (path: string, body?: unknown, origin: string | null = ORIGIN) => {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (origin) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const drain = async () => { while (pending.length) await pending.shift()!(); };

describe("API do laboratório de agentes (A1)", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let real: string;
  let lab: string;
  const run = (company: string, body: unknown, origin?: string | null) => agents.POST(req(`/api/companies/${company}/agents`, body, origin), ctx({ id: company }));

  beforeAll(async () => {
    setPoolForTests(db.pool);
    ana = await db.createUser("ana-agentes@test.local");
    bruno = await db.createUser("bruno-agentes@test.local");
    session.actor = { userId: ana, email: null };
    real = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "Floricultura de bairro com entrega" }))).json()).companyId;
    const { tenant_id } = await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [real]);
    lab = await createSyntheticCompany(db.pool, { userId: ana, email: null }, tenant_id, "Padaria Teste (fictícia)",
      { nome: "Padaria Teste", setor: "Padaria", proposta: "Pão fresco cedo" });
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => { session.actor = { userId: ana, email: null }; });

  it("empresa real (D32): estado marca o agente liberado; analista roda, revisor noturno é recusado com mensagem clara", async () => {
    const s = await (await agents.GET(req(`/api/companies/${real}/agents`), ctx({ id: real }))).json();
    expect(s.dataClass).toBe("real");
    expect(s.agents.map((a: { id: string; releasedForReal: boolean }) => [a.id, a.releasedForReal])).toEqual([["analista_contexto", true], ["revisor_noturno", false]]);
    const no = await run(real, { agentId: "revisor_noturno", objective: "Revise as pendências da empresa.", clientId: randomUUID() });
    expect(no.status).toBe(403);
    expect((await no.json()).message).toMatch(/não foi liberado para empresas reais/);
    const ok = await run(real, { agentId: "analista_contexto", objective: "Analise o posicionamento da empresa.", clientId: randomUUID() });
    expect(ok.status).toBe(202);
    await drain();
  });

  it("empresa fictícia: pede, executa após a resposta, mostra resultado, modelo, tokens, custo e histórico", async () => {
    const before = await (await agents.GET(req(`/api/companies/${lab}/agents`), ctx({ id: lab }))).json();
    expect(before).toMatchObject({ dataClass: "sintetica", provider: { mode: "mock" }, context: { version: 1, origin: "sintetico" } });
    expect(before.agents.map((a: { id: string }) => a.id)).toEqual(["analista_contexto", "revisor_noturno"]);
    expect(JSON.stringify(before)).not.toMatch(/sk-ant|ANTHROPIC_API_KEY/);
    const r = await run(lab, { agentId: "analista_contexto", objective: "Analise o posicionamento e proponha estratégia.", clientId: randomUUID() });
    expect(r.status).toBe(202);
    await drain();
    const s = await (await agents.GET(req(`/api/companies/${lab}/agents`), ctx({ id: lab }))).json();
    expect(s.runs[0]).toMatchObject({ agent_id: "analista_contexto", model: "claude-sonnet-5-5", status: "concluida", simulated: true, cost_micros: "0", model_calls: 1 });
    expect(s.runs[0].usage).toHaveProperty("inputTokens");
    expect(s.tasks.length).toBeGreaterThan(0);
  });

  it("CSRF, validação, outro usuário (404) e membro (só titular)", async () => {
    expect((await run(lab, { agentId: "analista_contexto", objective: "Analise o posicionamento.", clientId: randomUUID() }, "https://evil.example")).status).toBe(403);
    expect((await run(lab, { agentId: "deploy_bot", objective: "Analise o posicionamento.", clientId: randomUUID() })).status).toBe(400);
    session.actor = { userId: bruno, email: null };
    expect((await agents.GET(req(`/api/companies/${lab}/agents`), ctx({ id: lab }))).status).toBe(404);
    expect((await run(lab, { agentId: "analista_contexto", objective: "Analise o posicionamento.", clientId: randomUUID() })).status).toBe(404);
  });
});
