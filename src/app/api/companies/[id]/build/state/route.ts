import { resolveCompany } from "@/lib/app/service";
import { loadBuildState } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const GET = route({ name: "build.state" }, async ({ actor, params }) => {
  await resolveCompany(getPool(), actor, params.id);
  return ok(await loadBuildState(getPool(), actor, params.id));
});
