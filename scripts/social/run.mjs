// Fluxos de publicação no X, independentes entre si:
//   publishDev:    post sobre alterações VERIFICADAS (commits) que não são NÃOPOSTÁVEL (D39; pausado desde 09/11/2026);
//   publishThread: threads educativas (fundador, 09/11/2026). O boletim do clima saiu em 09/11/2026.
// Ordem das travas: pausa global/automação → origem e NÃOPOSTÁVEL → texto (segurança) → limites e
// orçamento → reserva idempotente no banco → envio → registro. Toda recusa fica registrada.
import { ROBOT_NOISES, opener, verify } from "./guards.mjs";
import {
  BUSINESS_DAILY_PER_TENANT, BUSINESS_MIN_HOURS_PER_COMPANY, businessTweetsSince, clientMonthlyCapMicros, DAILY_DEV_POSTS, DAILY_THREADS, MAX_THREADS_24H, MIN_SECONDS_BETWEEN_POSTS, X_POST_MICROS, automation, beginPost, changesBySha, costThisMonthMicros, countSince,
  finishPost, history, livePost, monthlyCapMicros, recordBlocked, releaseChanges, routineThreadsToday, threadsSince,
} from "./store.mjs";
import { XPostError, missingKeys } from "./x.mjs";

const STAGES = new Set(["real", "teste", "incompleto"]);

async function gate(deps, automationId) {
  if (deps.env.SOCIAL_POSTING_DISABLED === "1") return "parada geral ligada (SOCIAL_POSTING_DISABLED=1)";
  const a = await automation(deps.pool, automationId);
  if (!a) return "automação não encontrada";
  if (a.status !== "ativa") return `automação ${automationId} pausada`;
  return null;
}

async function limits(deps, automationId) {
  const cap = monthlyCapMicros(deps.env);
  if ((await costThisMonthMicros(deps.pool)) + X_POST_MICROS > cap) return `teto mensal do X atingido (US$ ${Number(cap) / 1e6})`;
  if (automationId === "diario_dev") {
    const { n, last } = await countSince(deps.pool, "diario_dev", 24);
    if (n >= DAILY_DEV_POSTS) return `limite de ${DAILY_DEV_POSTS} posts de desenvolvimento em 24 h (o resto fica na fila)`;
    if (last && Date.now() - new Date(last).getTime() < MIN_SECONDS_BETWEEN_POSTS * 1000) return "intervalo mínimo entre posts (aguarde um minuto)";
  }
  if (missingKeys(deps.env).length) return `faltam chaves do X: ${missingKeys(deps.env).join(", ")}`;
  return null;
}

/** Envia com a reserva já feita; classifica o resultado. */
async function send(deps, postId, text, replyTo = null) {
  try {
    const r = await deps.postToX(text, deps.env, replyTo ? { replyTo } : {});
    await finishPost(deps.pool, postId, { status: "publicado", xPostId: r.id });
    return { status: "publicado", xPostId: r.id, reasons: [] };
  } catch (e) {
    const kind = e instanceof XPostError ? e.kind : "desconhecido";
    const status = kind === "rejeitado" ? "falhou" : "efeito_desconhecido";
    await finishPost(deps.pool, postId, { status, reasons: [String(e?.message ?? e).slice(0, 200)] });
    return { status, xPostId: null, reasons: [String(e?.message ?? e).slice(0, 200)] };
  }
}

/**
 * Post do diário de desenvolvimento. `changes`: SHAs completos dos commits (já verificados no git pelo
 * chamador: existem e estão no histórico). `stage`: real | teste | incompleto (o texto deve dizer isso).
 */
