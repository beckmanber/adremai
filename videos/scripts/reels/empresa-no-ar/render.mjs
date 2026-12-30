// Render do Reel "Em 20 minutos, a empresa no ar": MP4 1080×1920, H.264, 30 fps, AAC; e a capa tipográfica (JPEG).
// Antes: node videos/scripts/reels/empresa-no-ar/audio.mjs && npm run video:bundle
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
const serveUrl = process.cwd() + "/videos/build";
const out = process.cwd() + "/videos/out/instagram/reel-2026-12-08-empresa-no-ar";
const comp = await selectComposition({ serveUrl, id: "ReelEmpresaNoAr", inputProps: {} });
let last = -1;
await renderMedia({
  composition: comp, serveUrl, codec: "h264", crf: 17, pixelFormat: "yuv420p", audioCodec: "aac", audioBitrate: "192k",
  outputLocation: `${out}/reel.mp4`, concurrency: 6,
  onProgress: ({ progress }) => { const p = Math.floor(progress * 10); if (p !== last) { last = p; console.log(`${p * 10}%`); } },
});
const capa = await selectComposition({ serveUrl, id: "ReelEmpresaNoArCapa", inputProps: {} });
await renderStill({ composition: capa, serveUrl, output: `${out}/capa.jpg`, imageFormat: "jpeg", jpegQuality: 94 });
console.log("pronto:", out);
