import { resolveCompany } from "@/lib/app/service";
import { previewSetupLink } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Caminho de configuração do painel do app na prévia (só o titular; o token fica no servidor).
export const GET = route({ name: "build.preview.setup", limit: 10 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await previewSetupLink(getPool(), actor, scope, params.previewId));
});
