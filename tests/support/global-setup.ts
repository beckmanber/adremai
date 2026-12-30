import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import type { TestProject } from "vitest/node";

const PASSWORD = "adremai-test";

// Sobe um Postgres real e efêmero, aplica o shim do Supabase e as migrações
// num banco-modelo. Cada arquivo de teste clona o modelo (ver db.ts).
export default async function setup(project: TestProject) {
  // Modo banco real (Supabase de teste): migrações já aplicadas por scripts/db-migrate.mjs.
  const remote = process.env.TEST_DATABASE_URL;
  if (remote) {
    const c = new pg.Client({ connectionString: remote, ssl: { rejectUnauthorized: false } });
    await c.connect();
    const { rows } = await c.query("select to_regclass('app_private.disposable_test_target') is not null as ok");
    await c.end();
    // Trava: os testes gravam dados; só rodam em banco marcado explicitamente como descartável.
    if (!rows[0].ok) throw new Error("banco sem a marca app_private.disposable_test_target: recusando rodar testes");
    project.provide("pg", { url: remote });
    return;
  }

  const dir = mkdtempSync(join(tmpdir(), "adremai-pg-"));
  const port = 55000 + Math.floor(Math.random() * 5000);
  const server = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: PASSWORD,
    port,
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await server.initialise();
  await server.start();

  const admin = new pg.Client({ host: "localhost", port, user: "postgres", password: PASSWORD, database: "postgres" });
  await admin.connect();
  await admin.query("create database adremai_template");
  await admin.end();

  const tpl = new pg.Client({ host: "localhost", port, user: "postgres", password: PASSWORD, database: "adremai_template" });
  await tpl.connect();
  await tpl.query(readFileSync(join(__dirname, "supabase-shim.sql"), "utf8"));
  const migrationsDir = join(__dirname, "..", "..", "supabase", "migrations");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    await tpl.query(readFileSync(join(migrationsDir, file), "utf8"));
  }
  await tpl.end();

  project.provide("pg", { port, password: PASSWORD });

  return async () => {
    await server.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    pg: { port: number; password: string } | { url: string };
  }
}
