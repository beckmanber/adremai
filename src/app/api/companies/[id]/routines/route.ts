import { resolveCompany } from "@/lib/app/service";
import { AppError } from "@/lib/app/errors";
import { clientRoutinesView, createRoutine, isInternalRoutine, loadRoutinesState, RoutineInput } from "@/lib/routines/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const GET = route({ name: "routines.state" }, async ({ actor, params }) => {
  await resolveCompany(getPool(), actor, params.id);
  return ok(clientRoutinesView(await loadRoutinesState(getPool(), actor, params.id)));
});

export const POST = route({ name: "routines.create", schema: RoutineInput, mutation: true, limit: 20, daily: 50 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  if (isInternalRoutine(body.kind)) {
    throw new AppError(403, "rotina_interna", "O monitoramento de normas e políticas é feito pela operação do Adremai, não é uma rotina da sua empresa.");
  }
  return ok(await createRoutine(getPool(), actor, scope, body), 201);
});
