import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { sessionCookieOptions } from "./cookie-options";
import { supabasePublicEnv } from "./env";

// Cliente de Auth para Server Components e Route Handlers (sessão em cookies).
export async function supabaseServer() {
  // Sessão é dado de requisição: marca a renderização como dinâmica antes de o
  // supabase-js ler o relógio (exigência do cacheComponents do Next 16).
  await connection();
  const store = await cookies();
  const { url, key } = supabasePublicEnv();
  return createServerClient(url, key, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // Em Server Components os cookies são somente leitura; o proxy renova a sessão.
        }
      },
    },
  });
}
