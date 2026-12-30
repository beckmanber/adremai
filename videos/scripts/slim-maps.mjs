// Depois do `remotion bundle`: troca os source maps (≈20 MB) por mapas mínimos válidos.
// O render precisa que os arquivos existam (ele os abre para rastrear erros), mas não do conteúdo;
// sem isso o pacote do worker não sobe pela conexão lenta até o S3 da Trigger.dev (D42, 05/11/2026).
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dirname, "..", "build");
const stub = JSON.stringify({ version: 3, sources: [], names: [], mappings: "" });
let n = 0;
for (const f of readdirSync(dir)) if (f.endsWith(".map")) { writeFileSync(join(dir, f), stub); n++; }
console.log(`${n} mapas reduzidos`);
