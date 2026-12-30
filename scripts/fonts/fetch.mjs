// Baixa uma vez as fontes permitidas (licença SIL OFL) para assets/fonts/, de onde o pacote do site
// copia só as duas famílias da marca (D41). Os sites servem as fontes por conta própria: nenhum
// visitante é exposto a servidor de terceiros. Fonte: Fontsource 5.3.0 no jsDelivr (versão fixada).
// Uso: node scripts/fonts/fetch.mjs   (rede só aqui, no desenvolvimento; o resultado é versionado)
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const VERSION = "5.3.0";
const ROOT = join(import.meta.dirname, "..", "..", "assets", "fonts");
// Mesma lista de src/lib/agents/creation/brand.ts (FONTS); o teste confere que coincidem.
const FAMILIES = [
  "Inter", "Manrope", "Space Grotesk", "IBM Plex Sans", "DM Sans", "Sora", "Outfit", "Plus Jakarta Sans", "Work Sans", "Figtree",
  "Archivo", "Rubik", "IBM Plex Serif", "Source Serif 4", "Fraunces", "Lora", "DM Serif Display", "Playfair Display", "JetBrains Mono", "IBM Plex Mono",
];
const slug = (n) => n.toLowerCase().replace(/\s+/g, "-");

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) return null;
  return Buffer.from(await r.arrayBuffer());
}

const manifest = { source: `Fontsource ${VERSION} (cdn.jsdelivr.net)`, retrievedAt: new Date().toISOString(), families: {} };
for (const name of FAMILIES) {
  const s = slug(name);
  const dir = join(ROOT, s);
  mkdirSync(dir, { recursive: true });
  const files = [];
  const variable = await get(`https://cdn.jsdelivr.net/npm/@fontsource-variable/${s}@${VERSION}/files/${s}-latin-wght-normal.woff2`);
  if (variable) {
    writeFileSync(join(dir, "latin-wght-normal.woff2"), variable);
    files.push({ file: "latin-wght-normal.woff2", weight: "100 900", style: "normal", sha256: createHash("sha256").update(variable).digest("hex"), bytes: variable.length });
  } else {
    for (const w of [400, 700]) {
      const b = await get(`https://cdn.jsdelivr.net/npm/@fontsource/${s}@${VERSION}/files/${s}-latin-${w}-normal.woff2`);
      if (!b) continue;
      writeFileSync(join(dir, `latin-${w}-normal.woff2`), b);
      files.push({ file: `latin-${w}-normal.woff2`, weight: String(w), style: "normal", sha256: createHash("sha256").update(b).digest("hex"), bytes: b.length });
    }
  }
  const pkg = variable ? `@fontsource-variable/${s}` : `@fontsource/${s}`;
  const license = await get(`https://cdn.jsdelivr.net/npm/${pkg}@${VERSION}/LICENSE`);
  if (license) writeFileSync(join(dir, "OFL.txt"), license);
  if (!files.length || !license) throw new Error(`falhou: ${name} (${files.length} arquivo(s), licença ${license ? "ok" : "ausente"})`);
  manifest.families[name] = { dir: s, files, license: "OFL.txt", package: `${pkg}@${VERSION}` };
  console.log(`${name}: ${files.map((f) => `${f.file} ${Math.round(f.bytes / 1024)} KB`).join(", ")}`);
}
writeFileSync(join(ROOT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
