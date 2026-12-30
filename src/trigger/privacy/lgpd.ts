import { schedules } from "@trigger.dev/sdk";
import { processPendingErasures } from "@/lib/privacy/erasure";
import { getPool } from "@/lib/server/db";
import { supabaseAuthAdmin } from "@/lib/supabase/admin";

// Rotinas de privacidade (R16 e R17, ADR 0027), no worker principal. Sem IA e sem custo. Os tweets das contas
// excluídas saem pelo worker do X (src/trigger/social/lgpd-tweets.ts): o cliente do X não sai de lá (D39).

/** Prazo prometido na Política de Privacidade; o alerta sai antes de vencer. */
const PROMISED_DAYS = 30;
const ALERT_DAYS = 25;

// Exclusões em aberto: expurgo do banco (quando nada estiver em andamento) e login no Supabase Auth. Repete o que a
// rota não conseguiu na hora. Sem pedido pendente, o ciclo só faz uma consulta.
export const lgpdExclusoes = schedules.task({
  id: "lgpd-exclusao-de-contas",
  cron: { pattern: "*/15 * * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"], window: "5m" },
  maxDuration: 600,
  run: async () => {
    const auth = supabaseAuthAdmin();
    const out = await processPendingErasures(getPool(), { auth: auth ?? undefined });
    const late = out.filter((r) => r.status !== "concluida" && r.overdueDays >= ALERT_DAYS);
    // Só contagem, dias e erro: nada de e-mail ou nome em log.
    if (late.length) console.error(`[lgpd] ${late.length} exclusão(ões) perto ou além de ${PROMISED_DAYS} dias`, late.map((r) => ({ dias: r.overdueDays, erro: r.error ?? null })));
    return { status: "ok", pendentes: out.length, sem_login_admin: !auth,
      resultados: out.map((r) => ({ status: r.status, dias: r.overdueDays, erro: r.error ?? null })) };
  },
});

// Registros de acesso: guarda de 6 meses (Marco Civil art. 15) e depois expurgo.
export const lgpdRegistrosDeAcesso = schedules.task({
  id: "lgpd-registros-de-acesso",
  cron: { pattern: "30 3 * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"], window: "1h" },
  maxDuration: 300,
  run: async () => {
    const { rows: [r] } = await getPool().query("select public.purge_access_logs() as n");
    return { status: "ok", apagados: r.n };
  },
});
