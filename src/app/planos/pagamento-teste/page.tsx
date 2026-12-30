import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { MockPaymentButtons } from "@/components/plans/mock-payment";
import { getActor } from "@/lib/auth/session";
import { brl } from "@/lib/billing/catalog";
import { MockPaymentProvider, paymentProvider } from "@/lib/billing/provider";
import { billingTenant } from "@/lib/billing/service";
import { getPool } from "@/lib/server/db";
import "../planos.css";

// Só desenvolvimento: faz o papel da tela de pagamento do provedor. Não existe em produção nem sem a simulação.
export default async function MockPaymentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production" || !(paymentProvider() instanceof MockPaymentProvider)) notFound();
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const ref = (await searchParams).ref;
  if (typeof ref !== "string" || !/^mock_co_[0-9a-f]{32}$/.test(ref)) notFound();
  const pool = getPool();
  const tenantId = await billingTenant(pool, actor);
  const { rows: [o] } = await pool.query("select id, amount_cents, status, kind from public.billing_orders where tenant_id = $1 and provider = 'mock' and provider_ref = $2", [tenantId, ref]);
  if (!o) notFound();
  return (
    <>
      <AppHeader email={actor.email} title="Pagamento simulado" />
      <main className="plans">
        <div className="plans-wrap plans-body">
          <section className="plans-current" style={{ maxWidth: 560, margin: "40px auto" }}>
            <p className="plans-label">Ambiente de teste · nada é cobrado</p>
            <h3>{brl(o.amount_cents)}</h3>
            <p className="plans-small">Esta tela faz o papel do meio de pagamento. Escolha o resultado para testar a jornada.</p>
            {o.status === "aberta" ? <MockPaymentButtons checkoutRef={ref} orderId={o.id} /> : <p className="plans-small">Este pagamento já foi {o.status === "paga" ? "aprovado" : "encerrado"}.</p>}
          </section>
        </div>
      </main>
    </>
  );
}
