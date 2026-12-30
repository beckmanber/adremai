import { resolveCompany } from "@/lib/app/service";
import { exportBuildFiles } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Exportação do código e do manifesto de uma versão (JSON, nunca executado pela plataforma).
export const GET = route({ name: "build.files", limit: 30 }, async ({ actor, params }) => {
  await resolveCompany(getPool(), actor, params.id);
  const out = await exportBuildFiles(getPool(), actor, params.id, params.buildId);
  if (!out) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  return new Response(JSON.stringify(out, null, 2), { headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `attachment; filename="codigo-v${out.build.version}-${String(out.build.commit_sha ?? "sem-commit").slice(0, 12)}.json"`,
  } });
});
