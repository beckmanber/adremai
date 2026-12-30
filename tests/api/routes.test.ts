import { LEGAL_DOCS } from "@/lib/legal/documents";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";
import { one } from "../support/fixtures";

// Rotas de API com sessão simulada (o ator vem do mock de getActor, como viria do
// Supabase verificado) e banco Postgres real. AC01 na camada de API, CSRF, validação.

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
const messages = await import("@/app/api/companies/[id]/messages/route");
const mandate = await import("@/app/api/companies/[id]/mandate/route");
const decisions = await import("@/app/api/companies/[id]/decisions/route");
const readiness = await import("@/app/api/companies/[id]/readiness/route");
const claim = await import("@/app/api/companies/[id]/readiness/claim/route");
const documents = await import("@/app/api/companies/[id]/documents/[artifactId]/route");
const control = await import("@/app/api/companies/[id]/control/route");
const erase = await import("@/app/api/me/erase/route");

const ORIGIN = "http://localhost:3000";
const req = (path: string, init: { method?: string; body?: unknown; origin?: string | null; contentType?: string } = {}) => {
  const headers: Record<string, string> = { host: "localhost:3000" };
  if (init.origin !== null) headers.origin = init.origin ?? ORIGIN;
  if (init.body !== undefined) headers["content-type"] = init.contentType ?? "application/json";
  return new Request(`${ORIGIN}${path}`, { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers,
    body: init.body === undefined ? undefined : typeof init.body === "string" ? init.body : JSON.stringify(init.body) });
};
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const drain = async () => {
  while (pending.length) await pending.shift()!();
};

