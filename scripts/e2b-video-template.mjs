// Constrói o template E2B "adremai-video-render" do gerador de vídeos (design de 11/12/2026):
// Node 22, Chrome Headless Shell do Remotion e suas bibliotecas, ffmpeg e o Remotion 4.0.540 pré-instalado em /app.
// O render roda SEM rede (allowOut vazio), então tudo precisa estar no template. Versões iguais às do package.json.
// GASTA créditos E2B: só roda com E2B_LIVE=1 e autorização do fundador.
// Uso: E2B_LIVE=1 node --env-file-if-exists=.env.local scripts/e2b-video-template.mjs
import { defaultBuildLogger, Template } from "e2b";

if (process.env.E2B_LIVE !== "1") {
  console.error("Bloqueado: defina E2B_LIVE=1 somente com autorização de gasto (ver docs/STATUS.md).");
  process.exit(1);
}
const REMOTION = "4.0.540";
// Mesma lista do trigger.config.ts (remotion.dev/docs/miscellaneous/linux-dependencies).
const LIBS = ["libnss3", "libdbus-1-3", "libatk1.0-0", "libasound2", "libxrandr2", "libxkbcommon-dev", "libxfixes3", "libxcomposite1",
  "libxdamage1", "libgbm-dev", "libcups2", "libcairo2", "libpango-1.0-0", "libatk-bridge2.0-0", "ffmpeg"];
const template = Template()
  .fromNodeImage("22")
  .runCmd(`apt-get update && apt-get install -y --no-install-recommends ${LIBS.join(" ")} && rm -rf /var/lib/apt/lists/*`, { user: "root" })
  .runCmd("mkdir -p /app/job && chown -R user:user /app", { user: "root" })
  .setWorkdir("/app")
  .runCmd(`npm init -y >/dev/null && npm install --no-audit --no-fund react@19.3.0 react-dom@19.3.0 remotion@${REMOTION} @remotion/bundler@${REMOTION} @remotion/renderer@${REMOTION}`)
  // Baixa o Chrome Headless Shell agora: no render não há rede.
  .runCmd(`node -e "require('@remotion/renderer').ensureBrowser().then(()=>console.log('chrome ok'))"`);
const info = await Template.build(template, { alias: "adremai-video-render", cpuCount: 4, memoryMB: 8192, onBuildLogs: defaultBuildLogger() });
console.log(JSON.stringify({ alias: "adremai-video-render", info }));
