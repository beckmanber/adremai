import { isErased } from "../privacy/erasure";
import { accessFor } from "./access";
import { getPool } from "../server/db";
import { supabaseServer } from "../supabase/server";

export type Actor = { userId: string; email: string | null };

/**
 * Ator da requisição, derivado da sessão e verificado (assinatura do JWT via
 * getClaims). Nunca aceitar user_id ou tenant_id enviados pelo navegador.
 * Conta com exclusão pedida (R16) não é mais ator, mesmo com um token ainda válido.
 */
export async function getActor(): Promise<Actor | null> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  // Acesso antecipado: fora da lista não é ator (o proxy leva para /acesso).
  if (accessFor(email) !== "liberado") return null;
  if (await isErased(getPool(), data.claims.sub)) return null;
  return { userId: data.claims.sub, email };
}
