// Diário local das solicitações do fundador e dos commits (decisão NÃOPOSTÁVEL). Fica dentro de
// .git (nunca é commitado nem lido de arquivo de terceiros). Quem escreve aqui:
//   - o hook UserPromptSubmit do Claude Code (texto que o FUNDADOR digitou, nunca conteúdo de arquivo);
//   - o hook post-commit do git (liga cada commit à solicitação em curso).
// A decisão é do código: nada depende de o Claude lembrar da instrução.
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** Texto comparável: sem acentos, sem caracteres invisíveis (zero-width e afins), em maiúsculas. */
const plain = (text) => String(text ?? "").normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toUpperCase();

/**
 * NÃOPOSTÁVEL (ou NÃOPOSTÁVEIS) em qualquer caixa, com ou sem acento, junto ou separado por espaço,
 * hífen ou sublinhado, mesmo com caractere invisível no meio. Na dúvida o marcador vale: um falso
 * positivo só deixa de publicar.
 */
export function hasNoPostMarker(text) {
  return /(^|[^A-Z])NAO[\s_-]?POSTAV(EL|EIS)([^A-Z]|$)/.test(plain(text));
}

/** Liberação explícita: só o fundador encerra a não publicação dentro da mesma sessão. */
export function hasReleaseMarker(text) {
  const t = plain(text);
  return /(^|[^A-Z])VOLTAR[\s_-]A[\s_-]POSTAR([^A-Z]|$)/.test(t) && !hasNoPostMarker(text);
}

export function journalDir(cwd = process.cwd()) {
  const gitDir = execFileSync("git", ["rev-parse", "--git-dir"], { cwd, encoding: "utf8" }).trim();
  const dir = join(isAbsolute(gitDir) ? gitDir : join(cwd, gitDir), "adremai-social");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l)]; } catch { return []; }
  });
}

export const requests = (dir) => readJsonl(join(dir, "requests.jsonl"));
export const changes = (dir) => readJsonl(join(dir, "changes.jsonl"));

/**
 * Registra uma solicitação do fundador. NÃOPOSTÁVEL é pegajoso na sessão: pedidos seguintes da mesma
 * sessão ("continue", "ok") herdam a marca até o fundador escrever "VOLTAR A POSTAR".
 * Guarda só o hash do texto (privacidade), nunca o pedido em si.
 */
export function recordRequest(dir, { sessionId, prompt, at = new Date().toISOString(), source = "hook" }) {
  const session = String(sessionId || "desconhecida").slice(0, 100);
  const previous = requests(dir).filter((r) => r.session === session).at(-1);
  const marker = hasNoPostMarker(prompt);
  const released = hasReleaseMarker(prompt);
  const nopost = marker || (!!previous?.nopost && !released);
  const entry = {
    id: randomUUID(), session, at, source, nopost,
    reason: marker ? "marcador no pedido" : nopost ? "herdado da sessão" : released ? "liberado pelo fundador" : null,
    prompt_sha256: createHash("sha256").update(String(prompt ?? "")).digest("hex"),
  };
  appendFileSync(join(dir, "requests.jsonl"), JSON.stringify(entry) + "\n", { mode: 0o600 });
  return entry;
}

const MAX_AGE_MS = 6 * 3600_000;
const OVERLAP_MS = 30 * 60_000;

/**
 * A qual solicitação pertence um commit feito em `at`. Sem solicitação recente, ou com duas sessões
 * ativas ao mesmo tempo com decisões diferentes, a origem é INCERTA (e incerta nunca é publicada).
 */
