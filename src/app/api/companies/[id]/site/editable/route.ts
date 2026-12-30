import { resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";
import { editablePreview } from "@/lib/site/editable-preview";

// Prévia editável do site (fundador, 27/11/2026): a mesma página do site, montada pelo template T1 no
// domínio do painel para o titular editar os textos clicando neles. Sem script (CSP e sandbox), sem rede
// (tudo embutido), só para a moldura do próprio painel.
export const GET = route({ name: "site.editable", limit: 30 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const p = await editablePreview(getPool(), scope);
  if ("unavailable" in p) return ok({ error: "indisponivel", message: p.unavailable }, 409);
  return new Response(p.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      // Só a mesma origem (o painel edita o DOM); nada de formulário, rede ou moldura de fora. Nenhum script roda:
      // script-src 'none' barra todos (inclusive atributos on*). O sandbox inclui allow-scripts só porque o Safari
      // (WebKit) não entrega ao painel os eventos de um documento com scripts desligados (clique e foco na página
      // editável ficavam mudos, visto em 27/11/2026); quem impede execução de fato é o CSP.
      "Content-Security-Policy": "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'; sandbox allow-same-origin allow-scripts",
    },
  });
});
