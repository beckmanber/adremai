// Aplica supabase/migrations/*.sql no banco de DATABASE_URL, em ordem, uma transação por arquivo.
// Histórico em supabase_migrations.schema_migrations (mesmo formato da CLI do Supabase).
// --dry-run: aplica tudo numa única transação e desfaz no fim (ensaio sem efeito).
// --only <versão>: aplica só essa migração (as outras pendentes ficam para depois, com autorização própria).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const dryRun = process.argv.includes("--dry-run");
const onlyAt = process.argv.indexOf("--only");
const only = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
if (onlyAt >= 0 && !/^\d{14}$/.test(only ?? "")) throw new Error("--only exige a versão (14 dígitos)");
const dir = join(import.meta.dirname, "..", "supabase", "migrations");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL ausente (.env.local)");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  if (dryRun) await client.query("begin");
  await client.query(`create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`);
  const applied = new Set((await client.query("select version from supabase_migrations.schema_migrations")).rows.map((r) => r.version));
  const files = readdirSync(dir).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort();
  for (const file of files) {
    const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
    if (only && version !== only) continue;
    if (applied.has(version)) {
      console.log(`= ${file} (já aplicada)`);
      continue;
    }
    const sql = readFileSync(join(dir, file), "utf8");
    if (!dryRun) await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into supabase_migrations.schema_migrations (version, statements, name) values ($1, $2, $3)",
        [version, [sql], rest.join("_")]);
      if (!dryRun) await client.query("commit");
      console.log(`+ ${file}`);
    } catch (e) {
      if (!dryRun) await client.query("rollback");
      throw new Error(`${file}: ${e.message}${e.position ? ` (posição ${e.position})` : ""}`);
    }
  }
  if (only && !files.some((f) => f.startsWith(`${only}_`))) throw new Error(`migração ${only} não existe`);
  if (dryRun) {
    await client.query("rollback");
    console.log("ensaio concluído: nada foi gravado");
  }
} catch (e) {
  if (dryRun) await client.query("rollback").catch(() => {});
  console.error("FALHOU:", e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
