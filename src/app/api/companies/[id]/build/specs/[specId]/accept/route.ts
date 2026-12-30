import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { acceptAndBuild } from "@/lib/build/service";
import { driveBuildAfterResponse } from "@/lib/server/dispatch";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Teto em micros de USD. Zero = só execução simulada (a sandbox real exige reserva > 0).
const Body = z.object({ acknowledgeGaps: z.boolean(), capMicros: z.number().int().min(0).max(10_000_000).default(0), confirm: z.literal(true) });

export const POST = route({ name: "build.accept", schema: Body, mutation: true, limit: 10, daily: 30 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await acceptAndBuild(getPool(), actor, scope, params.specId, body.acknowledgeGaps, BigInt(body.capMicros));
  driveBuildAfterResponse(scope, r.runId);
  return ok(r, 202);
});
