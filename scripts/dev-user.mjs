// Cria (ou redefine a senha de) um usuário CONFIRMADO no Supabase de TESTE, para entrar
// no app local sem depender do envio de e-mail. Usa a chave secret apenas neste processo
// local. Uso: npm run dev:user -- voce@exemplo.com
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const email = process.argv[2];
if (!email || !email.includes("@")) {
  console.error("Uso: npm run dev:user -- voce@exemplo.com");
  process.exit(1);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) throw new Error("NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY são necessários (.env.local)");

const admin = createClient(url, secret, { auth: { persistSession: false } });
const password = randomBytes(12).toString("base64url");
const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (listError) throw listError;
const existing = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
const { error } = existing
  ? await admin.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
  : await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (error) throw error;
console.log(`${existing ? "Senha redefinida" : "Usuário criado"}: ${email}`);
console.log(`Senha (anote agora, não será mostrada de novo): ${password}`);
