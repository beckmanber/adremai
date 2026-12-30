import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { SandboxProvider } from "../build/sandbox";
import type { MediaStore } from "../content/storage";
import { brandHash, type VideoBrand } from "./brand";
import { qaVideo, type VideoQaReport } from "./qa";
import { buildRenderPackage, type PackageFont, type RenderPackageInput } from "./render-package";
import { renderInSandbox } from "./sandbox-render";
import { videoObjectPath, type VideoStore } from "./store";

// Fundação ponta a ponta (Plano 1): composição já escrita → pacote checado → render na E2B → QA determinístico →
// Storage privado + peça pronta. Sem QA aprovado, nada sobe e o pedido falha com o motivo. Os Planos 2 e 3
// colocam roteiro, áudio, diretor, crítico, retentativas e gatilhos em volta deste núcleo.

const run = promisify(execFile);
export const RENDER_TIMEOUT_MS = 15 * 60 * 1000;

export type FoundationInput = {
  tenantId: string;
  companyId: string;
  request: string;
  brand: VideoBrand;
  composition: string;
  timeline: RenderPackageInput["timeline"];
  audio: Buffer | null;
  fonts: PackageFont[];
  images: { file: string; data: Buffer }[];
};
export type FoundationResult = { jobId: string; status: "pronto" | "falhou" | "pausado"; qa: VideoQaReport | null; pieceId: string | null };

export async function runFoundation(deps: { sandbox: SandboxProvider; media: MediaStore; db: VideoStore }, input: FoundationInput): Promise<FoundationResult> {
  const { db } = deps;
  const jobId = await db.createJob({ tenantId: input.tenantId, companyId: input.companyId, origin: "pedido", originRef: null, request: input.request });
  const attempt = 1;
  const fail = async (reason: string, qa: VideoQaReport | null = null): Promise<FoundationResult> => {
    await db.advance(jobId, "falhou", attempt, reason.slice(0, 500));
    return { jobId, status: "falhou", qa, pieceId: null };
  };

  await db.advance(jobId, "composicao", attempt, null);
  let files;
  try {
    files = buildRenderPackage({ composition: input.composition, brand: input.brand, timeline: input.timeline, audio: input.audio, fonts: input.fonts, images: input.images });
  } catch (e) {
    await db.recordArtifact(jobId, attempt, "composicao", { brandHash: brandHash(input.brand), aprovada: false, erro: String((e as Error).message).slice(0, 2000) });
    return fail(`composicao_reprovada: ${String((e as Error).message).slice(0, 400)}`);
  }
  await db.recordArtifact(jobId, attempt, "composicao", { brandHash: brandHash(input.brand), aprovada: true,
    sha256: createHash("sha256").update(input.composition).digest("hex") });

  await db.advance(jobId, "render", attempt, null);
  let r;
  try {
    r = await renderInSandbox(deps.sandbox, files, { tenantId: input.tenantId, runId: jobId, timeoutMs: RENDER_TIMEOUT_MS });
  } catch (e) {
    return fail(`render_erro: ${String((e as Error).message).slice(0, 300)}`);
  }
  if (!r.ok) return fail(r.reason);

  await db.advance(jobId, "qa", attempt, null);
  const dir = await mkdtemp(join(tmpdir(), "video-"));
  try {
    const mp4Path = join(dir, "video.mp4");
    await writeFile(mp4Path, r.mp4);
    let qa: VideoQaReport;
    try {
      qa = await qaVideo(mp4Path, r.overflow, input.timeline.duration);
    } catch (e) {
      return fail(`qa_erro: ${String((e as Error).message).slice(0, 300)}`);
    }
    await db.recordArtifact(jobId, attempt, "qa", qa);
    if (!qa.passed) return fail(`qa_reprovado: ${qa.gates.filter((g) => !g.passed).map((g) => g.id).join(", ")}`, qa);

    await db.advance(jobId, "entrega", attempt, null);
    try {
      // Capa provisória: quadro do vídeo (o kit fará a capa composta no Plano 2).
      const coverPath = join(dir, "capa.jpg");
      await run("ffmpeg", ["-loglevel", "error", "-y", "-ss", String(Math.min(1.5, qa.metrics.seconds / 2)), "-i", mp4Path, "-frames:v", "1", "-q:v", "3", coverPath]);
      const objMp4 = videoObjectPath(input.tenantId, input.companyId, jobId, "mp4");
      const objJpg = videoObjectPath(input.tenantId, input.companyId, jobId, "jpg");
      await deps.media.ensureBucket();
      await deps.media.upload(objMp4, mp4Path, "video/mp4");
      await deps.media.upload(objJpg, coverPath, "image/jpeg");
      const pieceId = await db.finish(jobId, { storagePath: objMp4, coverPath: objJpg, sha256: createHash("sha256").update(r.mp4).digest("hex"),
        seconds: Math.round(qa.metrics.seconds * 100) / 100, bytes: r.mp4.length });
      return { jobId, status: "pronto", qa, pieceId };
    } catch (e) {
      // Vídeo aprovado, entrega falhou (Storage ou banco): pausa com o motivo para retomar, sem perder o QA. Upload é upsert (idempotente).
      await db.advance(jobId, "pausado", attempt, `entrega_erro: ${String((e as Error).message).slice(0, 300)}`);
      return { jobId, status: "pausado", qa, pieceId: null };
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
