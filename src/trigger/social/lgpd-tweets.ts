import { schedules } from "@trigger.dev/sdk";
import { deleteFromX, missingKeys } from "../../../scripts/social/x.mjs";
import { processPendingErasures } from "@/lib/privacy/erasure";
import { getPool } from "@/lib/server/db";

// Exclusão de conta (R16, ADR 0027; fundador, 18/11/2026: apagar no X). Apaga da conta oficial os tweets sobre as
// empresas de quem excluiu a conta, ~US$ 0,01 por tweet. Só a etapa do X: banco e login são do worker principal e da
// rota. Envio em voo ou de efeito desconhecido segura a conclusão até a operação reconciliar.
export const lgpdTweets = schedules.task({
  id: "lgpd-exclusao-tweets",
  cron: { pattern: "*/15 * * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"], window: "5m" },
  maxDuration: 600,
  run: async () => {
    if (missingKeys().length) return { status: "ignorado", motivo: "sem chaves do X no worker" };
    const out = await processPendingErasures(getPool(), { x: { deletePost: (id: string) => deleteFromX(id) } });
    return { status: "ok", pendentes: out.length, resultados: out.map((r) => ({ status: r.status, dias: r.overdueDays, erro: r.error ?? null })) };
  },
});
