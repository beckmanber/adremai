import { createClient } from "@supabase/supabase-js";
import type { AuthAdmin } from "../privacy/erasure";

// Administração do Supabase Auth com a chave secret: só no servidor e no worker, nunca no navegador nem em log.
// Uso único hoje: apagar o login na exclusão de conta (R16). Sem a chave, devolve null e a etapa fica pendente,
// visível no pedido de exclusão, em vez de fingir que apagou.
export function supabaseAuthAdmin(env: Record<string, string | undefined> = process.env): AuthAdmin | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = env.SUPABASE_SECRET_KEY;
  if (!url || !secret) return null;
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async deleteUser(userId) {
      // Exclusão definitiva (sem soft delete): identidades e sessões saem junto.
      const { error } = await admin.auth.admin.deleteUser(userId, false);
      if (!error) return "apagado";
      if (error.status === 404) return "nao_existe";
      throw new Error(`auth.deleteUser: ${error.status ?? ""} ${error.code ?? ""}`.trim());
    },
  };
}
