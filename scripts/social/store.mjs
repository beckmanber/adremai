// Estado das automações do X no banco (app_private, só conexão do servidor). Ver migração 20261030000017.
import pg from "pg";

/** Tarifa do X (docs.x.com, preços pay-per-use, conferida em 30/10/2026): post US$ 0,015; com link US$ 0,20. */
export const X_POST_MICROS = 15_000n;
// 40 por dia (fundador, 02/11/2026: "pode fazer mais de 10 tweets/dia"; post de toda alteração). O teto mensal de custo continua valendo.
export const DAILY_DEV_POSTS = 40;
/** Threads educativas da rotina por dia de São Paulo (fundador, 09/11/2026: primeiro 5, depois 2). Threads pedidas pelo fundador não contam. */
export const DAILY_THREADS = 2;
/** Teto de segurança de threads (rotina + fundador) em 24 h corridas. */
export const MAX_THREADS_24H = 5;
export const MIN_SECONDS_BETWEEN_POSTS = 60;
/** Tweets sobre empresas de clientes: SEM cota geral (fundador, 10/11/2026: o limite é por conta; depois, por créditos). */
export const BUSINESS_MIN_HOURS_PER_COMPANY = 6;
/** Tweets por conta em 24 h (mesmo número em start_x_campaign, migração 037). Vira consumo de créditos com os planos. */
export const BUSINESS_DAILY_PER_TENANT = 3;

/** Freio de emergência para os tweets de clientes: desligado (null) se a variável não estiver definida. */
export function clientMonthlyCapMicros(env = process.env) {
  const v = Number(env.SOCIAL_X_CLIENT_MONTHLY_CAP_USD);
  return env.SOCIAL_X_CLIENT_MONTHLY_CAP_USD && Number.isFinite(v) && v >= 0 ? BigInt(Math.round(v * 1_000_000)) : null;
}

/** Teto mensal de gasto com posts (SOCIAL_X_MONTHLY_CAP_USD, padrão US$ 5 ≈ 333 posts; teto definido pelo fundador em 30/10/2026). */
export function monthlyCapMicros(env = process.env) {
  const v = Number(env.SOCIAL_X_MONTHLY_CAP_USD ?? 5);
  return BigInt(Math.round((Number.isFinite(v) && v >= 0 && v <= 100 ? v : 5) * 1_000_000));
}

// Mesma regra de TLS do servidor (src/lib/server/db.ts).
export function sslFor(url, env = process.env) {
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(url)) return undefined;
  const ca = env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (ca) return { ca, rejectUnauthorized: true };
  if (env.NODE_ENV === "production" && env.DATABASE_TLS_ALLOW_UNVERIFIED !== "1") {
    throw new Error("DATABASE_CA_CERT ausente: em produção a conexão com o banco precisa verificar o certificado");
  }
  return { rejectUnauthorized: false };
}

export function openPool(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL ausente");
  return new pg.Pool({ connectionString: env.DATABASE_URL, max: 2, ssl: sslFor(env.DATABASE_URL, env), connectionTimeoutMillis: 10_000 });
}

export async function automation(pool, id) {
  const { rows: [r] } = await pool.query("select id, status, note, updated_at from app_private.social_automations where id = $1", [id]);
  return r ?? null;
}

export async function setAutomation(pool, id, status, by, note = null) {
  const { rowCount } = await pool.query(
    "update app_private.social_automations set status = $2, note = coalesce($4, note), updated_at = now(), updated_by = $3 where id = $1",
    [id, status, by.slice(0, 100), note]);
  if (!rowCount) throw new Error(`automação desconhecida: ${id}`);
}

/** Espelha o diário local no banco (idempotente: o primeiro registro de cada commit vale). */
export async function syncChanges(pool, entries) {
  for (const c of entries) {
    await pool.query(
      `insert into app_private.social_changes (sha, subject, committed_at, request_id, nopost, origin, reason, kind)
       values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (sha) do nothing`,
      [c.sha, c.subject.slice(0, 200), c.committed_at, c.request_id, c.nopost, c.origin, c.reason?.slice(0, 200) ?? null, c.kind]);
  }
}

