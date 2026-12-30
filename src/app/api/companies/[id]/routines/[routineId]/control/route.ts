import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { assertClientRoutine, controlRoutine } from "@/lib/routines/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const POST = route({ name: "routines.control", schema: z.object({ action: z.enum(["pause", "resume", "cancel"]) }), mutation: true, limit: 30 },
  async ({ actor, body, params }) => {
    const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
    await assertClientRoutine(getPool(), scope, params.routineId);
    return ok(await controlRoutine(getPool(), actor, scope, params.routineId, body.action));
  });
