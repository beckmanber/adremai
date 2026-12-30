import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { decideApproval } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const POST = route({ name: "build.decide", schema: z.object({ decision: z.enum(["approved", "rejected"]) }), mutation: true, limit: 10 },
  async ({ actor, body, params }) => {
    const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
    return ok(await decideApproval(getPool(), actor, scope, params.approvalId, body.decision));
  });
