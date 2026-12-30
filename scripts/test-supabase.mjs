// Roda as suítes de banco contra o Supabase de TESTE (DATABASE_URL do .env.local).
// Exige a marca app_private.disposable_test_target no banco (ver docs/STATUS.md).
import { spawnSync } from "node:child_process";
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL ausente (.env.local)");
const r = spawnSync("npx", ["vitest", "run", "tests/db", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, TEST_DATABASE_URL: process.env.DATABASE_URL },
});
process.exit(r.status ?? 1);
