import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { sameOrigin } from "@/lib/server/http";

// Cadastro de teste sem confirmação de e-mail (fundador, 11/12/2026): SÓ no app local, com
// ADREMAI_DEV_SIGNUP=1. Em produção ou sem a variável, responde 404 como se não existisse.
// Cria o usuário já confirmado pela chave secret (só no servidor); a sessão o navegador abre depois
// com e-mail e senha, pelo caminho normal. Sem envio de e-mail.

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const Body = z.object({ email: z.email().max(254), password: z.string().min(6).max(72) });

function devSignupEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && env.ADREMAI_DEV_SIGNUP === "1";
}

let recent: number[] = [];

export async function POST(req: Request): Promise<Response> {
  if (!devSignupEnabled()) return json(404, { error: "nao_encontrado", message: "Não encontrado." });
  if (!sameOrigin(req)) return json(403, { error: "origem_invalida", message: "Requisição recusada." });
  const now = Date.now();
  recent = recent.filter((t) => now - t < 60_000);
  if (recent.length >= 10) return json(429, { error: "muitas_requisicoes", message: "Muitas tentativas. Aguarde um minuto." });
  recent.push(now);

  const raw = await req.text().catch(() => "");
  if (raw.length > 2_000) return json(413, { error: "grande_demais", message: "Pedido grande demais." });
  let parsed;
  try {
    parsed = Body.safeParse(JSON.parse(raw));
  } catch {
    return json(400, { error: "formato_invalido", message: "Envie JSON." });
  }
  if (!parsed.success) return json(400, { error: "dados_invalidos", message: "E-mail válido e senha com 6 caracteres ou mais." });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) return json(503, { error: "indisponivel", message: "Cadastro de teste sem configuração." });
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.createUser({ email: parsed.data.email, password: parsed.data.password, email_confirm: true });
  if (error) {
    if (error.code === "email_exists" || error.status === 422) return json(409, { error: "ja_existe", message: "User already registered" });
    return json(400, { error: "recusado", message: "Não foi possível criar a conta." });
  }
  return json(201, { created: true });
}