export function resolveRequest(all, at = new Date().toISOString()) {
  const t = Date.parse(at);
  const before = all.filter((r) => Date.parse(r.at) <= t);
  const latest = before.at(-1);
  if (!latest) return { request: null, origin: "incerta", reason: "nenhuma solicitação registrada" };
  if (t - Date.parse(latest.at) > MAX_AGE_MS) return { request: latest, origin: "incerta", reason: "solicitação mais recente tem mais de 6 h" };
  // Conflito só com a decisão VIGENTE de outra sessão ativa (o pedido mais recente dela): NÃOPOSTÁVEL
  // liberado depois com "VOLTAR A POSTAR" na mesma sessão não conta mais como decisão diferente.
  const others = new Map();
  for (const r of before) if (r.session !== latest.session) others.set(r.session, r);
  const concurrent = [...others.values()].filter((r) => t - Date.parse(r.at) < OVERLAP_MS && r.nopost !== latest.nopost);
  if (concurrent.length) return { request: latest, origin: "incerta", reason: "duas sessões ativas com decisões diferentes" };
  return { request: latest, origin: "conhecida", reason: null };
}

/** Commit que só toca o log público do build in public não é alteração do Adremai. */
export const LOG_ONLY = new Set(["docs/build-in-public.md"]);

/**
 * Registra um commit. `patchId` (git patch-id --stable) identifica o MESMO conteúdo em outro SHA:
 * cherry-pick, amend ou rebase de um commit NÃOPOSTÁVEL continua NÃOPOSTÁVEL em qualquer sessão.
 */
export function recordChange(dir, { sha, subject, committedAt, files, patchId = null }) {
  const r = resolveRequest(requests(dir), committedAt);
  const logOnly = files.length > 0 && files.every((f) => LOG_ONLY.has(f));
  const inherited = patchId ? changes(dir).find((c) => c.patch_id === patchId && c.nopost) : null;
  const entry = {
    sha, subject: String(subject).slice(0, 200), committed_at: committedAt,
    request_id: r.request?.id ?? null, nopost: !!inherited || (r.request?.nopost ?? false), origin: r.origin,
    reason: inherited ? `mesmo conteúdo de ${inherited.sha.slice(0, 7)} (NÃOPOSTÁVEL)` : r.reason,
    kind: logOnly ? "registro" : "alteracao", patch_id: patchId,
  };
  appendFileSync(join(dir, "changes.jsonl"), JSON.stringify(entry) + "\n", { mode: 0o600 });
  return entry;
}

/**
 * Reavalia a origem de um commit já registrado com a regra atual. Só pode passar de "incerta" para
 * "conhecida"; NÃOPOSTÁVEL (da solicitação ou herdado por patch-id) nunca é retirado.
 */
export function reresolveChange(dir, entry) {
  if (entry.nopost || entry.origin === "conhecida") return null;
  const r = resolveRequest(requests(dir), entry.committed_at);
  if (r.origin !== "conhecida" || r.request?.nopost) return null;
  const inherited = entry.patch_id ? changes(dir).find((c) => c.patch_id === entry.patch_id && c.nopost) : null;
  if (inherited) return null;
  return { request_id: r.request.id, origin: "conhecida", reason: "origem reavaliada (decisão vigente de cada sessão)" };
}

/**
 * Commit que saiu do histórico (amend, rebase) mas tem o MESMO conteúdo (patch-id) de um commit que está
 * no histórico: devolve o sucessor, para a dispensa do órfão citar quem o substituiu. Sem patch-id, SHA
 * ambíguo, commit ainda no histórico ou sem sucessor: null (a dispensa continua recusada).
 */
export function supersededBy(all, ref, inHead) {
  if (!/^[0-9a-f]{7,40}$/i.test(ref)) return null;
  const found = all.filter((c) => c.sha.startsWith(ref.toLowerCase()));
  if (found.length !== 1 || !found[0].patch_id || inHead(found[0].sha)) return null;
  return all.find((c) => c.sha !== found[0].sha && c.patch_id === found[0].patch_id && inHead(c.sha)) ?? null;
}

/** Commits elegíveis: origem conhecida, sem NÃOPOSTÁVEL, alteração de verdade. */
export const eligible = (c) => c.origin === "conhecida" && !c.nopost && c.kind === "alteracao";
