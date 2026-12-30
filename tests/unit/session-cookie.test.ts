import { createServerClient } from "@supabase/ssr";
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "@/lib/supabase/cookie-options";

// Cookie de sessão __Host- (D45, ADR 0026): em produção só vale para o host exato da plataforma.

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (exp: number) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "00000000-0000-0000-0000-000000000001", exp, role: "authenticated" })}.assinatura`;

async function loginAndCollect(opts: ReturnType<typeof sessionCookieOptions>) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = {
    access_token: jwt(exp), refresh_token: "refresh", token_type: "bearer", expires_in: 3600, expires_at: exp,
    user: { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", email: "teste@exemplo.invalid", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
  const written: { name: string; value: string; options: Record<string, unknown> }[] = [];
  const supabase = createServerClient("https://projeto.exemplo.invalid", "chave-publicavel", {
    cookieOptions: opts,
    cookies: { getAll: () => [], setAll: (toSet) => { for (const c of toSet) written.push({ name: c.name, value: c.value, options: { ...c.options } }); } },
    global: { fetch: async () => new Response(JSON.stringify(session), { status: 200, headers: { "content-type": "application/json" } }) },
  });
  const { error } = await supabase.auth.signInWithPassword({ email: "teste@exemplo.invalid", password: "senha-de-teste" });
  expect(error).toBeNull();
  return written.filter((c) => c.value !== "");
}

describe("cookie de sessão", () => {
  it("fora de produção mantém o padrão do Supabase", () => {
    expect(sessionCookieOptions("development")).toBeUndefined();
    expect(sessionCookieOptions("test")).toBeUndefined();
    expect(sessionCookieOptions(undefined as unknown as string)).toBeUndefined();
  });

  it("em produção exige __Host-: Secure, Path=/ e sem Domain", async () => {
    const o = sessionCookieOptions("production")!;
    expect(o.name).toBe(SESSION_COOKIE_NAME);
    expect(o.name.startsWith("__Host-")).toBe(true);
    expect(o).not.toHaveProperty("domain");
    const cookies = await loginAndCollect(o);
    expect(cookies.length).toBeGreaterThan(0);
    for (const c of cookies) {
      expect(c.name.startsWith("__Host-")).toBe(true); // inclui os pedaços .0, .1 e o verificador PKCE
      expect(c.options.secure).toBe(true);
      expect(c.options.path).toBe("/");
      expect(c.options.domain).toBeUndefined();
    }
  });

  it("sem as opções (dev) o nome continua sb-…, sem prefixo __Host-", async () => {
    const cookies = await loginAndCollect(undefined);
    expect(cookies.length).toBeGreaterThan(0);
    expect(cookies.every((c) => c.name.startsWith("sb-"))).toBe(true);
  });
});
