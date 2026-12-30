import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { accessFor } from "@/lib/auth/access";
import { isOperator } from "@/lib/ops/operator";
import { clientAddress, recordAccess } from "@/lib/privacy/access-log";
import { getPool } from "@/lib/server/db";
import { touchActivity } from "@/lib/sites/activity";
import { sessionCookieOptions } from "@/lib/supabase/cookie-options";

// Renova a sessão do Supabase antes de renderizar e faz o redirecionamento otimista
// para /entrar. A autorização de verdade acontece no servidor (getActor) e no banco (RLS).
// /inicio é a landing (servida em / para quem não entrou); /acesso, o aviso do acesso antecipado; /lp/, os arquivos da landing.
const PUBLIC = [/^\/entrar/, /^\/auth\//, /^\/legal(\/|$)/, /^\/inicio$/, /^\/acesso$/, /^\/lp\//];

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;

  // Supabase redireciona para a Site URL com ?code= quando o redirect pedido não está na allowlist.
  const code = request.nextUrl.searchParams.get("code");
  if (code && request.nextUrl.pathname === "/") {
    const to = request.nextUrl.clone();
    to.pathname = "/auth/callback";
    return NextResponse.redirect(to);
  }

  const supabase = createServerClient(url, key, {
    cookieOptions: sessionCookieOptions(),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet, headers) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  // Registro de acesso (R17, Marco Civil art. 15): só de quem está logado, depois da resposta.
  const subject = typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  const addr = subject ? clientAddress(request.headers) : null;
  if (subject && addr) event.waitUntil(recordAccess(getPool, subject, addr));
  // Último uso (site gratuito sem uso: aviso aos 6 dias, desativação 3 dias depois).
  if (subject) event.waitUntil(touchActivity(getPool, subject));
  // Backoffice (D30): para quem não é operador a área não existe, com status 404 de verdade
  // (a página faz a mesma verificação; aqui evita o 200 do streaming).
  if (/^\/operacao(\/|$)/.test(path)) {
    if (!subject || !(await isOperator(getPool(), subject).catch(() => false))) {
      return new NextResponse("Não encontrado.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }
  }
  // Visitante sem sessão em /: a landing, no mesmo endereço (a URL continua /).
  if (!data?.claims && path === "/") {
    const to = request.nextUrl.clone();
    to.pathname = "/inicio";
    return NextResponse.rewrite(to);
  }
  // Acesso antecipado: logado, mas fora da lista. A trava de verdade é o getActor; aqui só a navegação.
  if (data?.claims && accessFor(typeof data.claims.email === "string" ? data.claims.email : null) !== "liberado"
    && !path.startsWith("/api/") && !PUBLIC.some((p) => p.test(path))) {
    const to = request.nextUrl.clone();
    to.pathname = "/acesso";
    to.search = "";
    return NextResponse.redirect(to);
  }
  if (!data?.claims && !path.startsWith("/api/") && !PUBLIC.some((p) => p.test(path))) {
    const to = request.nextUrl.clone();
    to.pathname = "/entrar";
    to.search = "";
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2)$).*)"],
};
