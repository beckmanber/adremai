// Uso (na raiz): node videos/scripts/youtube-review/stills.mjs <composição> <outdir> <segundos...>
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import path from "node:path";
import { mkdirSync } from "node:fs";
const [id, out, ...secs] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const root = process.cwd();
const serveUrl = await bundle({ entryPoint: path.join(root, "videos/src/index.ts"), publicDir: path.join(root, "videos/public") });
const inputProps = { withAudio: false, captions: process.env.CAPTIONS === "1" };
const composition = await selectComposition({ serveUrl, id, inputProps });
for (const s of secs) {
  const frame = Math.round(Number(s) * 30);
  await renderStill({ serveUrl, composition, frame, inputProps, output: path.join(out, `f${String(frame).padStart(5, "0")}.png`) });
}
console.log("ok", secs.length);
