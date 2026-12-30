// Copia os arquivos visuais da landing (landing/dist) para public/lp, de onde o app serve a página inicial
// para quem ainda não entrou (rota /inicio, servida em /). O texto da página vive em src/lib/landing/page.ts.
// Uso: node scripts/landing-sync.mjs (rodar depois de mudar estilos ou imagens em landing/dist).
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const src = "landing/dist";
const out = "public/lp";
mkdirSync(join(out, "fonts"), { recursive: true });
for (const f of ["brand.css", "edition.css", "grain.png", "disco.png", "arco.png", "sol.png", "marca.png", "symbol.svg", "logo.png"]) {
  cpSync(join(src, f), join(out, f));
}
cpSync(join(src, "fonts"), join(out, "fonts"), { recursive: true });
// O relógio carrega imagens por caminho relativo à página; no app a página fica em /, então os caminhos vão para /lp/.
const motion = readFileSync(join(src, "motion.js"), "utf8").replace("sun.src='disco.png';grain.src='grain.png'", "sun.src='/lp/disco.png';grain.src='/lp/grain.png'");
if (!motion.includes("/lp/disco.png")) throw new Error("motion.js mudou: ajuste o caminho das imagens em scripts/landing-sync.mjs");
writeFileSync(join(out, "motion.js"), motion);
console.log("landing copiada para public/lp");
