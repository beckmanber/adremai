import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fontManifest, FONTS_DIR } from "../design/fonts";
import type { VideoBrand } from "./brand";
import { checkComposition } from "./composition-check";

// Pacote que vai para a sandbox de render (design de 11/12/2026). A composição gerada só entra se passar na
// checagem estática; entry e script de render são FIXOS (escritos aqui, nunca pelo modelo). Tudo que o vídeo
// precisa vai junto (fontes, imagens, áudio), porque a sandbox não tem rede.

export const KIT_DIR = join(process.cwd(), "videos", "src", "marca", "kit");
export const FPS = 30;
export const MAX_SECONDS = 40;

export type PackageFont = { family: string; file: string; weight: string; style: string; data: Buffer };
export type RenderPackageInput = {
  composition: string;
  brand: VideoBrand;
  timeline: { duration: number; words: { text: string; at: number; end: number }[]; audio: string | null };
  audio: Buffer | null;
  fonts: PackageFont[];
  images: { file: string; data: Buffer }[];
};
export type RenderFiles = Record<string, string | Buffer>;

const SAFE_NAME = /^[a-z0-9][a-z0-9._-]{0,80}$/i;

/** Arquivos das duas fontes da marca, do acervo versionado (assets/fonts), com nomes únicos no pacote. */
export function brandFonts(b: VideoBrand, dir = FONTS_DIR): PackageFont[] {
  const out: PackageFont[] = [];
  for (const family of [...new Set([b.fonteTitulo, b.fonteTexto])]) {
    const f = fontManifest(dir).families[family];
    if (!f) throw new Error(`fonte sem arquivo: ${family}`);
    for (const x of f.files) out.push({ family, file: `${f.dir}-${x.file}`, weight: x.weight, style: x.style, data: readFileSync(join(dir, f.dir, x.file)) });
  }
  return out;
}

const ENTRY = `import { Audio, Composition, registerRoot, staticFile } from "remotion";
import type { VideoProps } from "./kit";
import { Video } from "./Video";

const WithAudio = (props: VideoProps) => (
  <>
    <Video {...props} />
    {props.timeline.audio ? <Audio src={staticFile(props.timeline.audio)} /> : null}
  </>
);

const Root = () => (
  <Composition id="Video" component={WithAudio} width={1080} height={1920} fps={${FPS}} durationInFrames={1}
    calculateMetadata={({ props }: { props: VideoProps }) => ({ durationInFrames: Math.max(1, Math.round(props.timeline.duration * ${FPS})) })} />
);
registerRoot(Root);
`;

const RENDER = `import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";

const inputProps = JSON.parse(readFileSync("props.json", "utf8"));
const serveUrl = await bundle({ entryPoint: resolve("entry.tsx"), publicDir: resolve("public") });
const composition = await selectComposition({ serveUrl, id: "Video", inputProps });
const qa = [];
await renderMedia({
  composition, serveUrl, inputProps, codec: "h264", outputLocation: "out.mp4", concurrency: 2,
  onBrowserLog: (l) => { if (l.text.startsWith("__VIDEO_QA__")) { try { qa.push(JSON.parse(l.text.slice(12))); } catch {} } },
});
writeFileSync("qa.json", JSON.stringify(qa));
`;

export function buildRenderPackage(i: RenderPackageInput, kitDir = KIT_DIR): RenderFiles {
  const d = i.timeline.duration;
  if (!(Number.isFinite(d) && d > 0 && d <= MAX_SECONDS)) throw new Error(`duração da timeline fora de 0–${MAX_SECONDS} s: ${d}`);
  const check = checkComposition(i.composition);
  if (!check.ok) throw new Error(`composição reprovada: ${check.violations.map((v) => `${v.rule} (linha ${v.line}): ${v.detail}`).join("; ")}`);
  for (const n of [...i.images.map((x) => x.file), ...i.fonts.map((x) => x.file)]) if (!SAFE_NAME.test(n)) throw new Error(`nome de arquivo inválido: ${n}`);
  const files: RenderFiles = { "Video.tsx": i.composition, "entry.tsx": ENTRY, "render.mjs": RENDER };
  for (const f of readdirSync(kitDir)) if (/\.(ts|tsx)$/.test(f)) files[`kit/${f}`] = readFileSync(join(kitDir, f), "utf8");
  for (const f of i.fonts) files[`public/fonts/${f.file}`] = f.data;
  for (const im of i.images) files[`public/img/${im.file}`] = im.data;
  const timeline = { ...i.timeline, audio: i.audio ? "audio.wav" : null };
  if (i.audio) files["public/audio.wav"] = i.audio;
  files["props.json"] = JSON.stringify({ brand: i.brand, timeline, fonts: i.fonts.map((f) => ({ family: f.family, file: f.file, weight: f.weight, style: f.style })), images: i.images.map((x) => x.file) });
  return files;
}
