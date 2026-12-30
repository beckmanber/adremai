import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, one } from "../support/fixtures";

// Revisão de segurança (29/10/2026): limite de taxa no banco (várias instâncias), teto diário,
// lookup por chave herdada, tarefa de outra empresa do mesmo tenant, TLS do banco e segredo da prévia.

const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));

const { setPoolForTests, sslFor } = await import("@/lib/server/db");
const { route, ok } = await import("@/lib/server/http");
const { fromDbError } = await import("@/lib/app/errors");
const { legalDoc } = await import("@/lib/legal/documents");
const { previewKey } = await import("@/lib/build/preview-ticket");
const proxy = await import("../../scripts/preview-proxy.mjs");
const legalPdf = await import("@/app/legal/[slug]/pdf/route");
const taskRoute = await import("@/app/api/companies/[id]/tasks/[taskId]/route");

const ORIGIN = "http://localhost:3000";
const post = (path: string, body: unknown, origin: string | null = ORIGIN) => new Request(`${ORIGIN}${path}`, {
  method: "POST", body: JSON.stringify(body),
  headers: { host: "localhost:3000", "content-type": "application/json", ...(origin ? { origin } : {}) },
});

describe("revisão de segurança", () => {
  const db = useTestDb();
  let user: string;

  beforeAll(async () => {
    setPoolForTests(db.pool);
    user = await db.createUser();
  });
  afterAll(() => setPoolForTests(undefined));
  beforeEach(() => {
    session.actor = { userId: user, email: null };
  });

  it("hit_rate_limit é atômico: 40 acessos simultâneos com limite 10 deixam passar exatamente 10", async () => {
    const key = `teste:${crypto.randomUUID()}:60`;
    const results = await Promise.all(Array.from({ length: 40 }, () =>
      one<{ r: boolean }>(db.pool, "select public.hit_rate_limit($1, 10, 60) r", [key])));
    expect(results.filter((x) => !x.r)).toHaveLength(10);
    // Outra chave (outro usuário ou outra janela) tem contador próprio.
    expect((await one<{ r: boolean }>(db.pool, "select public.hit_rate_limit($1, 10, 60) r", [`${key}:outra`])).r).toBe(false);
    await expect(db.pool.query("select public.hit_rate_limit('', 10, 60)")).rejects.toThrow("invalid_rate_key");
    await expect(db.pool.query("select public.hit_rate_limit('x', 0, 60)")).rejects.toThrow("invalid_rate_limit");
    await expect(db.pool.query("select public.hit_rate_limit('x', 1, 172800)")).rejects.toThrow("invalid_rate_limit");
  });

  it("usuário não chama hit_rate_limit nem lê a tabela", async () => {
    await expect(db.asUser(user, (c) => c.query("select public.hit_rate_limit('x', 1, 60)"))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(user, (c) => c.query("select * from app_private.rate_limits"))).rejects.toThrow(/permission denied/);
  });

  it("mutação conta no banco: o limite vale mesmo quando outra instância já gastou a cota", async () => {
    const name = `teste.mutacao.${crypto.randomUUID()}`;
    const handler = route({ name, mutation: true, limit: 3 }, async () => ok({ ok: true }));
    // Simula 3 pedidos já contados por outra instância (memória deste processo está zerada).
    for (let i = 0; i < 3; i++) await db.pool.query("select public.hit_rate_limit($1, 3, 60)", [`${user}:${name}:60`]);
    const r = await handler(post("/x", {}));
    expect(r.status).toBe(429);
    expect((await r.json()).error).toBe("muitas_requisicoes");
  });

  it("pedido de outra origem é recusado antes de consumir a cota", async () => {
    const name = `teste.csrf.${crypto.randomUUID()}`;
    const handler = route({ name, mutation: true, limit: 2 }, async () => ok({ ok: true }));
    for (let i = 0; i < 5; i++) expect((await handler(post("/x", {}, "https://evil.example"))).status).toBe(403);
    expect((await handler(post("/x", {}))).status).toBe(200);
    const row = await one<{ hits: number }>(db.pool, "select hits from app_private.rate_limits where key = $1", [`${user}:${name}:60`]);
    expect(row.hits).toBe(1);
  });

  it("teto diário: passou do limite em 24 h, 429 com código próprio", async () => {
    const name = `teste.diario.${crypto.randomUUID()}`;
    const handler = route({ name, mutation: true, limit: 100, daily: 2 }, async () => ok({ ok: true }));
    expect((await handler(post("/x", {}))).status).toBe(200);
    expect((await handler(post("/x", {}))).status).toBe(200);
    const r = await handler(post("/x", {}));
    expect(r.status).toBe(429);
    expect((await r.json()).error).toBe("limite_diario");
  });

  it("corpo acima do limite é recusado sem ser lido inteiro (com e sem content-length)", async () => {
    const handler = route({ name: `teste.corpo.${crypto.randomUUID()}`, mutation: true, schema: (await import("zod")).z.object({ a: (await import("zod")).z.string() }) },
      async () => ok({ ok: true }));
    const big = JSON.stringify({ a: "x".repeat(70_000) });
    expect((await handler(post("/x", JSON.parse(big)))).status).toBe(413);
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) { pulled++; if (pulled > 1000) c.close(); else c.enqueue(new TextEncoder().encode("x".repeat(16_000))); },
    });
    const chunked = new Request(`${ORIGIN}/x`, { method: "POST", body: stream, duplex: "half",
      headers: { host: "localhost:3000", origin: ORIGIN, "content-type": "application/json" } } as RequestInit);
    expect((await handler(chunked)).status).toBe(413);
    expect(pulled).toBeLessThan(10);
    expect((await handler(post("/x", { a: "ação 🚀".repeat(2000) }))).status).toBe(200);
  });

  it("chaves herdadas do objeto não viram documento nem erro conhecido", async () => {
    for (const slug of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(legalDoc(slug)).toBeNull();
      const r = await legalPdf.GET(new Request(`${ORIGIN}/legal/${slug}/pdf`), { params: Promise.resolve({ slug }) });
      expect(r.status).toBe(404);
    }
    expect(legalDoc("termos")?.slug).toBe("termos");
    expect(fromDbError(new Error("constructor: x"))).toBeNull();
    expect(fromDbError(new Error("forbidden: x"))?.status).toBe(404);
  });

  it("pôr tarefa na fila pela URL de outra empresa do mesmo tenant: 404, nada muda", async () => {
    const t = await createTenant(db.pool, async () => user, "Seg");
    const other = await one<{ id: string }>(db.pool, "select public.create_company($1, $2, 'Outra', 'ideia_vaga', 'guiado') as id", [user, t.tenantId]);
    const task = await one<{ id: string }>(db.pool,
      "insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder, evidence) values ($1, $2, 'proposta', 'teste:seg', 'Tarefa da outra', 'acompanhamento', false, '{\"executor\": \"documento\", \"modelo\": \"faq\"}') returning id",
      [t.tenantId, other.id]);
    const r = await taskRoute.POST(post(`/api/companies/${t.companyId}/tasks/${task.id}`, { action: "depois" }),
      { params: Promise.resolve({ id: t.companyId, taskId: task.id }) });
    expect(r.status).toBe(404);
    const after = await one<{ priority: number; chosen: boolean }>(db.pool, "select priority, evidence ? 'escolhida_em' as chosen from public.tasks where id = $1", [task.id]);
    expect(after.chosen).toBe(false);
    // Pela URL certa, funciona.
    const okr = await taskRoute.POST(post(`/api/companies/${other.id}/tasks/${task.id}`, { action: "depois" }),
      { params: Promise.resolve({ id: other.id, taskId: task.id }) });
    expect(okr.status).toBe(200);
  });

  it("TLS do banco: CA verificada quando configurada; sem CA, produção recusa a não ser por opção explícita", () => {
    const remote = "postgres://u:p@db.example.com:5432/postgres";
    expect(sslFor("postgres://u:p@localhost:5432/x", { NODE_ENV: "production" })).toBeUndefined();
    expect(sslFor(remote, { DATABASE_CA_CERT: "-----BEGIN CERTIFICATE-----\\nabc\\n-----END CERTIFICATE-----" }))
      .toEqual({ ca: "-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----", rejectUnauthorized: true });
    expect(sslFor(remote, { NODE_ENV: "development" })).toEqual({ rejectUnauthorized: false });
    expect(() => sslFor(remote, { NODE_ENV: "production" })).toThrow("DATABASE_CA_CERT");
    expect(sslFor(remote, { NODE_ENV: "production", DATABASE_TLS_ALLOW_UNVERIFIED: "1" })).toEqual({ rejectUnauthorized: false });
    // O proxy da prévia aplica a mesma regra.
    expect(() => proxy.sslFor(remote, { NODE_ENV: "production" })).toThrow("DATABASE_CA_CERT");
    expect(proxy.sslFor(remote, { NODE_ENV: "production", DATABASE_CA_CERT: "pem" })).toEqual({ ca: "pem", rejectUnauthorized: true });
  });

  it("segredo dos tickets da prévia: próprio e longo em produção; plataforma e proxy derivam a mesma chave", () => {
    expect(() => previewKey({ NODE_ENV: "production", SUPABASE_SECRET_KEY: "x".repeat(40) })).toThrow("PREVIEW_TICKET_SECRET");
    expect(() => previewKey({ NODE_ENV: "production", PREVIEW_TICKET_SECRET: "curto" })).toThrow("PREVIEW_TICKET_SECRET");
    expect(() => proxy.previewKey({ NODE_ENV: "production", DATABASE_URL: "postgres://x" })).toThrow("PREVIEW_TICKET_SECRET");
    const env = { NODE_ENV: "production", PREVIEW_TICKET_SECRET: "s".repeat(32) } as NodeJS.ProcessEnv;
    expect(previewKey(env).equals(proxy.previewKey(env))).toBe(true);
    // Fora de produção o fallback mantém o ambiente local funcionando.
    expect(previewKey({ NODE_ENV: "development", DATABASE_URL: "postgres://x" })).toHaveLength(32);
  });
});