export async function publishDev(deps, { text, changes, stage, dryRun = false }) {
  const shas = [...new Set(changes)].sort();
  const key = `dev:${shas.join(",")}`.slice(0, 200);
  const block = async (status, reasons, keepText = true) => {
    if (!dryRun) await recordBlocked(deps.pool, { automation: "diario_dev", status, key, reasons, changeShas: shas, text: keepText ? text : null });
    return { status, reasons };
  };
  const paused = await gate(deps, "diario_dev");
  if (paused) return block("bloqueado_pausa", [paused], false);
  if (!shas.length) return block("bloqueado_origem", ["nenhuma alteração informada"], false);
  if (!STAGES.has(stage)) return block("bloqueado_origem", ["estado obrigatório: real, teste ou incompleto"], false);

  // Origem e NÃOPOSTÁVEL: decididos pelo diário (hooks), não pelo texto nem por quem chama.
  const known = await changesBySha(deps.pool, shas);
  const bySha = new Map(known.map((c) => [c.sha, c]));
  const unknown = shas.filter((s) => !bySha.has(s));
  if (unknown.length) return block("bloqueado_origem", [`alteração sem registro de origem: ${unknown.map((s) => s.slice(0, 7)).join(", ")}`], false);
  if (known.some((c) => c.nopost)) return block("bloqueado_naopostavel", ["alteração de solicitação NÃOPOSTÁVEL"], false);
  const uncertain = known.filter((c) => c.origin !== "conhecida");
  if (uncertain.length) return block("bloqueado_origem", uncertain.map((c) => `${c.sha.slice(0, 7)}: ${c.reason ?? "origem incerta"}`), false);
  if (known.some((c) => c.post_id)) return block("bloqueado_origem", ["alteração já publicada"], false);

  const past = await history(deps.pool, null, 500);
  const v = verify(text, deps.envValues, past);
  const problems = [...v.problems];
  const recentOpeners = new Set(past.filter((p) => p.automation === "diario_dev").slice(0, 5).map((p) => opener(p.text ?? "")));
  if (recentOpeners.has(opener(v.text))) problems.push("mesma abertura de um post recente: varie");
  if (problems.length) return block("bloqueado_seguranca", problems, false);

  const lim = await limits(deps, "diario_dev");
  if (lim) return block("bloqueado_limite", [lim]);
  if (dryRun) return { status: "ok_para_publicar", reasons: [] };

  const postId = await beginPost(deps.pool, { automation: "diario_dev", key, text: v.text, hash: v.hash, skeleton: v.skeleton, changeShas: shas, stage });
  if (!postId) return { status: "ja_publicado", reasons: ["alteração já publicada ou em envio por outro post"] };
  const r = await send(deps, postId, v.text);
  // Recusado pelo X: nada saiu, os commits voltam à fila. Efeito desconhecido segura os commits.
  if (r.status === "falhou") await releaseChanges(deps.pool, postId);
  return r;
}

/**
 * Post avulso do diário (sem commit associado), a pedido explícito do fundador. Mesmas travas, limites
 * e teto do diário. `latestRequest`: a solicitação mais recente registrada pelos hooks; se ela for
 * NÃOPOSTÁVEL (ou não existir), não publica.
 */
export async function publishFreeform(deps, { text, latestRequest, dryRun = false }) {
  const v0 = String(text ?? "").trim();
  const key = `avulso:${hashKey(v0)}`;
  const block = async (status, reasons) => {
    if (!dryRun) await recordBlocked(deps.pool, { automation: "diario_dev", status, key, reasons, text: status === "bloqueado_seguranca" ? null : v0 });
    return { status, reasons };
  };
  const paused = await gate(deps, "diario_dev");
  if (paused) return block("bloqueado_pausa", [paused]);
  if (!latestRequest) return block("bloqueado_origem", ["nenhuma solicitação do fundador registrada pelos hooks"]);
  if (latestRequest.nopost) return block("bloqueado_naopostavel", ["solicitação atual é NÃOPOSTÁVEL"]);
  const past = await history(deps.pool, null, 500);
  const v = verify(v0, deps.envValues, past);
  const problems = [...v.problems];
  const recentOpeners = new Set(past.filter((p) => p.automation === "diario_dev").slice(0, 5).map((p) => opener(p.text ?? "")));
  if (recentOpeners.has(opener(v.text))) problems.push("mesma abertura de um post recente: varie");
  if (problems.length) return block("bloqueado_seguranca", problems);
  const lim = await limits(deps, "diario_dev");
  if (lim) return block("bloqueado_limite", [lim]);
  if (dryRun) return { status: "ok_para_publicar", reasons: [] };
  const postId = await beginPost(deps.pool, { automation: "diario_dev", key, text: v.text, hash: v.hash, skeleton: v.skeleton, data: { avulso: true } });
  if (!postId) return { status: "ja_publicado", reasons: ["esse texto já foi publicado ou está em envio"] };
  return send(deps, postId, v.text);
}

/**
 * Thread educativa: tweets encadeados, cada um respondendo ao anterior da MESMA thread. Todos passam pelas
 * travas antes do primeiro envio (um tweet barrado barra a thread). Cada tweet tem chave própria
 * (`thread:<chave>:<posição>`): repetir retoma do ponto certo; efeito desconhecido para tudo até reconciliar.
 * `origin`: "fundador" (exige a solicitação registrada pelos hooks, sem NÃOPOSTÁVEL) ou "rotina".
 * @param {*} deps
 * @param {{ key: string, tweets: string[], tema?: string, origin: "fundador" | "rotina", latestRequest?: { id?: string, nopost?: boolean } | null, dryRun?: boolean }} opts
 */
