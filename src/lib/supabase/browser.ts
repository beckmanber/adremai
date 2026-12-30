"use client";
import { createBrowserClient } from "@supabase/ssr";
import { sessionCookieOptions } from "./cookie-options";

// Cliente do navegador: apenas para o fluxo de login (chave publishable).
export function supabaseBrowser() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: sessionCookieOptions(),
  });
}
