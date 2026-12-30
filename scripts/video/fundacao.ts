// Fundação do gerador de vídeos (Plano 1) de ponta a ponta, com serviços REAIS: render do Exemplo escrito à mão na
// E2B (sem rede), QA, Storage privado (bucket estudio-videos) e peça no Estúdio de uma empresa FICTÍCIA de teste.
// GASTA créditos E2B e grava no banco/Storage apontados pelo .env.local: só com E2B_LIVE=1 e autorização do fundador.
// Uso: E2B_LIVE=1 node --env-file=.env.local node_modules/.bin/jiti scripts/video/fundacao.ts <tenant_id> <company_id>
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MarcaRead } from "../../src/lib/agents/creation/contracts/marca";
import { E2BSandboxProvider } from "../../src/lib/build/sandbox";
import { supabaseMediaStore } from "../../src/lib/content/storage";
import { getPool } from "../../src/lib/server/db";
import { videoBrandFrom } from "../../src/lib/video/brand";
import { runFoundation } from "../../src/lib/video/foundation-run";
import { brandFonts } from "../../src/lib/video/render-package";
import { pgVideoStore, VIDEO_BUCKET } from "../../src/lib/video/store";
import raw from "../../tests/fixtures/video/marca-ficticia.json";

const [tenantId, companyId] = process.argv.slice(2);
const template = process.env.ADREMAI_E2B_VIDEO_TEMPLATE;
if (process.env.E2B_LIVE !== "1" || !template) {
  console.error("Bloqueado: exige E2B_LIVE=1 (autorização de gasto) e ADREMAI_E2B_VIDEO_TEMPLATE.");
  process.exit(1);
}
if (!tenantId || !companyId) {
  console.error("Uso: ... scripts/video/fundacao.ts <tenant_id> <company_id> (empresa fictícia de teste)");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "video-fundacao-"));
const wav = join(dir, "tom.wav");
// Tom de teste a −14 LUFS (o Plano 2 troca por narração e trilha).
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=24", "-af", "volume=7.8dB", wav]);
const brand = videoBrandFrom(MarcaRead.parse(raw), { nome: "Fluxa", siteUrl: "https://fluxa.adremai.site" });
const pool = getPool();
try {
  const r = await runFoundation(
    { sandbox: new E2BSandboxProvider(template), media: supabaseMediaStore(process.env, VIDEO_BUCKET), db: pgVideoStore(pool) },
    { tenantId, companyId, request: "Fundação: vídeo de exemplo (Fluxa, fictícia)", brand,
      composition: readFileSync(join(process.cwd(), "videos/src/marca/Exemplo.tsx"), "utf8"),
      timeline: { duration: 24, words: [], audio: "audio.wav" }, audio: readFileSync(wav), fonts: brandFonts(brand), images: [] },
  );
  // Só o relatório: nunca valores de ambiente.
  console.log(JSON.stringify({ jobId: r.jobId, status: r.status, pieceId: r.pieceId, qa: r.qa && { passed: r.qa.passed, gates: r.qa.gates, metrics: r.qa.metrics } }, null, 2));
} finally {
  await pool.end();
}
