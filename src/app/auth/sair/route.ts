import { NextResponse, type NextRequest } from "next/server";
import { sameOrigin } from "@/lib/server/http";
import { supabaseServer } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new NextResponse("Requisição recusada.", { status: 403 });
  await (await supabaseServer()).auth.signOut();
  const to = request.nextUrl.clone();
  to.pathname = "/entrar";
  to.search = "";
  return NextResponse.redirect(to, { status: 303 });
}
