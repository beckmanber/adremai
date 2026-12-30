import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FONTS } from "../agents/creation/brand";

// Fontes da marca empacotadas no site (D41): woff2 latin + licença OFL, de assets/fonts/ (baixadas
// por scripts/fonts/fetch.mjs, versionadas com hash). Só servidor: lê arquivos do repositório.

export const FONTS_DIR = join(process.cwd(), "assets", "fonts");

type Manifest = { families: Record<string, { dir: string; license: string; files: { file: string; weight: string; style: string; sha256: string }[] }> };

let cached: Manifest | null = null;
export function fontManifest(dir = FONTS_DIR): Manifest {
  if (!cached || dir !== FONTS_DIR) cached = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8")) as Manifest;
  return cached;
}

export type FontAsset = { id: string; family: string; weight: string; style: string; b64: string };

/** Arquivos da família para o pacote (base64) e a licença; família fora da lista é recusada. */
export function fontAssets(family: string, dir = FONTS_DIR): { files: FontAsset[]; license: string } {
  if (!FONTS[family]) throw new Error(`fonte não permitida: ${family}`);
  const f = fontManifest(dir).families[family];
  if (!f) throw new Error(`fonte sem arquivo: ${family}`);
  return {
    files: f.files.map((x) => ({ id: `font-${f.dir}-${x.file.replace(/\.woff2$/, "")}`, family, weight: x.weight, style: x.style,
      b64: readFileSync(join(dir, f.dir, x.file)).toString("base64") })),
    license: readFileSync(join(dir, f.dir, f.license), "utf8"),
  };
}
