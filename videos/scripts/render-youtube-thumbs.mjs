// Renderiza as capas dos vídeos do YouTube: thumbnail 2560×1440 (JPG, desenho 1280×720 em escala 2; fundador, 30/11:
// 720 é só o mínimo do YouTube) e capa do Instagram 1080×1920 (JPG). Confere o limite de 2 MB do YouTube.
// Uso (na raiz): node videos/scripts/render-youtube-thumbs.mjs [vídeo...]   → videos/out/capas/
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";

const ALL = ["teaser", "dores", "escala", "funil", "tempo", "teaser2", "anuncios", "apresentacao"];
const videos = process.argv.slice(2).length ? process.argv.slice(2) : ALL.slice(0, 4);
const root = process.cwd();
const out = path.join(root, "videos/out/capas");
mkdirSync(out, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.join(root, "videos/src/index.ts"), publicDir: path.join(root, "videos/public") });
for (const video of videos) {
  for (const [id, name] of [["YoutubeThumb", "youtube"], ["InstagramCover", "instagram"]]) {
    const inputProps = { video };
    const composition = await selectComposition({ serveUrl, id, inputProps });
    const output = path.join(out, `${video}-${name}.jpg`);
    await renderStill({ serveUrl, composition, inputProps, output, imageFormat: "jpeg", jpegQuality: 92, scale: name === "youtube" ? 2 : 1 });
    const kb = Math.round(statSync(output).size / 1024);
    if (name === "youtube" && kb > 2000) throw new Error(`${output} passou de 2 MB (${kb} KB)`);
    console.log(output, `${kb} KB`);
  }
}
