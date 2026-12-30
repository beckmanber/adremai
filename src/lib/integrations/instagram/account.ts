import type pg from "pg";
import { decryptToken, encryptToken, tokenKey } from "../../../../scripts/instagram/sealed.mjs";
import { MetaGraph, PUBLISH_SCOPES, type IgLogin } from "./graph";
import { IgError, type InstagramPort, type TokenInfo } from "./types";

// Conta do Instagram da marca (D42), com o token CIFRADO (AES-256-GCM; chave IG_TOKEN_KEY só no servidor/worker).
// - Login do Facebook: token de Página ou de usuário do sistema, em geral sem data de expiração; conferido todo
//   dia (debug_token) e, se inválido, novo login (`npm run ig -- conectar`).
// - Login do Instagram (token gerado no painel do app): vale 60 dias. A conferência diária confirma a conta e,
//   a partir de 24 h de vida, RENOVA o token quando faltar menos de RENEW_DAYS (ou se a validade for
//   desconhecida), gravando o novo token cifrado. Sem renovação, a publicação para antes de o token vencer.

// Única implementação da cifra, compartilhada com o CLI de operação (scripts/instagram.mjs).
export { decryptToken, encryptToken,  } from "../../../../scripts/instagram/sealed.mjs";

export type IgAccount = {
  login: IgLogin;
  igUserId: string;
  username: string;
  pageId: string | null;
  status: "conectada" | "token_invalido" | "desconectada";
  tokenExpiresAt: Date | null;
  dataAccessExpiresAt: Date | null;
  checkedAt: Date | null;
  tokenRefreshedAt: Date | null;
  scopes: string[];
};


const toAccount = (r: Record<string, never>): IgAccount => ({
  login: r.login, igUserId: r.ig_user_id, username: r.username, pageId: r.page_id, status: r.status, tokenExpiresAt: r.token_expires_at,
  dataAccessExpiresAt: r.data_access_expires_at, checkedAt: r.checked_at, tokenRefreshedAt: r.token_refreshed_at, scopes: r.scopes ?? [],
});

export async function loadAccount(pool: pg.Pool): Promise<IgAccount | null> {
  const { rows: [r] } = await pool.query("select * from app_private.ig_account where id = 1");
  return r ? toAccount(r) : null;
}

export async function markAccount(pool: pg.Pool, status: IgAccount["status"], error: string | null) {
  await pool.query("update app_private.ig_account set status = $1, last_error = $2, updated_at = now() where id = 1", [status, error?.slice(0, 500) ?? null]);
}

/** Token do app ("id|segredo") para o debug_token; só no servidor. */
function appToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.META_APP_ID && env.META_APP_SECRET ? `${env.META_APP_ID}|${env.META_APP_SECRET}` : undefined;
}

/**
 * Cliente da Graph API com o token da Página decifrado (só no servidor). Null = conta ausente ou inválida
 * (com `evenIfBlocked`, abre a conta marcada como inválida, só para reconferir com a Meta).
 */
export async function openInstagram(pool: pg.Pool, env: NodeJS.ProcessEnv = process.env, opts: { evenIfBlocked?: boolean } = {}): Promise<{ port: InstagramPort; account: IgAccount } | null> {
  const { rows: [r] } = await pool.query("select * from app_private.ig_account where id = 1");
  if (!r || (r.status !== "conectada" && !(opts.evenIfBlocked && r.status === "token_invalido"))) return null;
  const token = decryptToken({ cipher: r.token_cipher, iv: r.token_iv, tag: r.token_tag }, tokenKey(env));
  const account = toAccount(r);
  const port = new MetaGraph(token, r.ig_user_id, { version: env.META_GRAPH_VERSION || undefined, appToken: appToken(env), login: account.login, tokenExpiresAt: account.tokenExpiresAt });
  return { port, account };
}

export type TokenHealth = { checked: boolean; valid: boolean; warning: string | null; refreshed?: boolean };

/** Login do Instagram: renova quando faltar menos que isto para vencer (o token vale 60 dias). */
const RENEW_DAYS = 30;

/**
 * Conferência diária do token: inválido → conta marcada (a publicação para e o fundador refaz a conexão);
 * permissão ausente ou validade perto do fim → aviso registrado. No login do Instagram, renova o token.
 */