export async function publishThread(deps, { key, tweets, tema = null, origin, latestRequest = null, dryRun = false }) {
  const A = "threads_educativas";
  const base = `thread:${String(key).slice(0, 150)}`;
  const block = async (status, reasons) => {
    if (!dryRun) await recordBlocked(deps.pool, { automation: A, status, key: `${base}:bloqueio`, reasons });
    return { status, reasons };
  };
  const paused = await gate(deps, A);
  if (paused) return block("bloqueado_pausa", [paused]);
  if (origin === "fundador" && !latestRequest) return block("bloqueado_origem", ["nenhuma solicitação do fundador registrada pelos hooks"]);
  if (origin === "fundador" && latestRequest.nopost) return block("bloqueado_naopostavel", ["solicitação atual é NÃOPOSTÁVEL"]);
  if (origin !== "fundador" && origin !== "rotina") return block("bloqueado_origem", ["origem desconhecida"]);
  if (!Array.isArray(tweets) || tweets.length < 2 || tweets.length > 10) return block("bloqueado_origem", ["thread precisa de 2 a 10 tweets"]);

  // A própria thread (retomada) não conta como repetição de si mesma.
  const past = (await history(deps.pool, null, 500)).filter((p) => p.data?.thread !== base);
  const checked = [];
  const problems = [];
  for (const [i, t] of tweets.entries()) {
    const v = verify(t, deps.envValues, [...past, ...checked.map((c) => ({ hash: c.hash, skeleton: c.skeleton, text: c.text }))]);
    if (v.problems.length) problems.push(...v.problems.map((p) => `tweet ${i + 1}: ${p}`));
    checked.push(v);
  }
  if (problems.length) return block("bloqueado_seguranca", problems);

  const done = await Promise.all(tweets.map((_, i) => livePost(deps.pool, `${base}:${i}`)));
  if (done.some((d) => d && d.status !== "publicado")) return { status: "efeito_desconhecido", reasons: ["tweet sem confirmação nesta thread: reconciliar antes de continuar"] };
  const missing = done.filter((d) => !d).length;
  if (!done[0]) {
    const limit = await threadLimit(deps.pool, origin);
    if (limit) return block("bloqueado_limite", [limit]);
  }
  const cap = monthlyCapMicros(deps.env);
  if ((await costThisMonthMicros(deps.pool)) + X_POST_MICROS * BigInt(missing) > cap) return block("bloqueado_limite", [`teto mensal do X atingido (US$ ${Number(cap) / 1e6})`]);
  if (missingKeys(deps.env).length) return block("bloqueado_limite", [`faltam chaves do X: ${missingKeys(deps.env).join(", ")}`]);
  if (dryRun) return { status: "ok_para_publicar", reasons: [] };

  const ids = [];
  for (const [i, v] of checked.entries()) {
    if (done[i]) { ids.push(done[i].x_post_id); continue; }
    const postId = await beginPost(deps.pool, { automation: A, key: `${base}:${i}`, text: v.text, hash: v.hash, skeleton: v.skeleton, data: { thread: base, pos: i, total: tweets.length, origem: origin, ...(i === 0 && tema ? { tema: String(tema).slice(0, 120) } : {}) } });
    if (!postId) return { status: "efeito_desconhecido", reasons: [`tweet ${i + 1} já em envio por outro processo`], ids };
    const r = await send(deps, postId, v.text, ids.at(-1) ?? null);
    if (r.status !== "publicado") return { ...r, ids };
    ids.push(r.xPostId);
  }
  return { status: "publicado", reasons: [], ids, xPostId: ids[0] };
}

/** Rotina: DAILY_THREADS por dia de São Paulo. Qualquer origem: teto de segurança em 24 h corridas. Null = cabe. */
async function threadLimit(pool, origin) {
  if (origin === "rotina" && (await routineThreadsToday(pool)) >= DAILY_THREADS) return `limite de ${DAILY_THREADS} threads da rotina hoje`;
  if ((await threadsSince(pool, 24)) >= MAX_THREADS_24H) return `limite de ${MAX_THREADS_24H} threads em 24 h`;
  return null;
}

/**
 * Antes de gerar a thread da rotina (e pagar o modelo): automação ligada, horário ainda sem thread, limite
 * do dia, teto mensal do X para uma thread inteira e chaves. Null = pode gerar.
 */
