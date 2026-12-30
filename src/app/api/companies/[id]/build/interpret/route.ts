import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { requestInterpretation } from "@/lib/build/service";
import { driveBuildAfterResponse } from "@/lib/server/dispatch";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

const Body = z.object({ description: z.string().trim().min(20, "Descreva o site ou software com pelo menos 20 caracteres.").max(4000) });

export const POST = route({ name: "build.interpret", schema: Body, mutation: true, limit: 10, daily: 30 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner", "member"]);
  const r = await requestInterpretation(getPool(), actor, scope, body.description);
  driveBuildAfterResponse(scope, r.runId);
  return ok(r, 202);
});
