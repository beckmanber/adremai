// Presença do Adremai no X (D39): diário de desenvolvimento e Boletim Meteorológico Inútil.
// Publicação automática autorizada pelo fundador, sempre depois das travas de scripts/social/
// (NÃOPOSTÁVEL, origem, segurança, limites, orçamento, idempotência). Estado no banco (app_private),
// visível em /operacao/social.
// Uso:
//   npm run bip -- --check                                      chaves do X configuradas?
//   npm run bip -- status                                       automações, fila, custos, últimos posts
//   npm run bip -- pendentes                                    alterações elegíveis sem post
//   npm run bip -- --changes <sha,...> --estado real|teste|incompleto "texto"   [--dry-run]
//   npm run bip -- avulso "texto" [--dry-run]                   post sem commit, só a pedido do fundador
//   npm run bip -- thread <arquivo.json> [--dry-run]            thread educativa ({chave, tweets[]}), só a pedido do fundador
//   npm run bip -- dispensar <sha> "motivo"                     registra por que uma alteração não terá post
//                                                               (órfão de amend/rebase: só se o mesmo conteúdo estiver no histórico)
//   npm run bip -- reabrir <sha>                                desfaz uma dispensa (volta à fila)
//   npm run bip -- reavaliar <sha,...>                          recalcula a origem "incerta" com a regra atual (só promove; NÃOPOSTÁVEL fica)
//   npm run bip -- pausar|retomar diario_dev|boletim_clima|threads_educativas|tweets_negocios|tudo
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sensitiveValues } from "./social/guards.mjs";
import { changes, journalDir, requests, reresolveChange, supersededBy } from "./social/journal.mjs";
import { publishDev, publishFreeform, publishThread } from "./social/run.mjs";
import * as store from "./social/store.mjs";
import { missingKeys, postToX } from "./social/x.mjs";

export { verify, xLength } from "./social/guards.mjs";

const ROOT = join(import.meta.dirname, "..");
const AUTOMATIONS = ["diario_dev", "boletim_clima", "threads_educativas", "tweets_negocios"];

/** SHA completo de um commit que JÁ está no histórico de HEAD (alteração concluída, não rascunho). */
export function resolveCommit(ref, cwd = ROOT) {
  if (!/^[0-9a-f]{7,40}$/i.test(ref)) throw new Error(`referência inválida: ${ref}`);
  let sha;
  try {
    sha = execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new Error(`commit não encontrado: ${ref}`);
  }
  if (!inHead(sha, cwd)) throw new Error(`commit fora do histórico atual: ${ref}`);
  return sha;
}

