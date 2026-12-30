import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { requestPublish } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const POST = route({ name: "build.request-publish", schema: z.object({ confirm: z.literal(true) }), mutation: true, limit: 10 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await requestPublish(getPool(), actor, scope, params.releaseId));
});
