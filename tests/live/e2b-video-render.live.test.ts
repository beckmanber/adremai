import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MarcaRead } from "@/lib/agents/creation/contracts/marca";
import { E2BSandboxProvider } from "@/lib/build/sandbox";
import { videoBrandFrom } from "@/lib/video/brand";
import { brandFonts, buildRenderPackage } from "@/lib/video/render-package";
import { renderInSandbox } from "@/lib/video/sandbox-render";
import raw from "../fixtures/video/marca-ficticia.json";

// Teste REAL e pago (créditos E2B): renderiza o Exemplo escrito à mão, com a marca fictícia Fluxa, dentro da
// E2B SEM rede. Só roda com E2B_LIVE=1 e ADREMAI_E2B_VIDEO_TEMPLATE (scripts/e2b-video-template.mjs).
// Custo máximo: timeout de 900 s × 4 vCPU (tarifa E2B vigente) — centavos de dólar.
const TEMPLATE = process.env.ADREMAI_E2B_VIDEO_TEMPLATE;
const LIVE = process.env.E2B_LIVE === "1" && !!TEMPLATE;

describe.skipIf(!LIVE)("E2B real: render do vídeo de exemplo", () => {
  it("gera MP4 1080×1920 sem rede e encerra a sandbox", async () => {
    const dir = mkdtempSync(join(tmpdir(), "video-live-"));
    const wav = join(dir, "tom.wav");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=24", "-af", "volume=7.8dB", wav]);
    const brand = videoBrandFrom(MarcaRead.parse(structuredClone(raw)), { nome: "Fluxa", siteUrl: "https://fluxa.adremai.site" });
    const files = buildRenderPackage({
      composition: readFileSync(join(process.cwd(), "videos/src/marca/Exemplo.tsx"), "utf8"), brand,
      timeline: { duration: 24, words: [], audio: "audio.wav" }, audio: readFileSync(wav), fonts: brandFonts(brand), images: [],
    });
    const r = await renderInSandbox(new E2BSandboxProvider(TEMPLATE), files, { tenantId: "live", runId: `video-live-${Date.now()}`, timeoutMs: 900_000 });
    process.stderr.write(`E2B_VIDEO_REPORT ${JSON.stringify(r.ok ? { ok: true, bytes: r.mp4.length, overflow: r.overflow, seconds: r.seconds } : r)}\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = join(dir, "out.mp4");
    writeFileSync(out, r.mp4);
    const probe = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", out]).toString().trim();
    expect(probe).toBe("1080,1920");
  }, 960_000);
});
