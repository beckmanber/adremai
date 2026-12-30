import { z } from "zod";
import { controlCompany, resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

// Controle do trabalho da empresa: a tarefa afetada é resolvida no banco no momento do pedido.
const Control = z.object({ action: z.enum(["pause", "cancel", "resume"]) });

export const POST = route({ name: "company.control", schema: Control, mutation: true, limit: 30 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await controlCompany(getPool(), actor, scope, body.action);
  if (body.action !== "pause") driveAfterResponse(scope);
  return ok(r);
});
