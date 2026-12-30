// Variáveis públicas do Supabase (URL e chave publishable podem ir ao navegador).
// A chave secret e o DATABASE_URL nunca passam por aqui.
export function supabasePublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase não configurado: NEXT_PUBLIC_SUPABASE_URL/PUBLISHABLE_KEY ausentes");
  return { url, key };
}
