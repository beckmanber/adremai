// Procura segredos no bundle enviado ao navegador (.next/static): valores reais do
// ambiente (sem imprimi-los) e padrões de chave. Rodar depois de `npm run build`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const secrets = Object.entries(process.env)
  .filter(([k, v]) => v && v.length >= 12 && !k.startsWith("NEXT_PUBLIC_") && /(SECRET|DATABASE_URL|API_KEY|TOKEN|PASSWORD)/.test(k));
try {
  const pw = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).password;
  if (pw) secrets.push(["DATABASE_PASSWORD", decodeURIComponent(pw)]);
} catch {}

// Padrões de chave; o supabase-js contém o literal "sb_secret_" para validar prefixos.
const PATTERNS = [/sb_secret_[A-Za-z0-9_-]{10,}/, /postgres(ql)?:\/\/[^"'\s]+:[^"'\s]+@/, /e2b_[a-z0-9]{20,}/i, /tr_(dev|prod)_[A-Za-z0-9]{10,}/, /sk-(ant-)?[A-Za-z0-9_-]{20,}/];

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
})(".next/static");

const hits = [];
for (const f of files) {
  const t = readFileSync(f, "utf8");
  for (const [k, v] of secrets) if (t.includes(v)) hits.push(`${k} em ${f}`);
  for (const re of PATTERNS) if (re.test(t)) hits.push(`padrão ${re.source} em ${f}`);
}
console.log(`arquivos verificados: ${files.length}; valores de ambiente verificados: ${secrets.map(([k]) => k).join(", ") || "nenhum"}`);
if (hits.length) {
  console.error(`SEGREDO NO BUNDLE: ${hits.join("; ")}`);
  process.exit(1);
}
console.log("nenhum segredo no bundle do navegador");
