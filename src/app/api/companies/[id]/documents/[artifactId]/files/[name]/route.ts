import { brandFiles } from "@/lib/agents/creation/files";
import { MarcaRead } from "@/lib/agents/creation/contracts/marca";
import { loadDocument } from "@/lib/app/documents";
import { resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Arquivos da identidade visual (símbolo SVG, tokens CSS, guia JSON), gerados do conteúdo aceito da
// entrega "marca" a cada pedido. Sempre como anexo, sem execução: o SVG já foi reescrito pelo analisador.
export const GET = route({ name: "company.brand_file", limit: 60, textParams: { name: /^(simbolo\.svg|tokens\.css|marca\.json)$/ } }, async ({ actor, params }) => {
  await resolveCompany(getPool(), actor, params.id);
  const doc = await loadDocument(getPool(), actor, params.id, params.artifactId);
  const saida = (doc?.content as { saida?: unknown } | null)?.saida;
  const parsed = doc?.kind === "marca" ? MarcaRead.safeParse(saida) : null;
  if (!doc || !parsed?.success) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  const file = brandFiles(parsed.data, doc.companyName).find((f) => f.name === params.name);
  if (!file) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  return new Response(file.body, {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename="${doc.companyName.normalize("NFD").replace(/[^\w-]+/g, "-").toLowerCase() || "marca"}-${file.name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});
