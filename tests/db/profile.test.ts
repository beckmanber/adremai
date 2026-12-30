import { describe, expect, it } from "vitest";
import { loadProfile, saveProfile } from "@/lib/app/profile";
import { useTestDb } from "../support/db";
import { pgError } from "../support/fixtures";

// Configurações, aba Perfil: só o nome; cada um lê o próprio; escrita só pelo servidor.
describe("perfil do fundador", () => {
  const db = useTestDb();

  it("salva, normaliza, apaga e isola entre usuários", async () => {
    const a = await db.createUser("perfil-a@test.local");
    const b = await db.createUser("perfil-b@test.local");
    const actorA = { userId: a, email: "perfil-a@test.local" };
    expect(await loadProfile(db.pool, actorA)).toEqual({ fullName: null, email: "perfil-a@test.local" });
    expect((await saveProfile(db.pool, actorA, "  Ana   Souza ")).fullName).toBe("Ana Souza");
    // B não enxerga o perfil de A (RLS).
    const seen = await db.asUser(b, async (c) => (await c.query("select * from public.user_profiles")).rows);
    expect(seen).toHaveLength(0);
    expect((await loadProfile(db.pool, { userId: b, email: null })).fullName).toBeNull();
    // Nome vazio apaga.
    expect((await saveProfile(db.pool, actorA, "   ")).fullName).toBeNull();
  });

  it("usuário não grava direto nem chama a função; nome inválido é recusado", async () => {
    const a = await db.createUser("perfil-c@test.local");
    const insert = await db.asUser(a, async (c) => pgError(c.query("insert into public.user_profiles (user_id, full_name) values ($1, 'X')", [a])));
    expect(insert.message).toMatch(/permission denied/);
    const fn = await db.asUser(a, async (c) => pgError(c.query("select public.set_user_profile($1, 'X')", [a])));
    expect(fn.message).toMatch(/permission denied/);
    await expect(db.pool.query("select public.set_user_profile($1, $2)", [a, "x".repeat(121)])).rejects.toThrow();
    await expect(db.pool.query("select public.set_user_profile($1, $2)", [a, "Ana\u0007"])).rejects.toThrow(/invalid_name/);
  });
});
