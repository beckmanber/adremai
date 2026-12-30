import { landingHtml } from "@/lib/landing/page";

// Landing para quem não entrou. O proxy reescreve / para cá; documento próprio (sem o layout do painel),
// com os cabeçalhos de segurança do next.config. Sem dado de usuário: igual para todos.

export function GET() {
  return new Response(landingHtml(), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
