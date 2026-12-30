import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { unpublish } from "@/lib/build/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Tirar o site do ar (marco C). Só o titular; a confirmação explícita vem da tela.
export const POST = route({ name: "build.unpublish", schema: z.object({ confirm: z.literal(true) }), mutation: true, limit: 10 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await unpublish(getPool(), actor, scope));
});
