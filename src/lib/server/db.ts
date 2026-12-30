import pg from "pg";

// Banco da plataforma. SOMENTE servidor: a conexão usa credencial administrativa
// (bypassa RLS) e nunca pode ser importada por componente de cliente.
//
// - Escritas: funções de controle (security definer) com o ator derivado da sessão.
// - Leituras de tela: `withUserRls`, que assume o papel `authenticated` com o `sub`
//   verificado da sessão — a RLS do banco decide o que o usuário enxerga.

let shared: pg.Pool | undefined;

/**
 * TLS da conexão com o banco. Com DATABASE_CA_CERT (PEM da CA do Supabase, Dashboard → Database →
 * SSL), o certificado e o nome do servidor são verificados. Sem ela, a conexão é cifrada mas aceita
 * qualquer certificado (risco de interceptação): permitido em desenvolvimento e, em produção, só com
 * DATABASE_TLS_ALLOW_UNVERIFIED=1 explícito. Não pôr sslmode na URL: o pg deixaria de usar esta opção.
 */
export function sslFor(url: string, env: Record<string, string | undefined> = process.env): pg.PoolConfig["ssl"] {
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(url)) return undefined;
  const ca = env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (ca) return { ca, rejectUnauthorized: true };
  if (env.NODE_ENV === "production" && env.DATABASE_TLS_ALLOW_UNVERIFIED !== "1") {
    throw new Error("DATABASE_CA_CERT ausente: em produção a conexão com o banco precisa verificar o certificado");
  }
  return { rejectUnauthorized: false };
}

function poolFromUrl(url: string, max = 4): pg.Pool {
  // keepAlive e conexão ociosa curta: uma chamada de modelo pode durar minutos, e o pooler derruba
  // conexão parada; o tempo de conexão maior absorve a reconexão lenta (EAUTHTIMEOUT, 02/11/2026).
  return new pg.Pool({ connectionString: url, max, ssl: sslFor(url), keepAlive: true, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 30_000 });
}

export function getPool(): pg.Pool {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL ausente");
    // O pooler de sessão do plano gratuito aceita 15 conexões no total (ADR 0005).
    shared = poolFromUrl(url, 4);
  }
  return shared;
}

/** Só para testes: aponta o módulo para outro banco. */
export function setPoolForTests(pool: pg.Pool | undefined) {
  shared = pool;
}

/** Roda `fn` numa transação (commit no fim, rollback em erro) com uma conexão própria do pool. */
export async function withTransaction<T>(pool: pg.Pool, fn: (c: pg.PoolClient) => Promise<T>, begin = "begin"): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query(begin);
    const out = await fn(c);
    await c.query("commit");
    return out;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export function withUserRls<T>(pool: pg.Pool, userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  // Um único instante para todas as leituras da tela (status e listas coerentes entre si).
  return withTransaction(pool, async (c) => {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    return fn(c);
  }, "begin isolation level repeatable read read only");
}

/** Chama uma função de servidor `public.<fn>` e devolve o valor escalar. */
export async function callFn<T>(pool: pg.Pool | pg.PoolClient, fn: string, args: unknown[]): Promise<T> {
  if (!/^[a-z_]+$/.test(fn)) throw new Error("nome de função inválido");
  const params = args.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await pool.query(`select public.${fn}(${params}) as r`, args);
  return rows[0].r as T;
}