export async function changesBySha(pool, shas) {
  const { rows } = await pool.query("select * from app_private.social_changes where sha = any($1)", [shas]);
  return rows;
}

export async function pendingChanges(pool) {
  const { rows } = await pool.query(
    `select sha, subject, committed_at from app_private.social_changes
     where origin = 'conhecida' and not nopost and kind = 'alteracao' and post_id is null and dismissed_reason is null
     order by committed_at`);
  return rows;
}

/** Posts publicados (para barrar repetição e abertura repetida). */
export async function history(pool, automationId = null, limit = 500) {
  const { rows } = await pool.query(
    `select text_sha256 as hash, text_skeleton as skeleton, text, published_at as at, automation, data from app_private.social_posts
     where status = 'publicado' and ($1::text is null or automation = $1) order by published_at desc limit $2`, [automationId, limit]);
  return rows;
}

/**
 * Custo do mês no X. `scope`: "marca" (diário, threads, boletim: teto SOCIAL_X_MONTHLY_CAP_USD) ou "clientes"
 * (tweets sobre empresas: sem teto geral; só o freio de emergência opcional SOCIAL_X_CLIENT_MONTHLY_CAP_USD).
 * Separados para que um lado nunca derrube o outro.
 */
export async function costThisMonthMicros(pool, scope = "marca") {
  const { rows: [r] } = await pool.query(
    `select coalesce(sum(cost_micros), 0)::text as s from app_private.social_posts
     where status in ('enviando', 'publicado', 'efeito_desconhecido') and created_at >= date_trunc('month', now())
       and (automation = 'tweets_negocios') = ($1 = 'clientes')`, [scope]);
  return BigInt(r.s);
}

export async function countSince(pool, automationId, hours) {
  const { rows: [r] } = await pool.query(
    `select count(*)::int as n, max(created_at) as last from app_private.social_posts
     where automation = $1 and status in ('enviando', 'publicado', 'efeito_desconhecido') and created_at > now() - make_interval(hours => $2)`,
    [automationId, hours]);
  return { n: r.n, last: r.last };
}

/** Registro de bloqueio. Barrado por segurança não guarda texto. */
export async function recordBlocked(pool, { automation: a, status, key, reasons, changeShas = [], text = null, data = {} }) {
  await pool.query(
    `insert into app_private.social_posts (automation, status, idempotency_key, text, reasons, change_shas, data)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [a, status, key.slice(0, 200), status === "bloqueado_seguranca" ? null : text, JSON.stringify(reasons), changeShas, JSON.stringify(data)]);
}

/**
 * Reserva o envio numa transação: insere o post 'enviando' (chave única) E marca cada commit com este
 * post. Se algum commit já pertence a outro post (agrupamento diferente, pedido simultâneo), nada é
 * reservado. Null = já publicado, em voo ou commit já tomado.
 */
export async function beginPost(pool, { automation: a, key, text, hash, skeleton, changeShas = [], stage = null, data = {} }) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const { rows: [r] } = await c.query(
      `insert into app_private.social_posts (automation, status, idempotency_key, text, text_sha256, text_skeleton, change_shas, stage, data, cost_micros)
       values ($1, 'enviando', $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [a, key, text, hash, skeleton, changeShas, stage, JSON.stringify(data), X_POST_MICROS.toString()]);
    if (changeShas.length) {
      const { rowCount } = await c.query(
        "update app_private.social_changes set post_id = $2 where sha = any($1) and post_id is null and not nopost and origin = 'conhecida'",
        [changeShas, r.id]);
      if (rowCount !== changeShas.length) {
        await c.query("rollback");
        return null;
      }
    }
    await c.query("commit");
    return r.id;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    if (e.code === "23505") return null;
    throw e;
  } finally {
    c.release();
  }
}

