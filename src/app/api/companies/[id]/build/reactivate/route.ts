import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { reactivate } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Reativar o site tirado do ar por falta de uso (plano gratuito). Só o titular.
export const POST = route({ name: "build.reactivate", schema: z.object({ confirm: z.literal(true) }), mutation: true, limit: 10 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await reactivate(getPool(), actor, scope));
});
