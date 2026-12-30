import type pg from "pg";
import { callFn } from "../server/db";

// Pedidos de vídeo no banco (migração 049). Só o servidor/worker chama: funções security definer com service_role.

export const VIDEO_BUCKET = "estudio-videos";
export type VideoOrigin = "pedido" | "tarefa" | "rotina";
export type VideoStage = "contexto" | "roteiro" | "audio" | "composicao" | "render" | "qa" | "entrega" | "falhou" | "pausado";
export type VideoArtifactKind = "roteiro" | "timeline" | "composicao" | "qa";
export type FinishVideo = { storagePath: string; sha256: string; seconds: number; coverPath: string | null; bytes?: number | null };

export interface VideoStore {
  createJob(i: { tenantId: string; companyId: string; origin: VideoOrigin; originRef: string | null; request: string }): Promise<string>;
  advance(jobId: string, stage: VideoStage, attempt: number, failure: string | null): Promise<void>;
  recordArtifact(jobId: string, attempt: number, kind: VideoArtifactKind, body: unknown): Promise<void>;
  /** Cria a peça pronta do Estúdio; idempotente por pedido. Devolve o id da peça. */
  finish(jobId: string, f: FinishVideo): Promise<string>;
}

/** Objeto no bucket: <conta>/<empresa>/<pedido>.<ext>. */
export const videoObjectPath = (tenantId: string, companyId: string, jobId: string, ext: "mp4" | "jpg") => `${tenantId}/${companyId}/${jobId}.${ext}`;

export function pgVideoStore(pool: pg.Pool): VideoStore {
  return {
    createJob: (i) => callFn<string>(pool, "create_video_job", [i.tenantId, i.companyId, i.origin, i.originRef, i.request]),
    advance: async (jobId, stage, attempt, failure) => { await callFn(pool, "advance_video_job", [jobId, stage, attempt, failure]); },
    recordArtifact: async (jobId, attempt, kind, body) => { await callFn(pool, "record_video_artifact", [jobId, attempt, kind, JSON.stringify(body)]); },
    finish: (jobId, f) => callFn<string>(pool, "finish_video_job", [jobId, f.storagePath, f.sha256, f.seconds, f.coverPath, f.bytes ?? null]),
  };
}

/** Implementação em memória, para testes do fluxo sem banco. */
export function memoryVideoStore() {
  const jobs = new Map<string, { input: Parameters<VideoStore["createJob"]>[0]; stage: string; attempt: number; failure: string | null; piece: string | null }>();
  const artifacts: { jobId: string; attempt: number; kind: VideoArtifactKind; body: unknown }[] = [];
  let n = 0;
  const store: VideoStore = {
    async createJob(input) { const id = `job-${++n}`; jobs.set(id, { input, stage: "contexto", attempt: 0, failure: null, piece: null }); return id; },
    async advance(jobId, stage, attempt, failure) {
      const j = jobs.get(jobId);
      if (!j) throw new Error("video_job_not_found");
      if (j.stage === "pronto" || j.stage === "falhou") throw new Error("video_job_closed");
      Object.assign(j, { stage, attempt, failure: stage === "falhou" || stage === "pausado" ? failure : null });
    },
    async recordArtifact(jobId, attempt, kind, body) { artifacts.push({ jobId, attempt, kind, body }); },
    async finish(jobId) {
      const j = jobs.get(jobId);
      if (!j) throw new Error("video_job_not_found");
      if (j.piece) return j.piece;
      if (j.stage !== "entrega" && j.stage !== "pausado") throw new Error("video_job_not_delivering");
      j.piece = `piece-${jobId}`;
      j.stage = "pronto";
      return j.piece;
    },
  };
  return { store, jobs, artifacts };
}
