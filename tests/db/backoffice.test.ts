import { describe, expect, it } from "vitest";
import { isOperator, loadOperatorOverview } from "@/lib/ops/operator";
import { useTestDb } from "../support/db";
import { pgError } from "../support/fixtures";

// Backoffice do operador (D30): tabela privada, sem acesso de clientes nem de agentes.
describe("operadores da plataforma", () => {
  const db = useTestDb();

  it("cliente autenticado não lê nem concede operador; só o banco concede", async () => {
    const user = await db.createUser("cliente@test.local");
    expect(await isOperator(db.pool, user)).toBe(false);
    const read = await db.asUser(user, async (c) => pgError(c.query("select * from app_private.platform_operators")));
    expect(read.message).toMatch(/permission denied/);
    const write = await db.asUser(user, async (c) => pgError(c.query("insert into app_private.platform_operators (user_id) values ($1)", [user])));
    expect(write.message).toMatch(/permission denied/);
    expect(await isOperator(db.pool, user)).toBe(false);
    await db.pool.query("insert into app_private.platform_operators (user_id, note) values ($1, 'teste')", [user]);
    expect(await isOperator(db.pool, user)).toBe(true);
  });

  it("visão geral lê fontes oficiais, rotinas, empresas e verba global sem escrever", async () => {
    const o = await loadOperatorOverview(db.pool);
    expect(o.sources.map((s) => s.id)).toContain("L1");
    expect(Array.isArray(o.routines)).toBe(true);
    expect(Array.isArray(o.companies)).toBe(true);
  });
});
