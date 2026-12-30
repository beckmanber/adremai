import { describe, expect, it } from "vitest";
import { beginPiece, deletePiece, listPieces, pieceFile, sniffMime, uploadPiece } from "@/lib/studio/pieces";
import { useTestDb } from "../support/db";
import { createTenant, pgError, type Tenant } from "../support/fixtures";

// Estúdio: peças por empresa, tipo conferido pelos bytes, só o titular cria, isolamento entre contas e cascata.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 2)]);

describe("Estúdio", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const scope = (t: Tenant, role = "owner") => ({ tenantId: t.tenantId, companyId: t.companyId, role });

  it("tipo pelos bytes, não pelo que o navegador diz", () => {
    expect(sniffMime(PNG)).toBe("image/png");
    expect(sniffMime(WEBM)).toBe("video/webm");
    expect(sniffMime(Buffer.from("<svg onload=alert(1)>"))).toBeNull();
  });

  it("cria, processa, guarda e serve; arquivo de outro tipo é recusado", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Estudio");
    const { id } = await beginPiece(db.pool, actor(t.owner), scope(t), { format: "imagem", title: "Conheça a Estudio", direction: "automatica" });
    expect((await listPieces(db.pool, actor(t.owner), scope(t)))[0]).toMatchObject({ id, status: "processando" });
    await uploadPiece(db.pool, actor(t.owner), scope(t), id, PNG.toString("base64"));
    expect((await listPieces(db.pool, actor(t.owner), scope(t)))[0]).toMatchObject({ id, status: "pronta", mime: "image/png", bytes: PNG.length });
    expect((await pieceFile(db.pool, actor(t.owner), scope(t), id))?.data.equals(PNG)).toBe(true);

    const v = await beginPiece(db.pool, actor(t.owner), scope(t), { format: "imagem", title: "Vídeo disfarçado", direction: "descrita" });
    await expect(uploadPiece(db.pool, actor(t.owner), scope(t), v.id, WEBM.toString("base64"))).rejects.toThrow("studio_type_mismatch");
    const html = await beginPiece(db.pool, actor(t.owner), scope(t), { format: "video", title: "HTML", direction: "descrita" });
    await expect(uploadPiece(db.pool, actor(t.owner), scope(t), html.id, Buffer.from("<html>").toString("base64"))).rejects.toMatchObject({ code: "arquivo_invalido" });
    expect((await listPieces(db.pool, actor(t.owner), scope(t))).find((p) => p.id === html.id)?.status).toBe("falhou");
  });

  it("só o titular cria; outra conta não lê nem apaga; RLS isola a galeria", async () => {
    const a = await createTenant(db.pool, () => db.createUser(), "Dona Estudio");
    const b = await createTenant(db.pool, () => db.createUser(), "Outra Estudio");
    await expect(beginPiece(db.pool, actor(a.owner), scope(a, "member"), { format: "video", title: "x", direction: "automatica" })).rejects.toMatchObject({ code: "somente_owner" });
    const { id } = await beginPiece(db.pool, actor(a.owner), scope(a), { format: "video", title: "Por dentro", direction: "automatica" });
    await uploadPiece(db.pool, actor(a.owner), scope(a), id, WEBM.toString("base64"));
    expect((await pgError(db.pool.query("select * from public.studio_file($1, $2, $3, $4)", [b.owner, a.tenantId, a.companyId, id]))).message).toContain("forbidden");
    expect(await pieceFile(db.pool, actor(b.owner), { tenantId: b.tenantId, companyId: b.companyId, role: "owner" }, id)).toBeNull();
    expect((await deletePiece(db.pool, actor(b.owner), { tenantId: b.tenantId, companyId: b.companyId, role: "owner" }, id)).deleted).toBe(false);
    expect(await db.asUser(b.owner, async (c) => (await c.query("select id from public.studio_pieces")).rows)).toEqual([]);
    expect(await db.asUser(a.owner, async (c) => (await c.query("select id from public.studio_pieces")).rows)).toEqual([{ id }]);
    expect((await pgError(db.asUser(a.owner, (c) => c.query("select * from app_private.studio_files")))).message).toMatch(/permission denied/);
    await deletePiece(db.pool, actor(a.owner), scope(a), id);
    expect((await db.pool.query("select 1 from app_private.studio_files where piece_id = $1", [id])).rowCount).toBe(0);
  });

  it("teto de 40 peças por empresa", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Cheia");
    for (let i = 0; i < 40; i++) await beginPiece(db.pool, actor(t.owner), scope(t), { format: "imagem", title: `P${i}`, direction: "automatica" });
    await expect(beginPiece(db.pool, actor(t.owner), scope(t), { format: "imagem", title: "P41", direction: "automatica" })).rejects.toThrow("studio_full");
  });
});
