// Token gerado no painel do app (login unificado, D42). Dois tipos possíveis, detectados sem imprimir o token:
// - token de usuário do Instagram (prefixo "IG"): graph.instagram.com, 60 dias, renovável depois de 24 h;
// - token do Facebook (usuário do sistema, usuário ou Página): graph.facebook.com, via a Página ligada.
// Documentação conferida em 04/11/2026 (docs/compliance/fontes-e-pesquisas.md, IG10 e IG11).
import { scrub, VERSION } from "./facebook-login.mjs";

export const IG_GRAPH = "https://graph.instagram.com";

/** "instagram" | "facebook", só pelo formato (a conferência real vem em seguida). */
export function tokenKind(token) {
  return /^IG/.test(token) ? "instagram" : "facebook";
}

async function get(url, token) {
  const u = new URL(url);
  u.searchParams.set("access_token", token);
  const res = await fetch(u);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(scrub(`${res.status} ${body.error?.type ?? ""} ${body.error?.message ?? "erro da Meta"}`, [token]));
  return body;
}

/** Conta profissional dona do token do Instagram e cota de publicação (confirma que dá para publicar). */
export async function instagramAccount(token) {
  const me = await get(`${IG_GRAPH}/${VERSION}/me?fields=user_id,username,account_type`, token);
  const igId = String(me.user_id ?? "");
  if (!/^\d{5,30}$/.test(igId)) throw new Error("a Meta não devolveu o id da conta profissional (user_id)");
  const limit = await get(`${IG_GRAPH}/${VERSION}/${igId}/content_publishing_limit?fields=quota_usage,config`, token);
  return { igUserId: igId, username: me.username ?? "", accountType: me.account_type ?? null, quotaUsed: limit.data?.[0]?.quota_usage ?? 0, quotaTotal: limit.data?.[0]?.config?.quota_total ?? null };
}

/** Token de Página: a própria Página e a conta do Instagram ligada a ela. */
export async function pageFromPageToken(token) {
  const p = await get(`https://graph.facebook.com/${VERSION}/me?fields=id,name,instagram_business_account{id,username}`, token);
  return { pageId: String(p.id), pageName: p.name ?? "", pageToken: token, tasks: [], ig: p.instagram_business_account ? { id: String(p.instagram_business_account.id), username: p.instagram_business_account.username ?? "" } : null };
}

/** Usuário do sistema do portfólio: contas do Instagram atribuídas diretamente a ele (sem Página). */
export async function assignedInstagramAccounts(token) {
  const r = await get(`https://graph.facebook.com/${VERSION}/me?fields=assigned_instagram_accounts{id,username}`, token);
  return (r.assigned_instagram_accounts?.data ?? []).map((a) => ({ id: String(a.id), username: a.username ?? "" }));
}
