import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";
import { one } from "../support/fixtures";

// Rotas da jornada de construção (F1) com sessão simulada e Postgres real. Sandbox e
// hospedagem SIMULADAS (padrão sem ADREMAI_SANDBOX_MODE=e2b).

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
const pending = vi.hoisted(() => [] as (() => Promise<void>)[]);
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => Promise<void>) => pending.push(fn) }));

const { setPoolForTests } = await import("@/lib/server/db");
const companies = await import("@/app/api/companies/route");
const mandate = await import("@/app/api/companies/[id]/mandate/route");
const interpret = await import("@/app/api/companies/[id]/build/interpret/route");
const state = await import("@/app/api/companies/[id]/build/state/route");
const accept = await import("@/app/api/companies/[id]/build/specs/[specId]/accept/route");
const preview = await import("@/app/api/companies/[id]/build/builds/[buildId]/preview/route");
const files = await import("@/app/api/companies/[id]/build/builds/[buildId]/files/route");
const ticket = await import("@/app/api/companies/[id]/build/previews/[previewId]/ticket/route");
const ack = await import("@/app/api/companies/[id]/build/assessments/[assessmentId]/ack/route");
const reqPublish = await import("@/app/api/companies/[id]/build/releases/[releaseId]/request-publish/route");
const decide = await import("@/app/api/companies/[id]/build/approvals/[approvalId]/decide/route");
const publish = await import("@/app/api/companies/[id]/build/releases/[releaseId]/publish/route");

const ORIGIN = "http://localhost:3000";
const req = (path: string, body?: unknown, origin: string | null = ORIGIN) => {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (origin) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
};
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const drain = async () => { while (pending.length) await pending.shift()!(); };

