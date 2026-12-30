import { additionalFiles, aptGet } from "@trigger.dev/build/extensions/core";
import { defineConfig } from "@trigger.dev/sdk";

// Configuração ÚNICA do projeto Trigger.dev do Adremai (20/11/2026). A referência não é segredo; a chave fica só em .env.local.
// Cada deploy substitui a versão inteira do projeto, então tudo sobe junto: plataforma (execuções, agentes, rotinas),
// X (src/trigger/social, D39), Instagram (src/trigger/content, D42) e LGPD (src/trigger/privacy, ADR 0027).
// A rotina de minuto a minuto (routine-tick) NÃO tem cron declarado: sobe desligada e só liga com um agendamento
// criado no painel por decisão do fundador (social-boundary.test.ts confere que nenhum cron de minuto é declarado).
// Antes do deploy: `npm run video:bundle` (gera videos/build). Deploy (exige autorização do fundador): npm run worker:deploy
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF || "proj_local",
  dirs: ["./src/trigger"],
  // Teto padrão; cada tarefa da plataforma declara o próprio teto (900 s ou menos).
  maxDuration: 1800,
  // Sem retry automático: verba, publicação e reconciliação são decididas no código e no banco (§8).
  retries: { enabledInDev: false, default: { maxAttempts: 1 } },
  build: {
    // Renderizador do Remotion fora do bundle do esbuild (binários nativos e Chrome Headless Shell).
    external: ["@remotion/renderer", "@remotion/bundler", "@remotion/compositor-linux-x64-gnu"],
    extensions: [
      // Bibliotecas do sistema exigidas pelo Chrome Headless Shell do Remotion (Debian; remotion.dev/docs/miscellaneous/linux-dependencies).
      aptGet({
        packages: ["libnss3", "libdbus-1-3", "libatk1.0-0", "libasound2", "libxrandr2", "libxkbcommon-dev", "libxfixes3", "libxcomposite1",
          "libxdamage1", "libgbm-dev", "libcups2", "libcairo2", "libpango-1.0-0", "libatk-bridge2.0-0"],
      }),
      // Bundle das composições (videos/build), gerado antes do deploy.
      additionalFiles({ files: ["./videos/build/**"] }),
    ],
  },
});
