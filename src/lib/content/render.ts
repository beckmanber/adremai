import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { buildTimeline } from "./timeline";
import type { CarouselSlide } from "./carousel";
import type { ReelScript } from "./script";
import type { CoverTheme } from "./brand";

// Renderização do Reel e da capa com o Remotion, no worker (nunca numa requisição do site).
// `serveUrl` é o bundle das composições (`npm run video:bundle` no deploy) ou a pasta videos/ local.
// Importações dinâmicas: o renderizador (Chrome e binários nativos) só carrega onde é usado.

export type NarrationProps = {
  src: string;
  sceneSeconds: number[];
  segments: { start: number; end: number }[];
  cues: { scene: number; text: string; start: number; end: number }[];
  /** Início de cada palavra na fala da cena (sincronia do motion e da legenda). Ausente em itens antigos. */
  words?: { scene: number; text: string; at: number }[];
} | null;

export type RenderInput = {
  serveUrl: string;
  outDir: string;
  script: ReelScript;
  seed: string;
  narration: NarrationProps;
  /** Cor da capa no feed (rodízio pela data e pelo horário). Padrão: papel. */
  coverTheme?: CoverTheme;
  /** Rodízio dos visuais do cinético: o dia do post (`rotationOf`). Sem ele, a semente decide. */
  rotacao?: number;
  /** Amostras do desfoque de movimento são fixas na composição; aqui só concorrência e qualidade. */
  concurrency?: number | null;
  onProgress?: (p: number) => void;
};

export type RenderOutput = { videoPath: string; coverPath: string; expectedSeconds: number; renderSeconds: number };

/**
 * Rodízio dos visuais (fundador, 18/11/2026: "temos que variar diariamente"): dias desde 1970 da data do post.
 * Dias seguidos dão números seguidos, e cada tipo de cena com mais de um visual troca de visual a cada dia.
 */
export function rotationOf(date: string): number {
  const ms = Date.parse(`${date.slice(0, 10)}T12:00:00Z`);
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : 0;
}

export async function renderReel(input: RenderInput): Promise<RenderOutput> {
  const { ensureBrowser, renderMedia, renderStill, selectComposition } = await import("@remotion/renderer");
  await mkdir(input.outDir, { recursive: true });
  await ensureBrowser();
  const inputProps = { script: input.script, seed: input.seed, narration: input.narration, coverTheme: input.coverTheme ?? "entrega", ...(input.rotacao === undefined ? {} : { rotacao: input.rotacao }) };
  const started = Date.now();
  const composition = await selectComposition({ serveUrl: input.serveUrl, id: "ReelEditorial", inputProps });
  const videoPath = join(input.outDir, "reel.mp4");
  await renderMedia({
    composition, serveUrl: input.serveUrl, codec: "h264", outputLocation: videoPath, inputProps,
    audioCodec: "aac", pixelFormat: "yuv420p", crf: 18, concurrency: input.concurrency ?? null,
    onProgress: ({ progress }) => input.onProgress?.(progress),
  });
  const cover = await selectComposition({ serveUrl: input.serveUrl, id: "ReelCapa", inputProps });
  const coverPath = join(input.outDir, "capa.jpg");
  await renderStill({ composition: cover, serveUrl: input.serveUrl, output: coverPath, inputProps, imageFormat: "jpeg", jpegQuality: 92 });
  const expectedSeconds = buildTimeline(input.script, input.narration?.sceneSeconds, input.seed, input.narration?.words).frames / composition.fps;
  return { videoPath, coverPath, expectedSeconds, renderSeconds: (Date.now() - started) / 1000 };
}

/** `capa`: gravura editorial 1–7 da tela 1 (kit v3; rodízio `carouselCoverFor`). O miolo nunca leva gravura. */
export type CarouselRenderInput = { serveUrl: string; outDir: string; slides: CarouselSlide[]; handle?: string; capa?: number };

/** Carrossel 4:5 (Still "Carrossel"): um JPEG 1080×1350 por slide, na ordem. */
export async function renderCarousel(input: CarouselRenderInput): Promise<{ slidePaths: string[]; renderSeconds: number }> {
  const { ensureBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  await mkdir(input.outDir, { recursive: true });
  await ensureBrowser();
  const started = Date.now();
  const slidePaths: string[] = [];
  for (let i = 0; i < input.slides.length; i++) {
    const inputProps = { slides: input.slides, index: i, handle: input.handle ?? "@adremai", capa: input.capa ?? 7 };
    const composition = await selectComposition({ serveUrl: input.serveUrl, id: "Carrossel", inputProps });
    const output = join(input.outDir, `slide-${i + 1}.jpg`);
    await renderStill({ composition, serveUrl: input.serveUrl, output, inputProps, imageFormat: "jpeg", jpegQuality: 92 });
    slidePaths.push(output);
  }
  return { slidePaths, renderSeconds: (Date.now() - started) / 1000 };
}

export async function probeVideo(path: string) {
  const { getVideoMetadata } = await import("@remotion/renderer");
  const m = await getVideoMetadata(path);
  return { width: m.width, height: m.height, fps: m.fps, durationInSeconds: m.durationInSeconds, codec: m.codec, audioCodec: m.audioCodec, pixelFormat: m.pixelFormat };
}
