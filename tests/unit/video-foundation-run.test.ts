import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { MarcaRead } from "@/lib/agents/creation/contracts/marca";
import { SimulatedSandboxProvider } from "@/lib/build/sandbox";
import type { MediaStore } from "@/lib/content/storage";
import { videoBrandFrom } from "@/lib/video/brand";
import { runFoundation, type FoundationInput } from "@/lib/video/foundation-run";
import { brandFonts } from "@/lib/video/render-package";
import { memoryVideoStore, videoObjectPath } from "@/lib/video/store";
import raw from "../fixtures/video/marca-ficticia.json";

let HAS_FFMPEG = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { HAS_FFMPEG = false; }
let dir = "";
const mp4 = (name: string, seconds: number) => {
  const out = join(dir, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc2=size=1080x1920:rate=30:duration=${seconds}`, "-f", "lavfi", "-i",
    `sine=frequency=440:duration=${seconds}`, "-af", "volume=7.8dB", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-shortest", out]);
  return readFileSync(out);
};
const memoryMedia = () => {
  const objects = new Map<string, { bytes: number; contentType: string }>();
  const media: MediaStore = {
    async ensureBucket() {},
    async upload(path, file, contentType) { objects.set(path, { bytes: readFileSync(file).length, contentType }); },
    async signedUrl() { throw new Error("não usado"); },
  };
  return { media, objects };
};
const brand = videoBrandFrom(MarcaRead.parse(structuredClone(raw)), { nome: "Fluxa", siteUrl: "https://fluxa.adremai.site" });
const input = (): FoundationInput => ({
  tenantId: "11111111-1111-1111-1111-111111111111", companyId: "22222222-2222-2222-2222-222222222222", request: "Vídeo de exemplo da fundação",
  brand, composition: readFileSync(join(process.cwd(), "videos/src/marca/Exemplo.tsx"), "utf8"),
  timeline: { duration: 5, words: [], audio: "audio.wav" }, audio: Buffer.from("RIFF"), fonts: brandFonts(brand), images: [],
});
const sandbox = (out: Buffer | null, exitCode = 0) => new SimulatedSandboxProvider([{ match: /render\.mjs/, results: [{ exitCode }] }],
  out ? { "/app/job/out.mp4": out, "/app/job/qa.json": Buffer.from("[]") } : {});

describe.skipIf(!HAS_FFMPEG)("runFoundation", () => {
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "video-run-")); });

  it("aprovado no QA: sobe MP4 e capa ao Storage e cria a peça", async () => {
    const db = memoryVideoStore();
    const m = memoryMedia();
    const r = await runFoundation({ sandbox: sandbox(mp4("ok.mp4", 5)), media: m.media, db: db.store }, input());
    expect(r.status).toBe("pronto");
    expect(r.pieceId).toBe(`piece-${r.jobId}`);
    expect(r.qa?.passed).toBe(true);
    const i = input();
    expect(m.objects.get(videoObjectPath(i.tenantId, i.companyId, r.jobId, "mp4"))?.contentType).toBe("video/mp4");
    expect(m.objects.get(videoObjectPath(i.tenantId, i.companyId, r.jobId, "jpg"))?.contentType).toBe("image/jpeg");
    expect(db.artifacts.map((a) => a.kind)).toEqual(["composicao", "qa"]);
  }, 120_000);

  it("reprovado no QA (41 s): falhou, nada no Storage, relatório gravado", async () => {
    const db = memoryVideoStore();
    const m = memoryMedia();
    const r = await runFoundation({ sandbox: sandbox(mp4("longo.mp4", 41)), media: m.media, db: db.store }, input());
    expect(r).toMatchObject({ status: "falhou", pieceId: null });
    expect(m.objects.size).toBe(0);
    expect(db.jobs.get(r.jobId)).toMatchObject({ stage: "falhou" });
    expect(db.jobs.get(r.jobId)?.failure).toContain("duracao");
    expect(db.artifacts.find((a) => a.kind === "qa")).toBeTruthy();
  }, 180_000);

  it("Storage falha depois do QA: pedido pausado com motivo, sem peça", async () => {
    const db = memoryVideoStore();
    const media: MediaStore = { async ensureBucket() {}, async upload() { throw new Error("storage fora"); }, async signedUrl() { return ""; } };
    const r = await runFoundation({ sandbox: sandbox(mp4("ok3.mp4", 5)), media, db: db.store }, input());
    expect(r.pieceId).toBeNull();
    expect(db.jobs.get(r.jobId)).toMatchObject({ stage: "pausado" });
    expect(db.jobs.get(r.jobId)?.failure).toContain("entrega_erro");
  }, 120_000);

  it("MP4 corrompido (QA não consegue ler): falhou com qa_erro, sem ficar preso em qa", async () => {
    const db = memoryVideoStore();
    const r = await runFoundation({ sandbox: sandbox(Buffer.from("isto não é um mp4")), media: memoryMedia().media, db: db.store }, input());
    expect(r.status).toBe("falhou");
    expect(db.jobs.get(r.jobId)?.failure).toContain("qa_erro");
  }, 60_000);

  it("render com tempo esgotado: falhou com motivo timeout", async () => {
    const db = memoryVideoStore();
    const m = memoryMedia();
    const r = await runFoundation({ sandbox: sandbox(null, 124), media: m.media, db: db.store }, input());
    expect(r).toMatchObject({ status: "falhou", qa: null, pieceId: null });
    expect(db.jobs.get(r.jobId)?.failure).toBe("timeout");
    expect(m.objects.size).toBe(0);
  });

  it("sandbox indisponível (erro ao criar): falhou com motivo, sem ficar preso em render", async () => {
    const db = memoryVideoStore();
    const broken = { kind: "e2b" as const, create: async () => { throw new Error("E2B fora do ar"); }, killById: async () => {} };
    const r = await runFoundation({ sandbox: broken, media: memoryMedia().media, db: db.store }, input());
    expect(r.status).toBe("falhou");
    expect(db.jobs.get(r.jobId)?.failure).toContain("render_erro");
  });

  it("composição reprovada na checagem: falhou antes da sandbox", async () => {
    const db = memoryVideoStore();
    const sb = sandbox(null);
    const r = await runFoundation({ sandbox: sb, media: memoryMedia().media, db: db.store },
      { ...input(), composition: 'export const Video = () => <div style={{ color: "red" }} />;' });
    expect(r.status).toBe("falhou");
    expect(db.jobs.get(r.jobId)?.failure).toContain("composicao_reprovada");
    expect(sb.log.some((l) => l.event === "create")).toBe(false);
  });
});