describe("API da cofundadora", () => {
  const db = useTestDb();
  let ana: string;
  let bruno: string;
  let anaCompany: string;

  beforeAll(async () => {
    setPoolForTests(db.pool);
    process.env.ADREMAI_SIMULATION_DELAY_MS = "0";
    ana = await db.createUser("ana@test.local");
    bruno = await db.createUser("bruno@test.local");
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => {
    session.actor = { userId: ana, email: "ana@test.local" };
  });

  it("sem sessão: 401 em leitura e escrita", async () => {
    session.actor = null;
    expect((await companies.GET(req("/api/companies"))).status).toBe(401);
    expect((await companies.POST(req("/api/companies", { body: { mode: "dado" } }))).status).toBe(401);
  });

  it("mutação exige mesma origem e JSON (CSRF)", async () => {
    expect((await companies.POST(req("/api/companies", { body: { mode: "dado" }, origin: null }))).status).toBe(403);
    expect((await companies.POST(req("/api/companies", { body: { mode: "dado" }, origin: "https://evil.example" }))).status).toBe(403);
    expect((await companies.POST(req("/api/companies", { body: "mode=dado", contentType: "application/x-www-form-urlencoded" }))).status).toBe(415);
  });

  it("valida o corpo e não aceita tenant/usuário do cliente", async () => {
    const bad = await companies.POST(req("/api/companies", { body: { mode: "guiado", idea: "curta" } }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("dados_invalidos");
    // Campos extras (tenant_id, user_id) são ignorados: o tenant vem da membership.
    const r = await companies.POST(req("/api/companies", { body: { mode: "dado", tenant_id: randomUUID(), user_id: bruno } }));
    expect(r.status).toBe(201);
    anaCompany = (await r.json()).companyId;
    const owner = await one<{ role: string; user_id: string }>(db.pool,
      "select m.role, m.user_id from public.companies c join public.memberships m on m.tenant_id = c.tenant_id where c.id = $1", [anaCompany]);
    expect(owner).toEqual({ role: "owner", user_id: ana });
  });

  it("estado inicial: conversa com boas-vindas, aviso de simulação e espera de autorização", async () => {
    const r = await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), ctx({ id: anaCompany }));
    expect(r.status).toBe(200);
    const s = await r.json();
    expect(s.next).toEqual({ kind: "sem_mandato" });
    expect(s.messages.map((m: { kind: string }) => m.kind)).toEqual(["texto", "alerta"]);
    expect(s.readiness).toHaveLength(8);
    expect(s.gates.pronto_para_revisao.satisfied).toBe(false);
  });

  it("outro usuário não vê nem altera a empresa (404, auditado)", async () => {
    session.actor = { userId: bruno, email: "bruno@test.local" };
    const p = ctx({ id: anaCompany });
    expect((await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).status).toBe(404);
    expect((await messages.POST(req(`/api/companies/${anaCompany}/messages`, { body: { text: "oi", clientId: randomUUID() } }), p)).status).toBe(404);
    expect((await decisions.POST(req(`/api/companies/${anaCompany}/decisions`, { body: { topic: "nome", value: "Invasor" } }), p)).status).toBe(404);
    expect((await mandate.POST(req(`/api/companies/${anaCompany}/mandate`, { body: { delegate: true, confirm: true } }), p)).status).toBe(404);
    const list = await (await companies.GET(req("/api/companies"))).json();
    expect(list.companies).toEqual([]);
    const audit = await one<{ n: number }>(db.pool,
      "select count(*)::int n from public.audit_events where actor = $1 and action = 'company.access' and outcome = 'denied'", [bruno]);
    expect(audit.n).toBeGreaterThanOrEqual(4);
  });

  it("empresa inexistente responde 404 (igual a empresa alheia) e é auditada", async () => {
    const ghost = randomUUID();
    expect((await stateRoute.GET(req(`/api/companies/${ghost}/state`), ctx({ id: ghost }))).status).toBe(404);
    const { n } = await one<{ n: number }>(db.pool,
      "select count(*)::int n from public.audit_events where action = 'company.access' and detail->>'company_id' = $1", [ghost]);
    expect(n).toBe(1);
  });

  it("ID inválido na URL responde 404 sem tocar no banco", async () => {
    expect((await stateRoute.GET(req("/api/companies/abc/state"), ctx({ id: "abc' or 1=1 --" }))).status).toBe(404);
  });

  it("mensagem é idempotente pelo clientId e recebe resposta simulada uma vez", async () => {
    const clientId = randomUUID();
    const send = () => messages.POST(req(`/api/companies/${anaCompany}/messages`, { body: { text: "Quero algo para o meu bairro", clientId } }), ctx({ id: anaCompany }));
    const a = await (await send()).json();
    const b = await (await send()).json();
    expect(b).toEqual({ ...a, replayed: true });
    const { n } = await one<{ n: number }>(db.pool,
      "select count(*)::int n from public.messages where refs->>'in_reply_to' = $1", [a.message_id]);
    expect(n).toBe(1);
  });

  it("modo real sem teto: autorização recusada explicitamente", async () => {
    process.env.ADREMAI_PROVIDER_MODE = "real";
    try {
      const r = await mandate.POST(req(`/api/companies/${anaCompany}/mandate`, { body: { delegate: true, confirm: true } }), ctx({ id: anaCompany }));
      expect(r.status).toBe(409);
      expect((await r.json()).error).toBe("teto_nao_configurado");
    } finally {
      delete process.env.ADREMAI_PROVIDER_MODE;
    }
  });

  it("autorizar inicia o fluxo simulado até a prévia; repetir não cria outro mandato", async () => {
    const p = ctx({ id: anaCompany });
    const r = await mandate.POST(req(`/api/companies/${anaCompany}/mandate`, { body: { delegate: true, confirm: true } }), p);
    expect(r.status).toBe(201);
    const again = await mandate.POST(req(`/api/companies/${anaCompany}/mandate`, { body: { delegate: true, confirm: true } }), p);
    expect(again.status).toBe(200);
    await drain();
    const s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    expect(s.next).toEqual({ kind: "concluido" });
    expect([...new Set(s.artifacts.filter((a: { status: string }) => a.status === "valido").map((a: { kind: string }) => a.kind))].sort())
      // D47: escopo do site, nome, textos e missão são internos; missão e voz entram na Identidade e no Manual da marca.
      .toEqual(["aquisicao", "estrategia", "marca", "perfil", "pesquisa", "roadmap"]);
    expect(s.runs.every((r: { state: string }) => r.state === "succeeded")).toBe(true);
    // "Design do site" é entrega interna (fundador, 16/11/2026): existe, mas fica fora da lista, das mensagens e do link direto.
    const design = await one<{ id: string }>(db.pool, "select id from public.artifacts where company_id = $1 and kind = 'design' limit 1", [anaCompany]);
    expect(design).toBeTruthy();
    expect(s.messages.some((m: { artifactId: string | null }) => m.artifactId === design!.id)).toBe(false);
    expect((await documents.GET(req("/document"), ctx({ id: anaCompany, artifactId: design!.id }))).status).toBe(404);
  });

  it("Roadmap: progresso no estado e no documento vem da evidência do banco (D40)", async () => {
    const p = ctx({ id: anaCompany });
    const s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    const rm = s.artifacts.find((a: { kind: string; status: string }) => a.kind === "roadmap" && a.status === "valido");
    const doc = await (await documents.GET(req("/document"), ctx({ id: anaCompany, artifactId: rm.id }))).json();
    const { rows: [ev] } = await db.pool.query(`select (select status from public.builds where company_id = $1 order by version desc limit 1) as build,
      exists (select 1 from public.previews where company_id = $1 and status = 'ativa' and expires_at > now()) as preview`, [anaCompany]);
    expect(doc.live).toEqual({ buildApproved: ev.build === "aprovado_nos_testes", previewActive: ev.preview, published: false });
    const feitos = doc.content.saida.resultados.filter((r: { verificacao: string }) =>
      r.verificacao === "build_aprovado" ? doc.live.buildApproved : r.verificacao === "previa_ativa" ? doc.live.previewActive : false).length;
    expect(s.roadmap).toEqual({ done: feitos, total: doc.content.saida.resultados.length });
    // Outros documentos não carregam evidência de roadmap.
    const other = s.artifacts.find((a: { kind: string }) => a.kind === "estrategia");
    expect(await (await documents.GET(req("/document"), ctx({ id: anaCompany, artifactId: other.id }))).json()).not.toHaveProperty("live");
  });

  it("documento: só JSON para o leitor, sem PDF nem download (D40), sem iniciar jobs", async () => {
    const { rows: [a] } = await db.pool.query("select id from public.artifacts where company_id = $1 and kind = 'pesquisa'", [anaCompany]);
    const content = { body: '<script>alert("não executar")</script>', evidence: ["fonte de teste"] };
    await db.pool.query("update public.artifacts set content = $1 where id = $2", [content, a.id]);
    const path = `/api/companies/${anaCompany}/documents/${a.id}`;
    const p = ctx({ id: anaCompany, artifactId: a.id });
    const n = pending.length;
    const r = await documents.GET(req(path), p);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(r.headers.get("content-disposition")).toBeNull();
    const d = await r.json();
    expect(d).toMatchObject({ id: a.id, companyId: anaCompany, version: 1, simulated: true, content });
    expect(d.dependencies.length).toBeGreaterThan(0);
    expect(d).not.toHaveProperty("tenant_id");
    expect((await documents.GET(req(`${path}?format=json`), p)).status).toBe(200);
    // Sem PDF nem texto para baixar (D40): ler é dentro do Adremai.
    for (const f of ["pdf", "text", "html"]) expect((await documents.GET(req(`${path}?format=${f}`), p)).status).toBe(400);
    expect(pending.length).toBe(n);
  });

  it("começar uma empresa registra o aceite da versão vigente dos termos, sem duplicar (D31)", async () => {
    const rows = async (u: string) => (await db.pool.query("select document, version, context from public.legal_acceptances where user_id = $1 order by document", [u])).rows;
    session.actor = { userId: ana, email: null };
    await companies.POST(req("/api/companies", { body: { mode: "dado" } }));
    await companies.POST(req("/api/companies", { body: { mode: "dado" } }));
    const mine = await rows(ana);
    expect(mine.map((r) => r.document)).toEqual(["privacidade", "termos", "tratamento-de-dados", "uso-aceitavel"]);
    expect(mine.every((r) => r.version === LEGAL_DOCS[r.document as keyof typeof LEGAL_DOCS].version && r.context === "inicio_empresa")).toBe(true);
    expect(mine.find((r) => r.document === "privacidade")?.version).toBe("1.5");
    // Cada pessoa só lê os próprios aceites; ninguém altera o registro.
    const seen = await db.asUser(bruno, async (c) => (await c.query("select 1 from public.legal_acceptances")).rows.length);
    expect(seen).toBe(0);
    await expect(db.pool.query("update public.legal_acceptances set version = '9.9' where user_id = $1", [ana])).rejects.toThrow();
  });

  it("documentos exigem sessão, membership e vínculo com a empresa na URL", async () => {
    const { rows: [a] } = await db.pool.query("select id from public.artifacts where company_id = $1 limit 1", [anaCompany]);
    const p = ctx({ id: anaCompany, artifactId: a.id });
    session.actor = null;
    expect((await documents.GET(req("/document"), p)).status).toBe(401);
    session.actor = { userId: bruno, email: null };
    expect((await documents.GET(req("/document"), p)).status).toBe(404);
    session.actor = { userId: ana, email: null };
    const other = await (await companies.POST(req("/api/companies", { body: { mode: "dado" } }))).json();
    expect((await documents.GET(req("/document"), ctx({ id: other.companyId, artifactId: a.id }))).status).toBe(404);
    expect((await documents.GET(req("/document"), ctx({ id: anaCompany, artifactId: randomUUID() }))).status).toBe(404);
  });

  it("decisão do fundador invalida dependentes, avisa na conversa e o fluxo refaz", async () => {
    const p = ctx({ id: anaCompany });
    const r = await decisions.POST(req(`/api/companies/${anaCompany}/decisions`, { body: { topic: "nome", value: "Casa Miolo", rationale: "mais caloroso" } }), p);
    expect(r.status).toBe(201);
    const body = await r.json();
    expect(body.invalidated.map((x: { kind: string }) => x.kind).sort()).toEqual(["aquisicao", "design", "marca", "missao", "perfil", "produto", "roadmap", "voz_textos"]);
    let s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    expect(s.messages.at(-1).body).toMatch(/^Combinado: nome agora é “Casa Miolo”\. (Estou refazendo|Ficaram desatualizadas)/);
    expect(s.company.displayName).toBe("Casa Miolo");
    await drain();
    s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    expect(s.next).toEqual({ kind: "concluido" });
    expect(s.artifacts.find((a: { kind: string; status: string }) => a.kind === "marca" && a.status === "valido").version).toBe(2);
    const old = s.artifacts.find((a: { kind: string; status: string }) => a.kind === "marca" && a.status === "obsoleto");
    const oldDoc = await documents.GET(req("/document"), ctx({ id: anaCompany, artifactId: old.id }));
    expect(await oldDoc.json()).toMatchObject({ status: "obsoleto", obsoleteReason: { topic: "nome" } });
  });

  it("prontidão: aprovar entrega simulada é possível, mas declarar pronto é negado", async () => {
    const p = ctx({ id: anaCompany });
    expect((await readiness.POST(req(`/api/companies/${anaCompany}/readiness`, { body: { key: "estrategia", state: "aprovado" } }), p)).status).toBe(200);
    const bad = await readiness.POST(req(`/api/companies/${anaCompany}/readiness`, { body: { key: "lancamento", state: "aprovado" } }), p);
    expect(bad.status).toBe(409);
    const c = await (await claim.POST(req(`/api/companies/${anaCompany}/readiness/claim`, { body: { gate: "pronto_para_revisao" } }), p)).json();
    expect(c.satisfied).toBe(false);
    expect(c.blockers.some((b: { reason: string }) => b.reason === "entrega_simulada")).toBe(true);
  });

  it("controle do trabalho: pausar/retomar valem para a própria empresa; outro usuário recebe 404", async () => {
    const p = ctx({ id: anaCompany });
    const paused = await control.POST(req(`/api/companies/${anaCompany}/control`, { body: { action: "pause" } }), p);
    expect(paused.status).toBe(200);
    let s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    expect(s.next).toEqual({ kind: "em_espera" });
    expect((await control.POST(req(`/api/companies/${anaCompany}/control`, { body: { action: "resume" } }), p)).status).toBe(200);
    await drain();
    s = await (await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).json();
    expect(s.next).toEqual({ kind: "concluido" });
    session.actor = { userId: bruno, email: "bruno@test.local" };
    expect((await control.POST(req(`/api/companies/${anaCompany}/control`, { body: { action: "cancel" } }), p)).status).toBe(404);
  });

  it("viewer lê, mas não escreve", async () => {
    const viewer = await db.createUser("viewer@test.local");
    const { tenant_id } = await one<{ tenant_id: string }>(db.pool, "select tenant_id from public.companies where id = $1", [anaCompany]);
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [tenant_id, viewer]);
    session.actor = { userId: viewer, email: null };
    const p = ctx({ id: anaCompany });
    expect((await stateRoute.GET(req(`/api/companies/${anaCompany}/state`), p)).status).toBe(200);
    expect((await messages.POST(req(`/api/companies/${anaCompany}/messages`, { body: { text: "oi", clientId: randomUUID() } }), p)).status).toBe(403);
    expect((await decisions.POST(req(`/api/companies/${anaCompany}/decisions`, { body: { topic: "nome", value: "X" } }), p)).status).toBe(404);
  });
  it("excluir a conta (R16): confirmação pelo e-mail, mesma origem; acesso cortado e expurgo logo depois da resposta", async () => {
    // Sem chave secret: nenhum login real é apagado num teste (nem no Supabase de teste).
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    try {
      const carla = await db.createUser("carla@test.local");
      session.actor = { userId: carla, email: "carla@test.local" };
      expect((await companies.POST(req("/api/companies", { body: { mode: "dado" } }))).status).toBe(201);
      await drain();
      const workspaces = async () => (await db.pool.query("select tenant_id from public.memberships where user_id = $1", [carla])).rows;
      const [ws] = await workspaces();
      expect(ws).toBeTruthy();

      const wrong = await erase.POST(req("/api/me/erase", { body: { confirm: "ana@test.local", ciente: true } }));
      expect(wrong.status).toBe(400);
      expect((await wrong.json()).error).toBe("confirmacao_invalida");
      expect((await erase.POST(req("/api/me/erase", { body: { confirm: "carla@test.local", ciente: true }, origin: "https://evil.example" }))).status).toBe(403);
      // Sem a ciência marcada ("não há como recuperar"), o servidor recusa mesmo com o e-mail certo.
      expect((await erase.POST(req("/api/me/erase", { body: { confirm: "carla@test.local" } }))).status).toBe(400);
      expect((await erase.POST(req("/api/me/erase", { body: { confirm: "carla@test.local", ciente: false } }))).status).toBe(400);
      expect(await workspaces()).toHaveLength(1);

      const res = await erase.POST(req("/api/me/erase", { body: { confirm: " Carla@Test.local ", ciente: true } }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ excluida: true, workspaces: 1 });
      expect(await workspaces()).toEqual([]);
      await drain();
      expect((await db.pool.query("select count(*)::int n from public.workspaces where id = $1", [ws.tenant_id])).rows[0].n).toBe(0);
      const { rows: [e] } = await db.pool.query("select db_purged_at, auth_deleted_at from app_private.account_erasures where user_id = $1", [carla]);
      expect(e.db_purged_at).not.toBeNull();
      expect(e.auth_deleted_at).toBeNull(); // sem chave, a etapa fica pendente e visível para o worker
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
