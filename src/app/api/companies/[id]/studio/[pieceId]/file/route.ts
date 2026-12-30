import { resolveCompany } from "@/lib/app/service";
import { MAX_PIECE_BYTES, pieceFile, StudioUpload, uploadPiece } from "@/lib/studio/pieces";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Arquivo de uma peça do Estúdio. Envio (titular): base64 em JSON, tipo conferido pelos bytes no servidor.
// Leitura (membros): inline, sem execução (CSP sandbox, nosniff), sem cache compartilhado.
export const GET = route({ name: "studio.file", limit: 120 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  const f = await pieceFile(getPool(), actor, scope, params.pieceId);
  if (!f) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Length": String(f.data.length),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
});

export const POST = route({ name: "studio.upload", schema: StudioUpload, mutation: true, limit: 10, daily: 60, maxBytes: Math.ceil(MAX_PIECE_BYTES / 3) * 4 + 256 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await uploadPiece(getPool(), actor, scope, params.pieceId, body.data));
});
