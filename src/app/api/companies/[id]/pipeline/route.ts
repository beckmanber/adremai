import { randomUUID } from "node:crypto";
import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

// "Tentar de novo" após falha ou cancelamento: nova chave de idempotência, mesmas regras.
const Continue = z.object({ retry: z.literal(true) });

export const POST = route({ name: "company.pipeline", schema: Continue, mutation: true, limit: 10, daily: 50 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  driveAfterResponse(scope, { retryNonce: randomUUID() });
  return ok({ accepted: true }, 202);
});
