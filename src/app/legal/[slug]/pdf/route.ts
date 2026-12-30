import { renderPdf } from "@/lib/documents/pdf";
import { legalDoc, legalModel } from "@/lib/legal/documents";
import { legalEntity } from "@/lib/legal/entity";

// PDF público dos termos: mesmo modelo da página.
export async function GET(_req: Request, ctx: RouteContext<"/legal/[slug]/pdf">) {
  const d = legalDoc((await ctx.params).slug);
  if (!d) return new Response("Não encontrado.", { status: 404 });
  const m = legalModel(d, legalEntity());
  return new Response(new Uint8Array(await renderPdf(m)), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${m.fileBase}.pdf"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=300" },
  });
}
