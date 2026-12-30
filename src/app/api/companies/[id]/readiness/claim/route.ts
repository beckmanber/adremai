import { z } from "zod";
import { claimReadiness, resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

const Claim = z.object({ gate: z.enum(["pronto_para_revisao", "pronto_para_lancar", "publicado_e_validado"]) });

export const POST = route({ name: "company.readiness.claim", schema: Claim, mutation: true, limit: 20 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await claimReadiness(getPool(), actor, scope, body.gate));
});
