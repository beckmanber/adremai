import { resolveCompany } from "@/lib/app/service";
import { beginPiece, listPieces, StudioCreate } from "@/lib/studio/pieces";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Estúdio: galeria da empresa (qualquer membro) e início de uma peça (titular). O arquivo vai em /[pieceId]/file.
export const GET = route({ name: "studio.list" }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  return ok({ pieces: await listPieces(getPool(), actor, scope) });
});

export const POST = route({ name: "studio.create", schema: StudioCreate, mutation: true, limit: 10, daily: 60 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await beginPiece(getPool(), actor, scope, body));
});
