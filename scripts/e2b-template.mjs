// Constrói o template E2B "adremai-t1-node24" (Node 24, exigido pelo T1: node:sqlite).
// GASTA créditos E2B: só roda com E2B_LIVE=1 e autorização do fundador.
// Uso: E2B_LIVE=1 node --env-file-if-exists=.env.local scripts/e2b-template.mjs
import { defaultBuildLogger, Template } from "e2b";

if (process.env.E2B_LIVE !== "1") {
  console.error("Bloqueado: defina E2B_LIVE=1 somente com autorização de gasto (ver docs/STATUS.md).");
  process.exit(1);
}
const template = Template().fromNodeImage("24");
const info = await Template.build(template, { alias: "adremai-t1-node24", cpuCount: 2, memoryMB: 2048, onBuildLogs: defaultBuildLogger() });
console.log(JSON.stringify({ alias: "adremai-t1-node24", info }));
