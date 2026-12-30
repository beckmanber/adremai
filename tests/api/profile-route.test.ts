import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useTestDb } from "../support/db";

// Rota do perfil: sessão obrigatória, mesma origem, ator só da sessão, validação do nome.
const session = vi.hoisted(() => ({ actor: null as null | { userId: string; email: string | null } }));
vi.mock("@/lib/auth/session", () => ({ getActor: async () => session.actor }));

const { setPoolForTests } = await import("@/lib/server/db");
const profile = await import("@/app/api/me/profile/route");

const ORIGIN = "http://localhost:3000";
const req = (body?: unknown, origin: string | null = ORIGIN) => new Request(`${ORIGIN}/api/me/profile`, body === undefined
  ? { headers: { host: "localhost:3000" } }
  : { method: "POST", body: JSON.stringify(body), headers: { host: "localhost:3000", "content-type": "application/json", ...(origin ? { origin } : {}) } });

describe("rota /api/me/profile", () => {
  const db = useTestDb();
  let a: string;
  let b: string;
  beforeAll(async () => {
    setPoolForTests(db.pool);
    a = await db.createUser("rota-a@test.local");
    b = await db.createUser("rota-b@test.local");
  });
  afterAll(() => setPoolForTests(undefined));

  it("sem sessão: 401; outra origem: recusada", async () => {
    session.actor = null;
    expect((await profile.GET(req())).status).toBe(401);
    expect((await profile.POST(req({ fullName: "Ana" }))).status).toBe(401);
    session.actor = { userId: a, email: "rota-a@test.local" };
    expect((await profile.POST(req({ fullName: "Ana" }, "https://evil.example"))).status).toBe(403);
  });

  it("grava só para o ator da sessão (campo extra ignorado) e valida o nome", async () => {
    session.actor = { userId: a, email: "rota-a@test.local" };
    const r = await profile.POST(req({ fullName: "Ana Souza", userId: b }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ fullName: "Ana Souza", email: "rota-a@test.local" });
    session.actor = { userId: b, email: "rota-b@test.local" };
    expect(await (await profile.GET(req())).json()).toEqual({ fullName: null, email: "rota-b@test.local" });
    expect((await profile.POST(req({ fullName: "x".repeat(121) }))).status).toBe(400);
    expect((await profile.POST(req({ fullName: "Ana\u0000" }))).status).toBe(400);
  });
});
