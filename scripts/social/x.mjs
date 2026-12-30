// Envio ao X pela integração existente (twitter-api-v2, OAuth 1.0a da conta). Só publica texto;
// nada de menção, DM ou mídia. Resposta só dentro da PRÓPRIA thread (`replyTo` = tweet anterior dela, 09/11/2026). O resultado é classificado para a idempotência:
//   rejeitado    = nada saiu (erro antes do envio, ou o X respondeu 4xx) → pode tentar de novo;
//   desconhecido = rede/timeout/5xx DEPOIS do envio → NÃO repetir sem reconciliar (risco de duplicar).
// Importação estática: a dinâmica chegava sem o construtor no pacote do worker (30/10/2026).
import { TwitterApi } from "twitter-api-v2";

export const X_KEYS = ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_TOKEN_SECRET"];

export const missingKeys = (env = process.env) => X_KEYS.filter((k) => !env[k]);

export class XPostError extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

/** Cliente pronto para enviar (sem nenhuma chamada de rede). Falha aqui = nada foi enviado. */
export function createClient(env = process.env) {
  if (missingKeys(env).length) throw new XPostError("rejeitado", `faltam chaves do X (nada enviado): ${missingKeys(env).join(", ")}`);
  try {
    const client = new TwitterApi({
      appKey: env.X_API_KEY, appSecret: env.X_API_SECRET, accessToken: env.X_ACCESS_TOKEN, accessSecret: env.X_ACCESS_TOKEN_SECRET,
    });
    if (typeof client?.v2?.tweet !== "function") throw new Error("cliente do X sem v2.tweet");
    return client;
  } catch (e) {
    throw new XPostError("rejeitado", `cliente do X não montou (nada enviado): ${String(e?.message ?? e).slice(0, 150)}`);
  }
}

/**
 * Apaga um post da própria conta (exclusão de conta do cliente, R16). DELETE /2/tweets/:id, ~US$ 0,01 por chamada
 * (página de preços do X, "Interaction: Delete", consulta de 18/11/2026). 404 = já não existe, conta como feito.
 * Qualquer outra falha sobe: a exclusão tenta de novo no próximo ciclo (apagar é idempotente).
 */
export async function deleteFromX(postId, env = process.env) {
  if (!/^\d{1,19}$/.test(String(postId))) throw new XPostError("rejeitado", "id de post inválido (nada enviado)");
  const client = createClient(env);
  try {
    const r = await client.v2.deleteTweet(String(postId));
    if (r?.data?.deleted !== true) throw new XPostError("desconhecido", "o X não confirmou a remoção");
    return "apagado";
  } catch (e) {
    if (e instanceof XPostError) throw e;
    const status = typeof e?.code === "number" ? e.code : null;
    if (status === 404) return "nao_existe";
    const detail = `${status ?? ""} ${e?.data?.title ?? e?.data?.detail ?? e?.message ?? "erro"}`.trim().slice(0, 200);
    throw new XPostError(status && status >= 400 && status < 500 ? "rejeitado" : "desconhecido", detail);
  }
}

export async function postToX(text, env = process.env, { replyTo = null } = {}) {
  const client = createClient(env);
  try {
    const r = await client.v2.tweet(text, replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : undefined);
    return { id: r.data.id };
  } catch (e) {
    const status = typeof e?.code === "number" ? e.code : null;
    // Só status e título: a resposta inteira pode ecoar cabeçalhos.
    const detail = `${status ?? ""} ${e?.data?.title ?? e?.data?.detail ?? e?.message ?? "erro"}`.trim().slice(0, 200);
    throw new XPostError(status && status >= 400 && status < 500 ? "rejeitado" : "desconhecido", detail);
  }
}