export async function finishPost(pool, id, { status, xPostId = null, reasons = [] }) {
  // Recusado pelo X antes de processar: não houve post, não há custo.
  const cost = status === "falhou" ? 0n : X_POST_MICROS;
  await pool.query(
    `update app_private.social_posts set status = $2, x_post_id = $3, reasons = $4, cost_micros = $5,
       published_at = case when $2 = 'publicado' then now() else null end where id = $1`,
    [id, status, xPostId, JSON.stringify(reasons), cost.toString()]);
}

/** O X recusou (não publicou): os commits voltam para a fila. */
export async function releaseChanges(pool, postId) {
  await pool.query("update app_private.social_changes set post_id = null where post_id = $1", [postId]);
}

/** Origem reavaliada pelo código (reresolveChange): só incerta → conhecida, nunca em NÃOPOSTÁVEL nem publicado. */
export async function promoteOrigin(pool, sha, r) {
  const { rowCount } = await pool.query(
    `update app_private.social_changes set origin = 'conhecida', request_id = $2, reason = $3
     where sha = $1 and origin <> 'conhecida' and not nopost and post_id is null`, [sha, r.request_id, r.reason.slice(0, 200)]);
  return rowCount === 1;
}

/** Desfaz uma dispensa (a alteração volta à fila, se ainda não publicada). */
export async function undismissChange(pool, sha) {
  const { rowCount } = await pool.query(
    "update app_private.social_changes set dismissed_reason = null where sha = $1 and post_id is null and dismissed_reason is not null", [sha]);
  return rowCount === 1;
}

export async function dismissChange(pool, sha, reason) {
  const { rowCount } = await pool.query(
    "update app_private.social_changes set dismissed_reason = $2 where sha = $1 and post_id is null", [sha, reason.slice(0, 300)]);
  return rowCount === 1;
}

/** Post "vivo" (em voo, publicado ou com efeito desconhecido) de uma chave. */
export async function livePost(pool, key) {
  const { rows: [r] } = await pool.query(
    "select id, status, x_post_id from app_private.social_posts where idempotency_key = $1 and status in ('enviando', 'publicado', 'efeito_desconhecido')", [key]);
  return r ?? null;
}

/** Threads começadas nas últimas `hours` horas (o primeiro tweet de cada uma), de qualquer origem. */
export async function threadsSince(pool, hours) {
  const { rows: [r] } = await pool.query(
    `select count(*)::int as n from app_private.social_posts where automation = 'threads_educativas' and data ->> 'pos' = '0'
     and status in ('enviando', 'publicado', 'efeito_desconhecido') and created_at > now() - make_interval(hours => $1)`, [hours]);
  return r.n;
}

/**
 * Threads da rotina começadas hoje no calendário de São Paulo. Janela de 24 h corridas bloqueava um horário:
 * a thread das 19h de ontem nasce às 19h02 (depois de gerar) e ainda está na janela às 19h00 de hoje; e a
 * thread avulsa do fundador consumia a vaga da rotina (10/11/2026: a das 08h não saiu).
 */
export async function routineThreadsToday(pool) {
  const { rows: [r] } = await pool.query(
    `select count(*)::int as n from app_private.social_posts where automation = 'threads_educativas' and data ->> 'pos' = '0'
     and coalesce(data ->> 'origem', 'rotina') = 'rotina' and status in ('enviando', 'publicado', 'efeito_desconhecido')
     and (created_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date`);
  return r.n;
}

/** Tweets sobre uma empresa nas últimas `hours` horas (vivos: em voo, publicados ou com efeito desconhecido). */
export async function businessTweetsSince(pool, hours, companyId = null, tenantId = null) {
  const { rows: [r] } = await pool.query(
    `select count(*)::int as n from app_private.social_posts where automation = 'tweets_negocios'
     and status in ('enviando', 'publicado', 'efeito_desconhecido') and created_at > now() - make_interval(hours => $1)
     and ($2::text is null or data ->> 'company_id' = $2) and ($3::text is null or data ->> 'tenant_id' = $3)`, [hours, companyId, tenantId]);
  return r.n;
}
