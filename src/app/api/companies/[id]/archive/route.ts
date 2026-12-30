import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { callFn, getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Arquivar tira a empresa do portfólio sem apagar nada (titular; reversível).
export const POST = route({ name: "company.archive", schema: z.object({ archived: z.boolean() }), mutation: true, limit: 20 }, async ({ actor, body, params }) => {
  const s = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  await callFn(getPool(), "set_company_archived", [actor.userId, s.tenantId, s.companyId, body.archived]);
  return ok({ archived: body.archived });
});
