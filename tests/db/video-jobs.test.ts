import { describe, expect, it } from "vitest";
import { pgVideoStore, videoObjectPath } from "@/lib/video/store";
import { useTestDb } from "../support/db";
import { createTenant, pgError } from "../support/fixtures";

// Gerador de vídeos (Plano 1): pedido de vídeo, etapas, artefatos e peça pronta no Estúdio. Só o servidor escreve.
describe("video_jobs", () => {
  const db = useTestDb();
  const sha = "a".repeat(64);

  it("cria o pedido, avança e termina com uma peça pronta no Estúdio (idempotente)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Fluxa");
    const s = pgVideoStore(db.pool);
    const job = await s.createJob({ tenantId: t.tenantId, companyId: t.companyId, origin: "pedido", originRef: null, request: "Vídeo de lançamento" });
    await s.advance(job, "render", 1, null);
    await s.recordArtifact(job, 1, "qa", { passed: true });
    const early = videoObjectPath(t.tenantId, t.companyId, job, "mp4");
    expect((await pgError(s.finish(job, { storagePath: early, sha256: sha, seconds: 24.5, coverPath: null }))).message).toContain("video_job_not_delivering");
    await s.advance(job, "entrega", 1, null);
    const path = videoObjectPath(t.tenantId, t.companyId, job, "mp4");
    const piece = await s.finish(job, { storagePath: path, sha256: sha, seconds: 24.5, coverPath: videoObjectPath(t.tenantId, t.companyId, job, "jpg") });
    expect(await s.finish(job, { storagePath: path, sha256: sha, seconds: 24.5, coverPath: null })).toBe(piece);
    const p = (await db.pool.query("select * from public.studio_pieces where id = $1", [piece])).rows[0];
    expect(p).toMatchObject({ status: "pronta", format: "video", mime: "video/mp4", storage_path: path, sha256: sha, video_job_id: job });
    expect(Number(p.seconds)).toBe(24.5);
    expect((await db.pool.query("select stage from public.video_jobs where id = $1", [job])).rows[0].stage).toBe("pronto");
  });

  it("não volta de pronto nem de falhou", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Volta");
    const s = pgVideoStore(db.pool);
    const job = await s.createJob({ tenantId: t.tenantId, companyId: t.companyId, origin: "tarefa", originRef: null, request: "x" });
    await s.advance(job, "falhou", 1, "timeout");
    expect((await pgError(s.advance(job, "render", 2, null))).message).toContain("video_job_closed");
    expect((await db.pool.query("select failure from public.video_jobs where id = $1", [job])).rows[0].failure).toBe("timeout");
  });

  it("empresa de outra conta é recusada; RLS isola leitura; usuário não executa nem lê artefatos", async () => {
    const a = await createTenant(db.pool, () => db.createUser(), "Dona");
    const b = await createTenant(db.pool, () => db.createUser(), "Outra");
    const s = pgVideoStore(db.pool);
    expect((await pgError(s.createJob({ tenantId: b.tenantId, companyId: a.companyId, origin: "pedido", originRef: null, request: "x" }))).message).toContain("company_not_found");
    const job = await s.createJob({ tenantId: a.tenantId, companyId: a.companyId, origin: "rotina", originRef: null, request: "x" });
    await s.recordArtifact(job, 1, "roteiro", { falas: [] });
    expect(await db.asUser(b.owner, async (c) => (await c.query("select id from public.video_jobs")).rows)).toEqual([]);
    expect(await db.asUser(a.owner, async (c) => (await c.query("select id from public.video_jobs")).rows)).toEqual([{ id: job }]);
    expect((await pgError(db.asUser(a.owner, (c) => c.query("select * from app_private.video_artifacts")))).message).toMatch(/permission denied/);
    expect((await pgError(db.asUser(a.owner, (c) => c.query("select public.create_video_job($1, $2, 'pedido', null, 'x')", [a.tenantId, a.companyId]))))
      .message).toMatch(/permission denied/);
    expect((await pgError(db.asUser(a.owner, (c) => c.query("update public.video_jobs set stage = 'pronto'"))))).toBeTruthy();
  });

  it("cliente não lê o diagnóstico interno nem o custo (D37); caminhos presos ao pedido", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Interno");
    const s = pgVideoStore(db.pool);
    const job = await s.createJob({ tenantId: t.tenantId, companyId: t.companyId, origin: "pedido", originRef: null, request: "x" });
    expect(await db.asUser(t.owner, async (c) => (await c.query("select id, stage from public.video_jobs")).rows)).toEqual([{ id: job, stage: "contexto" }]);
    expect((await pgError(db.asUser(t.owner, (c) => c.query("select failure from public.video_jobs")))).message).toMatch(/permission denied/);
    expect((await pgError(db.asUser(t.owner, (c) => c.query("select cost_micros from public.video_jobs")))).message).toMatch(/permission denied/);
    await s.advance(job, "entrega", 1, null);
    const other = await s.createJob({ tenantId: t.tenantId, companyId: t.companyId, origin: "pedido", originRef: null, request: "y" });
    expect((await pgError(s.finish(job, { storagePath: videoObjectPath(t.tenantId, t.companyId, other, "mp4"), sha256: sha, seconds: 5, coverPath: null })))
      .message).toContain("video_path_mismatch");
    expect((await pgError(s.finish(job, { storagePath: videoObjectPath(t.tenantId, t.companyId, job, "mp4"), sha256: sha, seconds: 5,
      coverPath: videoObjectPath(t.tenantId, t.companyId, other, "jpg") }))).message).toContain("video_path_mismatch");
  });

  it("caminho do objeto por conta, empresa e pedido", () => {
    expect(videoObjectPath("t", "c", "j", "mp4")).toBe("t/c/j.mp4");
  });
});
