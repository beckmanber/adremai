// Instala os hooks da presença no X (D39). Rodado pelo FUNDADOR (altera configuração local):
//   node scripts/social/install-hooks.mjs
// 1. .githooks/post-commit + git config core.hooksPath .githooks  (liga cada commit à solicitação)
// 2. .claude/settings.json: UserPromptSubmit (registra pedido e NÃOPOSTÁVEL) e Stop (lembra de publicar),
//    mesclado com o que já existir no arquivo.
// Depois, no Claude Code, abra /hooks uma vez (ou reinicie) para carregar os hooks.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const POST_COMMIT = `#!/bin/sh
# D39: liga cada commit à solicitação do fundador em curso (decisão NÃOPOSTÁVEL). Nunca falha o commit.
node --env-file-if-exists=.env.local scripts/social/hook.mjs commit || true
`;
const cmd = (mode) => `cd "$CLAUDE_PROJECT_DIR" && node --env-file-if-exists=.env.local scripts/social/hook.mjs ${mode}`;

mkdirSync(join(ROOT, ".githooks"), { recursive: true });
writeFileSync(join(ROOT, ".githooks", "post-commit"), POST_COMMIT);
chmodSync(join(ROOT, ".githooks", "post-commit"), 0o755);
execFileSync("git", ["config", "core.hooksPath", ".githooks"], { cwd: ROOT });

const file = join(ROOT, ".claude", "settings.json");
mkdirSync(join(ROOT, ".claude"), { recursive: true });
const settings = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
settings.hooks ??= {};
for (const [event, mode, timeout] of [["UserPromptSubmit", "prompt", 15], ["Stop", "stop", 30]]) {
  const list = (settings.hooks[event] ??= []);
  const present = list.some((g) => (g.hooks ?? []).some((h) => h.command === cmd(mode)));
  if (!present) list.push({ hooks: [{ type: "command", command: cmd(mode), timeout }] });
}
writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
console.log("hooks instalados: .githooks/post-commit (core.hooksPath) e .claude/settings.json. Abra /hooks no Claude Code para carregar.");
