import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";
import { givePlan, one } from "../support/fixtures";

// D37: produto do cliente separado do diagnóstico interno. Conta nova sem fixtures, duas empresas
// isoladas, conversa sem diagnóstico de agente, tarefas do roadmap com estado verificado, site com
// prévia nova à vista do custo, arquivamento só do titular. Sessão simulada e Postgres real.

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
const pending = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<void>) => pending.push(fn),
}));

const { setPoolForTests } = await import("@/lib/server/db");
const companies = await import("@/app/api/companies/route");
const stateRoute = await import("@/app/api/companies/[id]/state/route");
const tasks = await import("@/app/api/companies/[id]/tasks/route");
const archive = await import("@/app/api/companies/[id]/archive/route");
const health = await import("@/app/api/companies/[id]/build/previews/[previewId]/health/route");

const ORIGIN = "http://localhost:3000";
const req = (path: string, body?: unknown) => new Request(`${ORIGIN}${path}`, {
  method: body === undefined ? "GET" : "POST",
  headers: { host: "localhost:3000", origin: ORIGIN, ...(body === undefined ? {} : { "content-type": "application/json" }) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const drain = async () => { while (pending.length) await pending.shift()!(); };
type State = {
  messages: { body: string }[]; site: { stage: string; preview: { id: string } | null; newPreview: { buildId: string; real: boolean; maxCostMicros: number; minutes: number } | null };
  company: { displayName: string };
};

describe("D37: produto do cliente separado do diagnóstico interno", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let first: string;
  let second: string;
  const as = (u: string) => { session.actor = { userId: u, email: null }; };

  beforeAll(async () => {
    setPoolForTests(db.pool);
    process.env.ADREMAI_SIMULATION_DELAY_MS = "0";
    ana = await db.createUser("ana-d37@test.local");
    bruno = await db.createUser("bruno-d37@test.local");
    // Duas empresas ativas pedem plano (ADR 0039).
    await givePlan(db.pool, ana);
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => as(ana));

  it("conta nova começa sem empresas nem fixtures; criar com início autorizado vai até o site construído e a prévia", async () => {
    expect((await (await companies.GET(req("/api/companies"))).json()).companies).toEqual([]);
    first = (await (await companies.POST(req("/api/companies", { mode: "dado", start: true }))).json()).companyId;
    second = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "Ferramenta de onboarding para times de engenharia" }))).json()).companyId;
    await drain();
    const list = (await (await companies.GET(req("/api/companies"))).json()).companies as { id: string; siteBuilt: boolean; previewLive: boolean; archived: boolean }[];
    expect(list.map((c) => c.id).sort()).toEqual([first, second].sort());
    const s: State = await (await stateRoute.GET(req(`/api/companies/${first}/state`), ctx({ id: first }))).json();
    expect(s.site.stage).toBe("construido");
    expect(s.site.preview).not.toBeNull();
    // Prévia nova à vista do custo, com a regra do servidor (sandbox simulada: sem custo).
    expect(s.site.newPreview).toMatchObject({ real: false, maxCostMicros: 0, minutes: 30 });
    expect(list.find((c) => c.id === first)).toMatchObject({ siteBuilt: true, previewLive: true, archived: false });
  });

  it("a conversa do cliente não traz diagnóstico de agente, nem o anterior a D37 (reconhecido pelo texto)", async () => {
    const thread = await one<{ id: string; tenant_id: string }>(db.pool, "select id, tenant_id from public.conversation_threads where company_id = $1", [first]);
    // Mensagem antiga de diagnóstico (sem refs.audience) e uma interna nova.
    await db.pool.query(`insert into public.messages (tenant_id, thread_id, role, kind, body, refs, simulated, dedupe_key)
      values ($1, $2, 'cofundadora', 'alerta', 'Estrategista: REPROVADO nos critérios. 3 chamada(s) de modelo, US$ 0,1234.', '{}', false, 'legado-d37'),
             ($1, $2, 'cofundadora', 'status', 'Diagnóstico interno de teste', '{"audience": "interno"}', false, 'interno-d37')`, [thread.tenant_id, thread.id]);
    const s: State = await (await stateRoute.GET(req(`/api/companies/${first}/state`), ctx({ id: first }))).json();
    const bodies = s.messages.map((m) => m.body).join("\n");
    expect(bodies).not.toMatch(/REPROVADO|Diagnóstico interno de teste|chamada\(s\) de modelo|tokens de entrada/);
    expect(s.messages.length).toBeGreaterThan(3);
    // Continuam no banco (append-only): nada foi apagado.
    expect((await one<{ n: number }>(db.pool, "select count(*)::int n from public.messages where thread_id = $1 and dedupe_key in ('legado-d37', 'interno-d37')", [thread.id])).n).toBe(2);
  });

  it("D44: a fila do cliente não mostra tarefas do roadmap nem do cliente; o roadmap continua medido no banco", async () => {
    const list = (await (await tasks.GET(req(`/api/companies/${first}/tasks`), ctx({ id: first }))).json()).tasks as { executor: string; title: string }[];
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(list.every((t) => ["documento", "tweet", "analise"].includes(t.executor))).toBe(true);
    // As tarefas do roadmap continuam no banco (progresso do Roadmap por evidência), sem duplicar.
    const n = await one<{ n: number; d: number }>(db.pool,
      "select count(*)::int n, count(distinct dedupe_key)::int d from public.tasks where company_id = $1 and origin = 'roadmap' and status = 'aberta'", [first]);
    expect(n.n).toBeGreaterThan(5);
    expect(n.n).toBe(n.d);
  });

  it("isolamento: outra conta recebe 404 em estado, tarefas, saúde da prévia e arquivamento", async () => {
    const s: State = await (await stateRoute.GET(req(`/api/companies/${first}/state`), ctx({ id: first }))).json();
    const pid = s.site.preview!.id;
    as(bruno);
    expect((await (await companies.GET(req("/api/companies"))).json()).companies).toEqual([]);
    expect((await stateRoute.GET(req(`/api/companies/${first}/state`), ctx({ id: first }))).status).toBe(404);
    expect((await tasks.GET(req(`/api/companies/${first}/tasks`), ctx({ id: first }))).status).toBe(404);
    expect((await health.GET(req(`/api/companies/${first}/build/previews/${pid}/health`), ctx({ id: first, previewId: pid }))).status).toBe(404);
    expect((await archive.POST(req(`/api/companies/${first}/archive`, { archived: true }), ctx({ id: first }))).status).toBe(404);
    // Prévia de uma empresa consultada pelo caminho da outra empresa do mesmo titular: não encontrada.
    as(ana);
    expect((await health.GET(req(`/api/companies/${second}/build/previews/${pid}/health`), ctx({ id: second, previewId: pid }))).status).toBe(404);
    expect((await (await health.GET(req(`/api/companies/${first}/build/previews/${pid}/health`), ctx({ id: first, previewId: pid }))).json()).state).toBe("simulada");
  });

  it("arquivar tira do portfólio sem apagar e só o titular pode; desarquivar volta", async () => {
    const tenant = (await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [second])).tenant_id;
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [tenant, bruno]);
    as(bruno);
    // Membro que não é titular: recusado como as demais ações de titular (404, sem revelar a ação) e nada muda.
    expect((await archive.POST(req(`/api/companies/${second}/archive`, { archived: true }), ctx({ id: second }))).status).toBe(404);
    expect((await one<{ a: string | null }>(db.pool, "select archived_at a from public.companies where id = $1", [second])).a).toBeNull();
    as(ana);
    expect((await archive.POST(req(`/api/companies/${second}/archive`, { archived: true }), ctx({ id: second }))).status).toBe(200);
    const list = (await (await companies.GET(req("/api/companies"))).json()).companies as { id: string; archived: boolean }[];
    expect(list.find((c) => c.id === second)?.archived).toBe(true);
    expect((await stateRoute.GET(req(`/api/companies/${second}/state`), ctx({ id: second }))).status).toBe(200);
    await archive.POST(req(`/api/companies/${second}/archive`, { archived: false }), ctx({ id: second }));
    expect(((await (await companies.GET(req("/api/companies"))).json()).companies as { id: string; archived: boolean }[]).find((c) => c.id === second)?.archived).toBe(false);
  });
});
