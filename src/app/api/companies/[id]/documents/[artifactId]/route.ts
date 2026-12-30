import { loadDocument } from "@/lib/app/documents";
import { resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Documento da empresa para o leitor do workspace. Só JSON, sem PDF nem download (D40): os documentos
// são lidos dentro do Adremai. Só leitura, RLS do usuário.
export const GET = route({ name: "company.document", limit: 60 }, async ({ actor, params, req }) => {
  const format = new URL(req.url).searchParams.get("format") ?? "json";
  if (format !== "json") return ok({ error: "formato_invalido" }, 400);
  await resolveCompany(getPool(), actor, params.id);
  const doc = await loadDocument(getPool(), actor, params.id, params.artifactId);
  if (!doc) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  return new Response(JSON.stringify(doc), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});