describe("API da construção (F1)", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let company: string;
  type S = { specs: { id: string; status: string; assessment_id: string; gaps: unknown[] }[]; builds: { id: string; status: string; release_id: string }[];
    previews: { id: string; status: string }[]; deployments: { status: string; simulated: boolean; url: string }[]; gates: Record<string, { passed: boolean; blockers: { id: string }[] }> };
  const getState = async () => (await (await state.GET(req(`/api/companies/${company}/build/state`), ctx({ id: company }))).json()) as S;

  beforeAll(async () => {
    setPoolForTests(db.pool);
    process.env.ADREMAI_SIMULATION_DELAY_MS = "0";
    process.env.PREVIEW_TICKET_SECRET = "segredo-de-teste-das-previas-123";
    ana = await db.createUser("ana@test.local");
    bruno = await db.createUser("bruno@test.local");
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => { session.actor = { userId: ana, email: null }; });

  it("interpretar exige autorização de trabalho; CSRF e validação aplicados", async () => {
    company = (await (await companies.POST(req("/api/companies", { mode: "guiado", idea: "Floricultura de bairro com entrega" }))).json()).companyId;
    const p = ctx({ id: company });
    const desc = { description: "Site da floricultura com pedidos de buquês pelo formulário e painel para eu acompanhar os pedidos." };
    expect((await interpret.POST(req(`/api/companies/${company}/build/interpret`, desc, "https://evil.example"), p)).status).toBe(403);
    expect((await interpret.POST(req(`/api/companies/${company}/build/interpret`, { description: "curto" }), p)).status).toBe(400);
    const noMandate = await interpret.POST(req(`/api/companies/${company}/build/interpret`, desc), p);
    expect(noMandate.status).toBe(409);
    expect((await noMandate.json()).error).toBe("sem_autorizacao");
    await mandate.POST(req(`/api/companies/${company}/mandate`, { delegate: true, confirm: true }), p);
    pending.length = 0; // o fluxo da conversa não é o foco aqui
    expect((await interpret.POST(req(`/api/companies/${company}/build/interpret`, desc), p)).status).toBe(202);
    await drain();
    const s = await getState();
    expect(s.specs[0]).toMatchObject({ status: "proposto" });
  });

  it("outro usuário não vê nem age (404); viewer não aceita escopo", async () => {
    session.actor = { userId: bruno, email: null };
    const p = ctx({ id: company });
    expect((await state.GET(req(`/api/companies/${company}/build/state`), p)).status).toBe(404);
    expect((await interpret.POST(req(`/api/companies/${company}/build/interpret`, { description: "x".repeat(30) }), p)).status).toBe(404);
    const viewer = await db.createUser();
    const { tenant_id } = await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [company]);
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [tenant_id, viewer]);
    session.actor = { userId: viewer, email: null };
    session.actor = { userId: viewer, email: null };
    const specId = (await getState()).specs[0].id;
    const r = await accept.POST(req(`/api/companies/${company}/build/specs/${specId}/accept`, { acknowledgeGaps: true, confirm: true }), ctx({ id: company, specId }));
    expect(r.status).toBe(404);
  });

  it("aceitar → construir → prévia → ticket em origem isolada → exportar código", async () => {
    let s = await getState();
    const specId = s.specs[0].id;
    expect((await accept.POST(req(`/api/companies/${company}/build/specs/${specId}/accept`, { acknowledgeGaps: true, confirm: true }), ctx({ id: company, specId }))).status).toBe(202);
    await drain();
    s = await getState();
    expect(s.builds[0].status).toBe("aprovado_nos_testes");
    const buildId = s.builds[0].id;
    expect((await preview.POST(req(`/api/companies/${company}/build/builds/${buildId}/preview`, { confirm: true }), ctx({ id: company, buildId }))).status).toBe(202);
    await drain();
    s = await getState();
    const previewId = s.previews[0].id;
    const t = await (await ticket.GET(req(`/api/companies/${company}/build/previews/${previewId}/ticket`), ctx({ id: company, previewId }))).json();
    const { verifyTicket, previewKey } = await import("@/lib/build/preview-ticket");
    const tk = verifyTicket(decodeURIComponent(t.url.split("t=")[1]), previewKey());
    expect(tk).toMatchObject({ pid: previewId, uid: ana });
    expect(tk!.exp - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    expect(t.url).toMatch(/^http:\/\/127\.0\.0\.1:3100\/__adremai\/entrar\?t=/);
    const exp = await files.GET(req(`/api/companies/${company}/build/builds/${buildId}/files`), ctx({ id: company, buildId }));
    expect(exp.headers.get("content-disposition")).toMatch(/attachment/);
    const body = await exp.json();
    expect(body.files.some((f: { path: string }) => f.path === "config/site.json")).toBe(true);
    session.actor = { userId: bruno, email: null };
    expect((await files.GET(req(`/api/companies/${company}/build/builds/${buildId}/files`), ctx({ id: company, buildId }))).status).toBe(404);
    expect((await ticket.GET(req(`/api/companies/${company}/build/previews/${previewId}/ticket`), ctx({ id: company, previewId }))).status).toBe(404);
  });

  it("build construído na E2B não ganha prévia simulada quando o servidor está sem E2B", async () => {
    const s = await getState();
    const buildId = s.builds[0].id;
    await db.pool.query("update public.builds set execution = 'e2b' where id = $1", [buildId]);
    try {
      const before = s.previews.length;
      const r = await preview.POST(req(`/api/companies/${company}/build/builds/${buildId}/preview`, { confirm: true }), ctx({ id: company, buildId }));
      expect(r.status).toBe(409);
      expect((await r.json()).error).toBe("previa_real_indisponivel");
      await drain();
      expect((await getState()).previews.length).toBe(before);
      const { loadCompanyState } = await import("@/lib/app/state");
      const cs = await loadCompanyState(db.pool, { userId: ana, email: null }, company);
      expect(cs!.site.newPreview).toMatchObject({ buildId, available: false });
      // Executor (caminho do fluxo automático, sem a rota): falha visível, nenhuma prévia registrada.
      const { rows: [m] } = await db.pool.query("select id, tenant_id from public.mandates where company_id = $1 and purpose = 'build' and status = 'active' order by granted_at desc limit 1", [company]);
      const { rows: [{ id: runId }] } = await db.pool.query("select public.enqueue_build_run($1, $2, $3, $4, 'reviewing', $5, $6) as id",
        [ana, m.tenant_id, company, m.id, `previa:${buildId}:teste-e2b`, { buildId }]);
      const { driveBuildRun } = await import("@/lib/build/driver");
      await driveBuildRun(db.pool, { tenantId: m.tenant_id, companyId: company }, runId, { workerId: "teste" });
      expect((await db.pool.query("select state from public.runs where id = $1", [runId])).rows[0].state).toBe("failed");
      expect((await getState()).previews.length).toBe(before);
    } finally {
      await db.pool.query("update public.builds set execution = 'simulado' where id = $1", [buildId]);
    }
  });

  it("publicação: pendências são aviso (D46); sem aprovação não publica; com aprovação publica (simulado) uma vez", async () => {
    let s = await getState();
    const release = s.builds[0].release_id;
    const p = ctx({ id: company, releaseId: release });
    expect(s.gates[release].blockers.map((b) => b.id)).not.toContain("CMP-CIENCIA");
    expect(s.gates[release].passed).toBe(true);
    // Sem aprovação decidida, a publicação é recusada.
    expect((await publish.POST(req(`/api/companies/${company}/build/releases/${release}/publish`, { confirm: true }), p)).status).not.toBe(200);
    const assessment = s.specs.find((x) => x.status === "aceito")!.assessment_id;
    expect((await ack.POST(req(`/api/companies/${company}/build/assessments/${assessment}/ack`, { confirm: true }), ctx({ id: company, assessmentId: assessment }))).status).toBe(200);
    const asked = await (await reqPublish.POST(req(`/api/companies/${company}/build/releases/${release}/request-publish`, { confirm: true }), p)).json();
    expect(asked.gate.passed).toBe(true);
    expect((await decide.POST(req(`/api/companies/${company}/build/approvals/${asked.approval_id}/decide`, { decision: "approved" }), ctx({ id: company, approvalId: asked.approval_id }))).status).toBe(200);
    const pub = await (await publish.POST(req(`/api/companies/${company}/build/releases/${release}/publish`, { confirm: true }), p)).json();
    expect(pub.url).toMatch(/simulado\.adremai\.invalid/);
    const again = await (await publish.POST(req(`/api/companies/${company}/build/releases/${release}/publish`, { confirm: true }), p)).json();
    expect(again.replayed).toBe(true);
    s = await getState();
    expect(s.deployments).toHaveLength(1);
    expect(s.deployments[0]).toMatchObject({ status: "publicado", simulated: true });
  });

  it("aprovação de outra empresa não pode ser decidida por esta rota", async () => {
    const fake = randomUUID();
    const r = await decide.POST(req(`/api/companies/${company}/build/approvals/${fake}/decide`, { decision: "approved" }), ctx({ id: company, approvalId: fake }));
    expect(r.status).toBe(404);
  });
});
