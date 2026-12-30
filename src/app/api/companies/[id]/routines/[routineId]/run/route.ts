import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { assertClientRoutine, runRoutineNow } from "@/lib/routines/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";
import { driveRoutineAfterResponse } from "@/lib/server/dispatch";

export const POST = route({ name: "routines.run", schema: z.object({ confirm: z.literal(true) }), mutation: true, limit: 10, daily: 50 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  await assertClientRoutine(getPool(), scope, params.routineId);
  const r = await runRoutineNow(getPool(), actor, scope, params.routineId);
  if (r.status === "enfileirada" && r.run_id) driveRoutineAfterResponse(scope.tenantId, r.run_id);
  return ok(r, r.status === "enfileirada" ? 202 : 200);
});
