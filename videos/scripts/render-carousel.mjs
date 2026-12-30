// Renderiza um carrossel (Still "Carrossel") em JPEGs 1080×1350.
// Uso: node videos/scripts/render-carousel.mjs <roteiro.json com {slides, legenda, capa?}> <pasta de saída>
// Kit v3: `capa` (1–7) é a única gravura, na tela 1; sem ela, a 7 (Rampa Papel).
// Sem argumentos: o carrossel padrão da composição.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderStill, selectComposition, ensureBrowser } from "@remotion/renderer";
const serveUrl = process.cwd() + "/videos/build";
const [file, outArg] = process.argv.slice(2);
const doc = file ? JSON.parse(readFileSync(file, "utf8")) : null;
const out = outArg ?? process.cwd() + "/videos/out/instagram/carrossel-o-que-e-o-adremai";
mkdirSync(out, { recursive: true });
await ensureBrowser();
const base = await selectComposition({ serveUrl, id: "Carrossel", inputProps: doc ? { slides: doc.slides, index: 0, handle: "@adremai", capa: doc.capa ?? 7 } : {} });
const slides = doc?.slides ?? base.props.slides;
for (let i = 0; i < slides.length; i++) {
  const inputProps = { ...base.props, slides, index: i };
  const composition = await selectComposition({ serveUrl, id: "Carrossel", inputProps });
  await renderStill({ composition, serveUrl, output: `${out}/slide-${i + 1}.jpg`, inputProps, imageFormat: "jpeg", jpegQuality: 92 });
  console.log("slide", i + 1);
}
if (doc?.legenda) writeFileSync(`${out}/legenda.txt`, doc.legenda);
