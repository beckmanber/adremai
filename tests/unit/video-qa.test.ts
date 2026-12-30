import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { qaVideo } from "@/lib/video/qa";

// MP4s minúsculos gerados com ffmpeg (lavfi). Seno de 440 Hz: +7,8 dB → −14 LUFS; +15,8 dB → −6 LUFS.
let HAS_FFMPEG = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { HAS_FFMPEG = false; }
let dir = "";

function make(name: string, o: { seconds?: number; size?: string; fps?: number; video?: string; gainDb?: number | null } = {}): string {
  const { seconds = 5, size = "1080x1920", fps = 30, gainDb = 7.8 } = o;
  const video = o.video ?? `testsrc2=size=${size}:rate=${fps}:duration=${seconds}`;
  const out = join(dir, name);
  const args = ["-loglevel", "error", "-y", "-f", "lavfi", "-i", video];
  if (gainDb !== null) args.push("-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-af", `volume=${gainDb}dB`);
  args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-r", String(fps), "-shortest", out);
  execFileSync("ffmpeg", args);
  return out;
}
const failed = (r: Awaited<ReturnType<typeof qaVideo>>) => r.gates.filter((g) => !g.passed).map((g) => g.id);

describe.skipIf(!HAS_FFMPEG)("qaVideo", () => {
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "video-qa-")); });

  it("vídeo em movimento, 1080×1920, 30 fps, −14 LUFS: aprovado", async () => {
    const r = await qaVideo(make("ok.mp4"), [], 5);
    expect(failed(r)).toEqual([]);
    expect(r.passed).toBe(true);
    expect(r.metrics.width).toBe(1080);
    expect(r.metrics.lufs).toBeCloseTo(-14, 0);
  }, 60_000);

  it("41 s → duracao", async () => {
    expect(failed(await qaVideo(make("longo.mp4", { seconds: 41, size: "270x480" }), [], 41))).toContain("duracao");
  }, 120_000);

  it("720×1280 → formato", async () => {
    expect(failed(await qaVideo(make("pequeno.mp4", { size: "720x1280" }), [], 5))).toContain("formato");
  }, 60_000);

  it("cor sólida por 3 s → parado", async () => {
    const r = await qaVideo(make("parado.mp4", { seconds: 3, video: "color=c=0x336699:size=1080x1920:rate=30:duration=3" }), [], 3);
    expect(failed(r)).toContain("parado");
    expect(r.metrics.longestStaticSeconds).toBeGreaterThan(1.5);
  }, 60_000);

  it("preto por 1 s → preto", async () => {
    const v = "testsrc2=size=1080x1920:rate=30:duration=4,drawbox=enable='between(t,1,2.2)':color=black:t=fill";
    expect(failed(await qaVideo(make("preto.mp4", { seconds: 4, video: v }), [], 4))).toContain("preto");
  }, 60_000);

  it("sem áudio → audio_presente", async () => {
    expect(failed(await qaVideo(make("mudo.mp4", { gainDb: null }), [], 5))).toContain("audio_presente");
  }, 60_000);

  it("−6 LUFS → volume", async () => {
    expect(failed(await qaVideo(make("alto.mp4", { gainDb: 15.8 }), [], 5))).toContain("volume");
  }, 60_000);

  it("fundo escuro de marca com elementos em movimento não é 'preto'", async () => {
    const v = "color=c=0x0f1414:size=1080x1920:rate=30:duration=5,drawbox=x='mod(t*300,900)':y=800:w=120:h=120:color=0xEEF2F1:t=fill";
    const r = await qaVideo(make("escuro.mp4", { video: v }), [], 5);
    expect(failed(r)).not.toContain("preto");
  }, 60_000);

  it("vídeo de 1 s → duracao (mínimo 5 s)", async () => {
    expect(failed(await qaVideo(make("curto.mp4", { seconds: 1 }), [], 1))).toContain("duracao");
  }, 60_000);

  it("render truncado (timeline de 24 s, vídeo de 5 s) → duracao", async () => {
    expect(failed(await qaVideo(make("truncado.mp4"), [], 24))).toContain("duracao");
  }, 60_000);

  it("texto estourado no relatório do kit → estouro_texto", async () => {
    expect(failed(await qaVideo(make("ok2.mp4"), [{ frame: 10, element: "legenda", overflowPx: 40 }], 5))).toEqual(["estouro_texto"]);
  }, 60_000);
});
