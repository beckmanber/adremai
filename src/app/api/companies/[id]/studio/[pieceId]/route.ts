import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { deletePiece } from "@/lib/studio/pieces";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Apagar uma peça do Estúdio (titular). A peça é conferida contra tenant e empresa no banco.
export const POST = route({ name: "studio.delete", schema: z.object({ action: z.literal("apagar") }), mutation: true, limit: 20 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await deletePiece(getPool(), actor, scope, params.pieceId));
});
