import { z } from "zod";
import { AppError } from "@/lib/app/errors";
import { MockPaymentProvider, paymentProvider } from "@/lib/billing/provider";
import { billingTenant, processWebhook } from "@/lib/billing/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Só desenvolvimento: faz o papel do provedor (pagar, recusar, virar o mês, falhar a cobrança) para testar a jornada
// inteira sem cobrança. Recusado em produção (o provedor simulado nem existe lá). O evento passa pelo mesmo caminho do
// webhook real: assinatura conferida, id único e reconciliação.
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pagar"), ref: z.string().regex(/^mock_co_[0-9a-f]{32}$/), approve: z.boolean() }),
  z.object({ action: z.enum(["renovar", "falhar_cobranca", "desistir_de_cobrar"]) }),
]);

export const POST = route({ name: "billing.simulacao", schema: Body, mutation: true, limit: 20 }, async ({ actor, body }) => {
  const provider = paymentProvider();
  if (process.env.NODE_ENV === "production" || !(provider instanceof MockPaymentProvider)) throw new AppError(404, "nao_encontrado", "Não encontrado.");
  const pool = getPool();
  const tenantId = await billingTenant(pool, actor);
  if (!tenantId) throw new AppError(404, "nao_encontrado", "Não encontrado.");
  let ev: { raw: string; signature: string };
  if (body.action === "pagar") {
    const { rowCount } = await pool.query("select 1 from public.billing_orders where tenant_id = $1 and provider = 'mock' and provider_ref = $2", [tenantId, body.ref]);
    if (!rowCount) throw new AppError(404, "nao_encontrado", "Pagamento não encontrado.");
    ev = provider.simulatePayment(body.ref, body.approve);
  } else {
    const { rows: [s] } = await pool.query("select provider_subscription_id from public.subscriptions where tenant_id = $1 and status <> 'encerrada'", [tenantId]);
    if (!s?.provider_subscription_id) throw new AppError(409, "plano_necessario", "Sem assinatura para simular.");
    ev = body.action === "renovar" ? provider.simulatePeriodEnd(s.provider_subscription_id)
      : body.action === "falhar_cobranca" ? provider.simulatePeriodEnd(s.provider_subscription_id, { paymentFails: true })
      : provider.simulateGiveUp(s.provider_subscription_id);
  }
  const headers = new Headers({ "content-type": "application/json", "x-adremai-signature": ev.signature });
  return ok(await processWebhook(pool, ev.raw, headers, { provider }));
});