function inHead(sha, cwd = ROOT) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", sha, "HEAD"], { cwd, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    const missing = missingKeys();
    console.log(missing.length ? `faltam no .env.local: ${missing.join(", ")}` : "chaves do X configuradas");
    process.exit(missing.length ? 1 : 0);
  }
  const pool = store.openPool();
  const deps = { pool, env: process.env, envValues: sensitiveValues(ROOT), postToX };
  try {
    // O diário local (hooks) é a origem; o banco espelha antes de qualquer decisão.
    await store.syncChanges(pool, changes(journalDir(ROOT)));
    const cmd = args[0];
    if (cmd === "pausar" || cmd === "retomar") {
      const ids = args[1] === "tudo" ? AUTOMATIONS : [args[1]];
      if (!ids.every((id) => AUTOMATIONS.includes(id))) throw new Error(`use: ${cmd} ${AUTOMATIONS.join("|")}|tudo`);
      for (const id of ids) await store.setAutomation(pool, id, cmd === "pausar" ? "pausada" : "ativa", `cli:${process.env.USER ?? "operador"}`);
      console.log(`${ids.join(", ")}: ${cmd === "pausar" ? "pausada(s)" : "ativa(s)"}`);
      return;
    }
    if (cmd === "status") {
      for (const id of AUTOMATIONS) {
        const a = await store.automation(pool, id);
        console.log(`${id}: ${a.status}${a.note ? ` (${a.note})` : ""}`);
      }
      console.log(`gasto no X neste mês: US$ ${(Number(await store.costThisMonthMicros(pool)) / 1e6).toFixed(3)} de ${Number(store.monthlyCapMicros()) / 1e6}`);
      console.log(`fila do diário: ${(await store.pendingChanges(pool)).length} alteração(ões)`);
      return;
    }
    if (cmd === "pendentes") {
      for (const c of await store.pendingChanges(pool)) console.log(`${c.sha.slice(0, 12)} ${c.subject}`);
      return;
    }
    if (cmd === "dispensar") {
      let reason = args.slice(2).join(" ").trim();
      if (reason.length < 5) throw new Error("informe o motivo");
      let sha;
      try {
        sha = resolveCommit(args[1]);
      } catch (e) {
        // Órfão de amend/rebase: só com sucessor de mesmo conteúdo no histórico (o post fica com ele).
        const next = supersededBy(changes(journalDir(ROOT)), args[1] ?? "", inHead);
        if (!next) throw e;
        sha = changes(journalDir(ROOT)).find((c) => c.sha.startsWith(args[1].toLowerCase())).sha;
        reason = `${reason} (substituído por ${next.sha.slice(0, 7)}, mesmo conteúdo)`;
      }
      console.log((await store.dismissChange(pool, sha, reason)) ? "dispensada, com o motivo registrado" : "não encontrada ou já publicada");
      return;
    }
    if (cmd === "reabrir") {
      const sha = resolveCommit(args[1]);
      console.log((await store.undismissChange(pool, sha)) ? "reaberta: volta à fila" : "não encontrada, não dispensada ou já publicada");
      return;
    }
    if (cmd === "reavaliar") {
      const dir = journalDir(ROOT);
      for (const sha of (args[1] ?? "").split(",").filter(Boolean).map((s) => resolveCommit(s))) {
        const [row] = await store.changesBySha(pool, [sha]);
        const r = row ? reresolveChange(dir, { ...row, committed_at: new Date(row.committed_at).toISOString(), patch_id: changes(dir).find((c) => c.sha === sha)?.patch_id ?? null }) : null;
        console.log(`${sha.slice(0, 7)}: ${r && (await store.promoteOrigin(pool, sha, r)) ? "origem conhecida" : "sem mudança (continua como estava)"}`);
      }
      return;
    }
    if (cmd === "thread") {
      const doc = JSON.parse(readFileSync(args[1] ?? "", "utf8"));
      const r = await publishThread(deps, { key: doc.chave, tweets: doc.tweets, tema: doc.tema, origin: "fundador", latestRequest: requests(journalDir(ROOT)).at(-1) ?? null, dryRun: args.includes("--dry-run") });
      console.log(`${r.status}${r.reasons?.length ? `: ${r.reasons.join("; ")}` : ""}`);
      if (r.xPostId) console.log(`publicado: https://x.com/i/web/status/${r.xPostId}`);
      process.exitCode = ["publicado", "ok_para_publicar"].includes(r.status) ? 0 : 2;
      return;
    }
    if (cmd === "avulso") {
      // Post sem commit, a pedido do fundador: vale a solicitação mais recente registrada pelos hooks.
      const text = args.slice(1).filter((a) => a !== "--dry-run").join(" ");
      const r = await publishFreeform(deps, { text, latestRequest: requests(journalDir(ROOT)).at(-1) ?? null, dryRun: args.includes("--dry-run") });
      console.log(`${r.status}${r.reasons?.length ? `: ${r.reasons.join("; ")}` : ""}`);
      if (r.xPostId) console.log(`publicado: https://x.com/i/web/status/${r.xPostId}`);
      process.exitCode = ["publicado", "ok_para_publicar"].includes(r.status) ? 0 : 2;
      return;
    }
    const refs = option(args, "--changes");
    if (!refs) throw new Error("informe as alterações: --changes <sha,...> (todo post do diário é sobre commits verificados)");
    const shas = refs.split(",").map((s) => resolveCommit(s.trim()));
    const text = args.filter((a, i) => !a.startsWith("--") && !["--changes", "--estado"].includes(args[i - 1])).join(" ");
    const r = await publishDev(deps, { text, changes: shas, stage: option(args, "--estado"), dryRun: args.includes("--dry-run") });
    // Recusa por segurança não ecoa o texto (pode conter o que foi barrado).
    console.log(`${r.status}${r.reasons?.length ? `: ${r.reasons.join("; ")}` : ""}`);
    if (r.xPostId) console.log(`publicado: https://x.com/i/web/status/${r.xPostId}`);
    process.exitCode = ["publicado", "ok_para_publicar"].includes(r.status) ? 0 : 2;
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main().catch((e) => {
    console.error(`erro: ${e?.message ?? e}`);
    process.exit(1);
  });
}
