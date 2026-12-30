// Travas técnicas de TODO post (diário de desenvolvimento e boletim). Rodam no código, antes de
// qualquer envio, independentemente de quem escreveu o texto. Na dúvida, recusam.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const BLOCKED_NAMES = ["marcax"];

/** Valores do .env.local (6+ caracteres, exceto modos simples) são sigilosos por definição. */
export function envValues(root) {
  const file = join(root, ".env.local");
  const fromFile = existsSync(file)
    ? readFileSync(file, "utf8").split("\n").map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
      .map(([, k, v]) => [k, v.replace(/^["']|["']$/g, "")])
    : [];
  const harmless = new Set(["mock", "real", "e2b", "true", "false", "simulado", "production", "development"]);
  return fromFile.filter(([, v]) => v.length >= 6 && !harmless.has(v.toLowerCase()));
}

/**
 * Valores sigilosos do PRÓPRIO ambiente do processo (no worker da nuvem não há .env.local): as mesmas
 * travas valem depois do deploy. Junta com os do .env.local quando ele existe.
 */
const SENSITIVE_KEY = /(SECRET|KEY|TOKEN|PASSWORD|DATABASE_URL|CA_CERT|EMAIL|LEGAL|USER_AGENT|SUPABASE_URL|ACCESS)/;
export function sensitiveValues(root, env = process.env) {
  const fromEnv = Object.entries(env).filter(([k, v]) => typeof v === "string" && v.length >= 6 && SENSITIVE_KEY.test(k));
  const seen = new Set();
  return [...envValues(root), ...fromEnv].filter(([k, v]) => !seen.has(`${k}=${v}`) && seen.add(`${k}=${v}`));
}

export const PATTERNS = [
  [/sk-(ant-)?[A-Za-z0-9_-]{12,}/, "chave de API"],
  [/sb_(secret|publishable)_[A-Za-z0-9_-]{8,}/, "chave do Supabase"],
  [/\be2b_[A-Za-z0-9]{12,}/i, "chave da E2B"],
  [/\btr_(dev|prod|pat)_[A-Za-z0-9]{8,}/, "chave do Trigger.dev"],
  [/\bproj_[a-z0-9]{10,}/, "identificador de projeto"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, "token JWT"],
  [/\bAAAA[A-Za-z0-9%]{30,}/, "token do X"],
  [/\b(bearer|token|secret|password|senha|api[_ -]?key|cookie)\s*[:=]\s*\S+/i, "credencial"],
  [/-----BEGIN [A-Z ]+-----/, "certificado ou chave"],
  [/postgres(ql)?:\/\//i, "URL de banco"],
  [/[a-z0-9]{16,}\.supabase\.(co|com)|pooler\.supabase/i, "endereço de infraestrutura"],
  [/[A-Za-z0-9+/_-]{40,}={0,2}/, "sequência longa com cara de chave"],
  [/\b[0-9a-f]{32,}\b/i, "hash ou chave hexadecimal"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, "e-mail"],
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/, "CPF"],
  [/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/, "CNPJ"],
  [/(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}-?\d{4}\b/, "telefone"],
  [/\b(localhost|127\.0\.0\.1)\b|\b\d{1,3}(\.\d{1,3}){3}\b/, "endereço local ou IP"],
  [/(\/Users\/|\/home\/|[A-Z]:\\)/, "caminho de arquivo"],
  [/\.env\b|\benv\.local\b/i, "arquivo de ambiente"],
  // Nada de URL: protege contra link interno e custa 13× mais no X (US$ 0,20 contra 0,015).
  [/https?:\/\/|\bwww\.\S+|\b[\w-]+\.(com|com\.br|io|dev|app|net|org)\b/i, "link"],
  // Nunca diff, log ou trecho bruto de código.
  [/diff --git|^@@|^[+-]{3} |\bat [\w.]+ \(|\b(Error|TypeError|Exception):/m, "diff ou log bruto"],
  [/\b[\w-]+\/[\w./-]+\.(ts|tsx|js|mjs|sql|json|ya?ml|env)\b/, "caminho de arquivo do código"],
  // Segurança não resolvida nunca é assunto público; o texto fala do que foi feito, não de brechas.
  [/\b(vulnerab\w*|exploit\w*|brecha\w*|CVE-\d{4}|0-?day|bypass\w*)\b/i, "assunto de vulnerabilidade"],
];

/** Nome proibido com variações: espaços, pontos, acentos, troca de letras por números. */
export function mentionsBlocked(text) {
  const flat = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/4|@/g, "a").replace(/5|\$/g, "s").replace(/[^a-z]/g, "");
  return BLOCKED_NAMES.some((n) => flat.includes(n));
}

/** Contagem do X (pesos do twitter-text v3): URL = 23; latim e pontuação comum = 1; o resto (emoji, CJK) = 2. */
const LIGHT = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]];
export function xLength(text) {
  const noUrls = text.replace(/https?:\/\/\S+/g, "x".repeat(23));
  return [...noUrls].reduce((n, ch) => {
    const cp = ch.codePointAt(0);
    return n + (LIGHT.some(([a, b]) => cp >= a && cp <= b) ? 1 : 2);
  }, 0);
}

export const hashText = (t) => createHash("sha256").update(t.trim()).digest("hex");

/** Texto "substancialmente igual": sem números, pontuação, espaços e caixa. */
const skeleton = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z]/g, "");

/**
 * Confere um texto. `history`: posts já publicados ({ hash, skeleton, at }) para barrar repetição.
 * Devolve só motivos, nunca o trecho barrado (que pode ser justamente o segredo).
 */
export function verify(text, env = [], history = []) {
  const problems = [];
  const t = String(text ?? "").trim();
  if (t.length < 10) problems.push("texto curto demais");
  if (xLength(t) > 280) problems.push(`passa de 280 caracteres (${xLength(t)})`);
  if (mentionsBlocked(t)) problems.push("menciona uma referência proibida");
  // Valor inteiro ou qualquer trecho de 12+ caracteres de um valor sigiloso (prefixo de chave, pedaço de URL).
  const lower = t.toLowerCase();
  for (const [k, v] of env) {
    const val = v.toLowerCase();
    let hit = lower.includes(val);
    // Trechos: só de valores sigilosos. Configuração descritiva (MET_USER_AGENT, SOCIAL_*) só pelo valor inteiro.
    const windows = !/^(MET_USER_AGENT|SOCIAL_)/.test(k);
    for (let i = 0; windows && !hit && val.length >= 12 && i + 12 <= val.length; i++) hit = lower.includes(val.slice(i, i + 12));
    if (hit) problems.push(`contém o valor (ou parte) de ${k}`);
  }
  for (const [re, what] of PATTERNS) if (re.test(t)) problems.push(`parece conter ${what}`);
  const hash = hashText(t);
  const sk = skeleton(t);
  if (history.some((e) => e.hash === hash || (e.skeleton && e.skeleton === sk))) problems.push("post repetido ou substancialmente igual");
  return { ok: problems.length === 0, problems: [...new Set(problems)], hash, skeleton: sk, text: t };
}

/** Ruídos robóticos (personalidade, D39): todo post do Adremai tem pelo menos um. */
export const ROBOT_NOISES = /\b(bip|bop|beep|boop|bzz+t|zzz+t|blip|vrrr+)\b|\[(processando|calculando|recalibrando|reiniciando)[^\]]*\]|erro \d{3}/i;

/** Abertura (duas primeiras palavras) para não repetir a mesma piada todo dia. */
export const opener = (t) => skeleton(t.split(/\s+/).slice(0, 2).join(" "));
