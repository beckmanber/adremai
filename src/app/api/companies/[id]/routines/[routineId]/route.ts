import { resolveCompany } from "@/lib/app/service";
import { assertClientRoutine, RoutinePatch, updateRoutine } from "@/lib/routines/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const PATCH = route({ name: "routines.update", schema: RoutinePatch, mutation: true, limit: 30 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  await assertClientRoutine(getPool(), scope, params.routineId);
  return ok(await updateRoutine(getPool(), actor, scope, params.routineId, body));
});
