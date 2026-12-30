// Facebook Login para a conta profissional do Instagram da marca (D42). Única implementação do fluxo,
// usada pelo CLI (`npm run ig -- conectar`). Documentação conferida em 04/11/2026:
// - diálogo de login do Facebook com `scope` (Facebook Login) ou `config_id` (Facebook Login para Empresas,
//   configuração de token de USUÁRIO, que não exige portfólio empresarial);
// - código → token de usuário curto → token de usuário longo (~60 dias, fb_exchange_token);
// - token da Página a partir do token longo (sem data de expiração) e a conta do Instagram ligada à Página.
// Segredos (segredo do app, tokens) nunca são impressos; mensagens de erro saem limpas.

export const GRAPH = "https://graph.facebook.com";
export const VERSION = process.env.META_GRAPH_VERSION || "v26.0";
export const SCOPES = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"];

/** Remove segredos conhecidos de um texto antes de mostrar ou registrar. */
export function scrub(text, secrets) {
  let out = String(text);
  for (const s of secrets) if (s && s.length > 6) out = out.split(s).join("[segredo]");
  return out.slice(0, 300);
}

async function get(path, params, secrets) {
  const u = new URL(path.startsWith("http") ? path : `${GRAPH}/${VERSION}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(scrub(`${res.status} ${body.error?.type ?? ""} ${body.error?.message ?? "erro da Meta"}`, secrets));
  return body;
}

/** Link do diálogo de login (o fundador abre no navegador e autoriza com a própria conta do Facebook). */
export function loginUrl({ appId, redirectUri, state, configId }) {
  const u = new URL(`https://www.facebook.com/${VERSION}/dialog/oauth`);
  u.searchParams.set("client_id", appId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  if (configId) u.searchParams.set("config_id", configId);
  else u.searchParams.set("scope", SCOPES.join(","));
  return u.toString();
}

/** Código do redirecionamento → token de usuário curto → token de usuário longo. */
export async function userTokenFromCode({ appId, appSecret, redirectUri, code }) {
  const secrets = [appSecret, code];
  const short = await get("oauth/access_token", { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code }, secrets);
  const long = await get("oauth/access_token", { grant_type: "fb_exchange_token", client_id: appId, client_secret: appSecret, fb_exchange_token: short.access_token }, [...secrets, short.access_token]);
  return { token: long.access_token, expiresIn: long.expires_in ?? null };
}

/** Páginas que o usuário administra, com o token da Página e a conta do Instagram ligada (quando houver). */
export async function pagesWithInstagram(userToken) {
  const r = await get("me/accounts", { fields: "id,name,access_token,tasks,instagram_business_account{id,username}", limit: "100" }, [userToken]);
  return (r.data ?? []).map((p) => ({
    pageId: String(p.id), pageName: p.name ?? "", pageToken: p.access_token, tasks: p.tasks ?? [],
    ig: p.instagram_business_account ? { id: String(p.instagram_business_account.id), username: p.instagram_business_account.username ?? "" } : null,
  }));
}

/** Validade e permissões de um token (debug_token com o token do app). */
export async function debugToken({ appId, appSecret, inputToken }) {
  const r = await get("debug_token", { input_token: inputToken, access_token: `${appId}|${appSecret}` }, [appSecret, inputToken]);
  const d = r.data ?? {};
  const at = (s) => (s && s > 0 ? new Date(s * 1000) : null);
  return { valid: d.is_valid === true, expiresAt: at(d.expires_at), dataAccessExpiresAt: at(d.data_access_expires_at), scopes: d.scopes ?? [], type: d.type ?? null };
}

/** Confere a conta do Instagram com o token da Página (identificação e acesso de publicação). */
export async function checkInstagram(pageToken, igUserId) {
  const me = await get(igUserId, { fields: "id,username", access_token: pageToken }, [pageToken]);
  const limit = await get(`${igUserId}/content_publishing_limit`, { fields: "quota_usage,config", access_token: pageToken }, [pageToken]);
  return { username: me.username, quotaUsed: limit.data?.[0]?.quota_usage ?? 0, quotaTotal: limit.data?.[0]?.config?.quota_total ?? null };
}
