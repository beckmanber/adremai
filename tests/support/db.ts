import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, inject } from "vitest";

export type TestDb = {
  pool: pg.Pool;
  /** Cliente que se comporta como um usuário autenticado do Supabase (RLS ativa). */
  asUser<T>(userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T>;
  createUser(email?: string): Promise<string>;
};

// Banco isolado por arquivo de teste, clonado do modelo com as migrações.
export function useTestDb(): TestDb {
  const target = inject("pg");
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  let pool: pg.Pool;

  beforeAll(async () => {
    if ("url" in target) {
      // Banco real compartilhado: os arquivos rodam em série (vitest.config.mts).
      // O pooler de sessão do Supabase (plano gratuito) aceita no máximo 15 conexões por projeto.
      pool = new pg.Pool({ connectionString: target.url, ssl: { rejectUnauthorized: false }, max: 10 });
      return;
    }
    const { port, password } = target;
    const admin = new pg.Client({ host: "localhost", port, user: "postgres", password, database: "postgres" });
    await admin.connect();
    await admin.query(`create database ${name} template adremai_template`);
    await admin.end();
    pool = new pg.Pool({ host: "localhost", port, user: "postgres", password, database: name, max: 20 });
  });

  afterAll(async () => {
    await pool?.end();
  });

  return {
    get pool() {
      return pool;
    },
    async asUser(userId, fn) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role authenticated");
        await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
        const out = await fn(c);
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback");
        throw e;
      } finally {
        c.release();
      }
    },
    async createUser(email) {
      const id = randomUUID();
      await pool.query("insert into auth.users (id, email) values ($1, $2)", [id, email ?? `${id}@test.local`]);
      return id;
    },
  };
}