export async function threadPreflight(deps, key, maxTweets = 8) {
  const paused = await gate(deps, "threads_educativas");
  if (paused) return paused;
  if (await livePost(deps.pool, `thread:${String(key).slice(0, 150)}:0`)) return "horário já tem thread";
  const limit = await threadLimit(deps.pool, "rotina");
  if (limit) return limit;
  const cap = monthlyCapMicros(deps.env);
  if ((await costThisMonthMicros(deps.pool)) + X_POST_MICROS * BigInt(maxTweets) > cap) return `teto mensal do X atingido (US$ ${Number(cap) / 1e6})`;
  if (missingKeys(deps.env).length) return `faltam chaves do X: ${missingKeys(deps.env).join(", ")}`;
  return null;
}

/**
 * Antes de escrever o tweet sobre a empresa de um cliente (e pagar o modelo): automação ligada, chave ainda sem post,
 * intervalo mínimo por empresa, limite POR CONTA (sem cota geral; depois, créditos), freio de emergência opcional e
 * chaves. Null = pode gerar.
 */
/** @param {*} deps @param {{ key: string, companyId: string, tenantId?: string | null }} opts */
export async function businessPreflight(deps, { key, companyId, tenantId = null }) {
  const paused = await gate(deps, "tweets_negocios");
  if (paused) return paused;
  if (await livePost(deps.pool, key)) return "esta ocorrência já tem tweet";
  if ((await businessTweetsSince(deps.pool, BUSINESS_MIN_HOURS_PER_COMPANY, companyId)) > 0) return `a empresa já ganhou um tweet nas últimas ${BUSINESS_MIN_HOURS_PER_COMPANY} h`;
  if (tenantId && (await businessTweetsSince(deps.pool, 24, null, tenantId)) >= BUSINESS_DAILY_PER_TENANT) return `a conta já ganhou ${BUSINESS_DAILY_PER_TENANT} tweets em 24 h`;
  // Sem cota geral: só o freio de emergência, se a operação ligar.
  const brake = clientMonthlyCapMicros(deps.env);
  if (brake !== null && (await costThisMonthMicros(deps.pool, "clientes")) + X_POST_MICROS > brake) return `freio de emergência dos tweets de clientes (US$ ${Number(brake) / 1e6} no mês)`;
  if (missingKeys(deps.env).length) return `faltam chaves do X: ${missingKeys(deps.env).join(", ")}`;
  return null;
}

/**
 * Tweet sobre a empresa de um cliente, na conta do Adremai (fundador, 09/11/2026). Pedido do titular, com
 * consentimento registrado na campanha (conferido por quem chama). Mesmas travas de texto das outras automações;
 * a chave (`negocio:<campanha>:<ocorrência>`) impede repetir a mesma ocorrência.
 * @param {*} deps
 * @param {{ key: string, text: string, tenantId: string, companyId: string, campaignId: string, dryRun?: boolean }} opts
 */
export async function publishBusinessTweet(deps, { key, text, tenantId, companyId, campaignId, dryRun = false }) {
  const A = "tweets_negocios";
  const data = { tenant_id: tenantId, company_id: companyId, campaign_id: campaignId };
  const block = async (status, reasons) => {
    if (!dryRun) await recordBlocked(deps.pool, { automation: A, status, key: `${key}:bloqueio`, reasons, text: status === "bloqueado_seguranca" ? null : text, data });
    return { status, reasons };
  };
  if (!/^negocio:[0-9a-f-]{36}:/.test(String(key))) return block("bloqueado_origem", ["chave de ocorrência inválida"]);
  const pre = await businessPreflight(deps, { key, companyId, tenantId });
  if (pre) return block(/pausad|parada geral/.test(pre) ? "bloqueado_pausa" : "bloqueado_limite", [pre]);
  const past = await history(deps.pool, null, 500);
  const v = verify(text, deps.envValues, past);
  const problems = [...v.problems];
  // Tweets de negócio: o redator liberado (redator_tweet_negocio 0.1.0) ainda usa o ruído; muda só com nova versão avaliada.
  if (!ROBOT_NOISES.test(v.text)) problems.push("falta o ruído robótico do Adremai (bip, bop, bzzzt...)");
  if (problems.length) return block("bloqueado_seguranca", problems);
  if (dryRun) return { status: "ok_para_publicar", reasons: [] };
  const postId = await beginPost(deps.pool, { automation: A, key, text: v.text, hash: v.hash, skeleton: v.skeleton, data });
  if (!postId) return { status: "ja_publicado", reasons: ["ocorrência já publicada ou em envio"] };
  return send(deps, postId, v.text);
}

const hashKey = (t) => verify(t).hash.slice(0, 32);
