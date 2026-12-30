import { z } from "zod";
import { authorizeStart, resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

const Authorize = z.object({ delegate: z.boolean(), autoBuild: z.boolean().optional(), confirm: z.literal(true) });

export const POST = route({ name: "company.mandate", schema: Authorize, mutation: true, limit: 10 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await authorizeStart(getPool(), actor, scope, { delegate: body.delegate, autoBuild: body.autoBuild ?? false });
  driveAfterResponse(scope);
  return ok(r, r.created ? 201 : 200);
});