export async function checkTokenHealth(pool: pg.Pool, port: InstagramPort, account: IgAccount, now = new Date(), everyHours = 20, key?: Buffer): Promise<TokenHealth> {
  if (account.checkedAt && now.getTime() - account.checkedAt.getTime() < everyHours * 3_600_000) return { checked: false, valid: true, warning: null };
  let info: TokenInfo;
  try {
    info = await port.checkToken();
  } catch (e) {
    if (e instanceof IgError && e.kind === "auth") {
      await markAccount(pool, "token_invalido", e.message);
      return { checked: true, valid: false, warning: e.message };
    }
    throw e;
  }
  let refreshed = false;
  let renewError: string | null = null;
  const ageOk = !account.tokenRefreshedAt || now.getTime() - account.tokenRefreshedAt.getTime() >= 24 * 3_600_000;
  const renewDue = !info.expiresAt || info.expiresAt.getTime() - now.getTime() < RENEW_DAYS * 86_400_000;
  if (account.login === "instagram" && info.valid && ageOk && renewDue && port.refreshToken) {
    try {
      const fresh = await port.refreshToken();
      const s = encryptToken(fresh.token, key ?? tokenKey());
      await pool.query(
        `update app_private.ig_account set token_cipher = $1, token_iv = $2, token_tag = $3, token_expires_at = $4, token_refreshed_at = $5, updated_at = now() where id = 1`,
        [s.cipher, s.iv, s.tag, fresh.expiresAt, now]);
      info = { ...info, expiresAt: fresh.expiresAt };
      refreshed = true;
    } catch (e) {
      if (e instanceof IgError && e.kind === "auth") {
        await markAccount(pool, "token_invalido", e.message);
        return { checked: true, valid: false, warning: e.message };
      }
      // Falha passageira: tenta de novo na próxima conferência; o aviso abaixo cobre a proximidade do vencimento.
      renewError = `renovação do token falhou: ${String((e as Error)?.message ?? e).slice(0, 200)}`;
    }
  }
  // O login do Instagram não informa permissões (sem debug_token); a publicação confere na prática.
  const required = account.login === "instagram" ? [] : account.pageId ? PUBLISH_SCOPES : PUBLISH_SCOPES.filter((s) => s.startsWith("instagram_"));
  const missing = required.filter((s) => !info.scopes.includes(s));
  const soon = (d: Date | null) => d !== null && d.getTime() - now.getTime() < 14 * 86_400_000;
  const warning = !info.valid ? "token inválido: refaça o login (npm run ig -- conectar)"
    : missing.length ? `permissões ausentes: ${missing.join(", ")}`
    : soon(info.expiresAt) ? `token expira em ${info.expiresAt!.toISOString().slice(0, 10)}: refaça o login`
    : soon(info.dataAccessExpiresAt) ? `acesso aos dados expira em ${info.dataAccessExpiresAt!.toISOString().slice(0, 10)}: refaça o login`
    : renewError;
  await pool.query(
    `update app_private.ig_account set checked_at = $1, token_expires_at = $2, data_access_expires_at = $3, scopes = $4,
       status = case when $5 then status else 'token_invalido' end, last_error = $6, updated_at = now() where id = 1`,
    [now, info.expiresAt, info.dataAccessExpiresAt, info.scopes, info.valid, warning]);
  return { checked: true, valid: info.valid, warning, refreshed };
}

/**
 * Conta marcada como inválida (ex.: 05/11/2026, "API access blocked" até o fundador corrigir o app na Meta):
 * reconfere com o token guardado no máximo a cada `everyMinutes` e volta a "conectada" só se a Meta responder
 * à conferência do token E à leitura da conta. Sem isso, a rotina ficava parada até um novo `conectar`.
 */
export async function recheckBlockedAccount(pool: pg.Pool, port: InstagramPort, now = new Date(), everyMinutes = 60):
  Promise<{ checked: boolean; recovered: boolean; error: string | null }> {
  const { rows: [r] } = await pool.query("select status, checked_at from app_private.ig_account where id = 1");
  if (!r || r.status !== "token_invalido") return { checked: false, recovered: false, error: null };
  if (r.checked_at && now.getTime() - new Date(r.checked_at).getTime() < everyMinutes * 60_000) return { checked: false, recovered: false, error: null };
  let error: string | null = null;
  try {
    const info = await port.checkToken();
    if (!info.valid) error = "token inválido: refaça o login (npm run ig -- conectar)";
    else await port.accountCounts();
  } catch (e) {
    error = String((e as Error)?.message ?? e).slice(0, 500);
  }
  await pool.query(
    `update app_private.ig_account set checked_at = $1, status = case when $2::text is null then 'conectada' else status end,
       last_error = $2, updated_at = now() where id = 1 and status = 'token_invalido'`, [now, error]);
  return { checked: true, recovered: error === null, error };
}
