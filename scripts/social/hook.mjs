// Hooks da presença no X (D39). Nunca bloqueiam o trabalho por erro próprio: falha vira aviso.
//   prompt  (Claude Code, UserPromptSubmit): registra a solicitação do fundador e a marca NÃOPOSTÁVEL.
//   commit  (git post-commit, .githooks):    liga o commit à solicitação em curso e espelha no banco.
//   stop    (Claude Code, Stop):             se há alterações elegíveis sem post, devolve o turno ao
//                                            Claude para publicar (uma vez; nunca numa sessão NÃOPOSTÁVEL).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { changes, journalDir, recordChange, recordRequest, requests } from "./journal.mjs";

const mode = process.argv[2];
const readStdin = () => {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
};
const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();

async function withPool(fn) {
  if (!process.env.DATABASE_URL) return null;
  const { openPool } = await import("./store.mjs");
  const pool = openPool();
  try {
    return await fn(pool);
  } finally {
    await pool.end().catch(() => {});
  }
}

async function main() {
  const dir = journalDir();
  if (mode === "prompt") {
    const input = readStdin();
    const r = recordRequest(dir, { sessionId: input.session_id, prompt: input.prompt });
    if (r.nopost) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit",
        additionalContext: `Solicitação marcada NÃOPOSTÁVEL (${r.reason}). Nada desta solicitação vai ao X; os commits herdam a marca.` } }));
    }
    return;
  }
  if (mode === "commit") {
    const sha = git("rev-parse", "HEAD");
    const files = git("diff-tree", "--no-commit-id", "--name-only", "-r", "--root", "HEAD").split("\n").filter(Boolean);
    // patch-id: mesmo conteúdo em outro SHA (cherry-pick, amend, rebase) herda NÃOPOSTÁVEL.
    let patchId = null;
    try {
      const diff = execFileSync("git", ["show", "--format=", "HEAD"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
      patchId = execFileSync("git", ["patch-id", "--stable"], { input: diff, encoding: "utf8" }).trim().split(/\s+/)[0] || null;
    } catch { /* sem patch-id: segue só pela solicitação */ }
    const entry = recordChange(dir, { sha, subject: git("log", "-1", "--format=%s"), committedAt: git("log", "-1", "--format=%cI"), files, patchId });
    await withPool(async (pool) => (await import("./store.mjs")).syncChanges(pool, [entry])).catch(() => {
      process.stderr.write("[x] commit registrado só no diário local; o banco sincroniza na próxima publicação\n");
    });
    return;
  }
  if (mode === "stop") {
    const input = readStdin();
    if (input.stop_hook_active) return;
    const mine = requests(dir).filter((r) => r.session === input.session_id).at(-1);
    if (!mine || mine.nopost) return;
    const pending = await withPool(async (pool) => {
      const s = await import("./store.mjs");
      await s.syncChanges(pool, changes(dir));
      const a = await s.automation(pool, "diario_dev");
      if (a?.status !== "ativa" || process.env.SOCIAL_POSTING_DISABLED === "1") return [];
      // Tentativa recente barrada por limite ou recusada pelo X: não insistir a cada fim de turno.
      const { rows: [recent] } = await pool.query(
        `select 1 from app_private.social_posts where automation = 'diario_dev' and status in ('bloqueado_limite', 'falhou', 'efeito_desconhecido')
         and created_at > now() - interval '1 hour' limit 1`);
      return recent ? [] : s.pendingChanges(pool);
    }).catch(() => null);
    if (!pending?.length) return;
    const list = pending.map((c) => `- ${c.sha.slice(0, 12)} ${c.subject}`).join("\n");
    console.log(JSON.stringify({ decision: "block", reason:
      `Há ${pending.length} alteração(ões) verificada(s) sem post no X (regra D39 do CLAUDE.md):\n${list}\n` +
      "Publique com `npm run bip -- --changes <sha,...> --estado real|teste|incompleto \"texto\"` (pode agrupar), " +
      "ou registre por que não com `npm run bip -- dispensar <sha> \"motivo\"`. Se o estado não estiver verificado, não publique e diga por quê." }));
  }
}

main().catch((e) => {
  process.stderr.write(`[x] hook ${mode}: ${e?.message ?? e}\n`);
}).finally(() => process.exit(0));
