import { resolveCompany } from "@/lib/app/service";
import { previewTicket } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const GET = route({ name: "build.preview.ticket", limit: 30 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  return ok(await previewTicket(getPool(), actor, scope, params.previewId));
});
