import { resolveCompany } from "@/lib/app/service";
import { previewHealth } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Disponibilidade da prévia, verificada no destino na hora do pedido (D37).
export const GET = route({ name: "build.preview_health", limit: 30 }, async ({ actor, params }) => {
  const s = await resolveCompany(getPool(), actor, params.id);
  return ok(await previewHealth(getPool(), s, params.previewId));
});
