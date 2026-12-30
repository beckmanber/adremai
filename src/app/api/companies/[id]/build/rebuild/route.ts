import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { rebuild } from "@/lib/build/service";
import { driveBuildAfterResponse } from "@/lib/server/dispatch";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const POST = route({ name: "build.rebuild", schema: z.object({ confirm: z.literal(true) }), mutation: true, limit: 10, daily: 30 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await rebuild(getPool(), actor, scope);
  driveBuildAfterResponse(scope, r.runId);
  return ok(r, 202);
});
