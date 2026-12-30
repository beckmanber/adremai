// Render do teste de editorial cinético: MP4 1080×1920, H.264, 30 fps, AAC; e a capa tipográfica (JPEG).
// Antes: node videos/scripts/teste-editorial-cinetico/audio.mjs && npm run video:bundle
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
const serveUrl = process.cwd() + "/videos/build";
const out = process.cwd() + "/videos/out/instagram/teste-editorial-cinetico-o-que-e-o-adremai";
const comp = await selectComposition({ serveUrl, id: "TesteEditorialCinetico", inputProps: {} });
let last = -1;
await renderMedia({
  composition: comp, serveUrl, codec: "h264", crf: 17, pixelFormat: "yuv420p", audioCodec: "aac", audioBitrate: "192k",
  outputLocation: `${out}/reel.mp4`, concurrency: 6,
  onProgress: ({ progress }) => { const p = Math.floor(progress * 10); if (p !== last) { last = p; console.log(`${p * 10}%`); } },
});
const capa = await selectComposition({ serveUrl, id: "TesteEditorialCineticoCapa", inputProps: {} });
await renderStill({ composition: capa, serveUrl, output: `${out}/capa.jpg`, imageFormat: "jpeg", jpegQuality: 94 });
console.log("pronto:", out);
