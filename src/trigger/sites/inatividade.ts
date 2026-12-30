import { schedules } from "@trigger.dev/sdk";
import { mailerFromEnv } from "@/lib/email/send";
import { getPool } from "@/lib/server/db";
import { processInactivity } from "@/lib/sites/inactivity";

// Site gratuito sem uso (fundador, 20/11/2026; migração 041). Sem IA. De hora em hora: avisa quem passou 6 dias
// sem usar o Adremai e tira do ar o site de quem não voltou 3 dias depois do aviso. Sem RESEND_API_KEY (envio real)
// ou sem APP_ORIGIN (link do e-mail), não avisa ninguém e, portanto, não desativa nada.
export const sitesInatividade = schedules.task({
  id: "sites-inatividade",
  cron: { pattern: "17 * * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"], window: "30m" },
  maxDuration: 600,
  run: async () => {
    const appOrigin = process.env.APP_ORIGIN?.trim();
    if (!appOrigin || !/^https:\/\//.test(appOrigin)) return { status: "sem_app_origin" };
    const mailer = mailerFromEnv();
    if (mailer.simulated) return { status: "sem_envio_real" };
    // Só contagens: nada de e-mail ou nome em log.
    return { status: "ok", ...(await processInactivity(getPool(), { mailer, appOrigin })) };
  },
});
