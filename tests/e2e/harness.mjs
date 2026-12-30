// Base comum das jornadas no navegador: endereços, cliente administrativo, registro das verificações e login.
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

export const BASE = process.env.BASE_URL ?? "http://localhost:3000";
export const OUT = process.env.OUT_DIR ?? "e2e-output";
export const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
mkdirSync(OUT, { recursive: true });
export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

export const results = [];
export const check = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`); };

/** Entra pela tela de login com e-mail e senha. */
export async function login(page, email, password) {
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}
