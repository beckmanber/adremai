import type pg from "pg";
import { z } from "zod";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";

// Estúdio (redesign de 25/11/2026): peças de imagem e vídeo compostas no navegador, guardadas por empresa.
// O navegador declara o formato; o servidor confere pelos bytes (PNG, WebM, MP4) e pelo tamanho antes de guardar.

export const MAX_PIECE_BYTES = 4 * 1024 * 1024;
export type PieceFormat = "imagem" | "video";
export type StudioPiece = { id: string; format: PieceFormat; title: string; direction: "automatica" | "descrita";
  status: "processando" | "pronta" | "falhou"; mime: string | null; bytes: number | null; createdAt: string };

export const StudioCreate = z.object({
  format: z.enum(["imagem", "video"]),
  title: z.string().trim().min(1).max(250),
  direction: z.enum(["automatica", "descrita"]),
});

export const StudioUpload = z.object({ data: z.string().min(8).max(Math.ceil(MAX_PIECE_BYTES / 3) * 4 + 8) });

/** Tipo real pelos primeiros bytes. Null = não é um formato aceito. */
export function sniffMime(b: Buffer): "image/png" | "video/webm" | "video/mp4" | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 4 && b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video/webm";
  if (b.length >= 12 && b.subarray(4, 8).toString("latin1") === "ftyp") return "video/mp4";
  return null;
}

export async function listPieces(pool: pg.Pool, actor: Actor, s: Scope): Promise<StudioPiece[]> {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows } = await c.query(`select id, format, title, direction,
        case when status = 'processando' and created_at < now() - interval '10 minutes' then 'falhou' else status end as status,
        mime, bytes, created_at from public.studio_pieces where tenant_id = $1 and company_id = $2 order by created_at desc limit 80`, [s.tenantId, s.companyId]);
    return rows.map((r) => ({ id: r.id, format: r.format, title: r.title, direction: r.direction, status: r.status, mime: r.mime, bytes: r.bytes,
      createdAt: new Date(r.created_at).toISOString() }));
  });
}

export async function beginPiece(pool: pg.Pool, actor: Actor, s: Scope, input: z.infer<typeof StudioCreate>) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta cria peças no Estúdio.");
  return { id: await callFn<string>(pool, "begin_studio_piece", [actor.userId, s.tenantId, s.companyId, input.format, input.title, input.direction]) };
}

export async function uploadPiece(pool: pg.Pool, actor: Actor, s: Scope, pieceId: string, base64: string) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta cria peças no Estúdio.");
  const data = /^[A-Za-z0-9+/]+={0,2}$/.test(base64) ? Buffer.from(base64, "base64") : null;
  const mime = data && data.length <= MAX_PIECE_BYTES ? sniffMime(data) : null;
  if (!data || !mime) {
    await callFn(pool, "fail_studio_piece", [actor.userId, s.tenantId, s.companyId, pieceId]);
    throw new AppError(400, "arquivo_invalido", data && data.length > MAX_PIECE_BYTES ? "Arquivo grande demais (até 4 MB)." : "Arquivo recusado: só imagem PNG e vídeo WebM ou MP4.");
  }
  await callFn(pool, "finish_studio_piece", [actor.userId, s.tenantId, s.companyId, pieceId, mime, data]);
  return { status: "pronta" as const };
}

export async function deletePiece(pool: pg.Pool, actor: Actor, s: Scope, pieceId: string) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta apaga peças do Estúdio.");
  return { deleted: await callFn<boolean>(pool, "delete_studio_piece", [actor.userId, s.tenantId, s.companyId, pieceId]) };
}

export async function pieceFile(pool: pg.Pool, actor: Actor, s: Scope, pieceId: string): Promise<{ mime: string; data: Buffer } | null> {
  const { rows } = await pool.query("select mime, data from public.studio_file($1, $2, $3, $4)", [actor.userId, s.tenantId, s.companyId, pieceId]);
  return rows[0] ? { mime: rows[0].mime, data: rows[0].data } : null;
}
