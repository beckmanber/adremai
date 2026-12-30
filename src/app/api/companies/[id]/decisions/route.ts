import { z } from "zod";
import { recordDecision, resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

const Decision = z.object({
  topic: z.enum(["ideia", "publico", "oferta", "nome", "direcao_visual", "voz"]),
  value: z.string().trim().min(1, "Informe a decisão.").max(2000),
  rationale: z.string().trim().max(4000).optional(),
});

export const POST = route({ name: "company.decision", schema: Decision, mutation: true, limit: 20, daily: 200 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await recordDecision(getPool(), actor, scope, body.topic, body.value, body.rationale || null);
  if (!r.unchanged) driveAfterResponse(scope);
  return ok(r, 201);
});
