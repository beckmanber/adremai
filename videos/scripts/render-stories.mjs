// Renderiza os stories dos destaques (Still "Story", 1080×1920 JPEG) a partir de um JSON
// { destaques: [{ nome, capa, stories: [{ theme, frame }] }] }.
// Uso: node videos/scripts/render-stories.mjs videos/roteiros/stories-destaques-AAAA-MM-DD.json
// Saída: videos/out/stories/<arquivo>/<NN>-<destaque>-<k>.jpg e capa-<destaque>.jpg.
// Precisa do bundle atualizado (npm run video:bundle).
import { readFile, mkdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { ensureBrowser, renderStill, selectComposition } from "@remotion/renderer";

const file = process.argv[2];
if (!file) throw new Error("informe o JSON dos stories");
const spec = JSON.parse(await readFile(file, "utf8"));
const serveUrl = resolve("videos/build");
const outDir = resolve("videos/out/stories", basename(file, ".json"));
await mkdir(outDir, { recursive: true });
await ensureBrowser();

const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
async function still(inputProps, name) {
  const composition = await selectComposition({ serveUrl, id: "Story", inputProps });
  const output = join(outDir, name);
  await renderStill({ composition, serveUrl, output, inputProps, imageFormat: "jpeg", jpegQuality: 92 });
  console.log(output);
}

let n = 0;
for (const d of spec.destaques) {
  await still({ frame: d.capa.frame, theme: d.capa.theme }, `capa-${slug(d.nome)}.jpg`);
  let k = 0;
  for (const s of d.stories) {
    n++;
    k++;
    await still({ frame: s.frame, theme: s.theme, highlight: d.nome }, `${String(n).padStart(2, "0")}-${slug(d.nome)}-${k}.jpg`);
  }
}
