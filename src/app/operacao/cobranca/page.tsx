import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/loading";
import { getActor } from "@/lib/auth/session";
import { brl, planOf } from "@/lib/billing/catalog";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";
import { Block } from "../block";

// Cobrança (ADR 0039), só operadores (404 para os demais). Conversão crédito → custo real versionada
// (app_private.credit_tariffs). Alvo: custo real até 30% do preço do crédito. Somente leitura.

export const metadata = { title: "Cobrança · Área interna · Adremai", robots: { index: false, follow: false } };

type Report = {
  tarifa: { versao: string; brl_por_usd: number; alvo: number };
  planos: { plano: string; assinaturas: number; preco_por_credito_centavos: number; custo_alvo_por_credito_centavos: number }[];
  consumo: { tenant_id: string; plano: string | null; creditos: number; custo_usd_micros: number; custo_centavos: number }[];
};

export default function BillingOpsPage() {
  return <Suspense fallback={<PageLoading label="Abrindo a cobrança…" />}><BillingOps /></Suspense>;
}

async function BillingOps() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const pool = getPool();
  if (!(await isOperator(pool, actor.userId))) notFound();
  const { rows: [r] } = await pool.query<{ report: Report }>("select public.billing_ops_report($1) as report", [actor.userId]);
  const o = r.report;
  const target = new Map(o.planos.map((p) => [p.plano, Number(p.custo_alvo_por_credito_centavos)]));
  const rows = o.consumo.map((c) => {
    const perCredit = c.creditos > 0 ? Number(c.custo_centavos) / c.creditos : 0;
    const alvo = c.plano ? target.get(c.plano) ?? null : null;
    return { ...c, perCredit, alvo, above: alvo !== null && perCredit > alvo };
  }).sort((a, b) => Number(b.above) - Number(a.above) || b.perCredit - a.perCredit);
  return (
    <main className="ops-shell mx-auto max-w-4xl px-5 py-8">
      <p className="text-xs font-medium tracking-wide text-muted uppercase"><a className="underline" href="/operacao">Área interna</a> · Cobrança</p>
      <h1 className="font-display text-2xl font-semibold">Cobrança e créditos</h1>
      <p className="mt-1 text-sm text-ink-soft">Tarifa {o.tarifa.versao} · R$ {Number(o.tarifa.brl_por_usd).toFixed(2)} por US$ (provisório) · alvo: custo real até {Math.round(Number(o.tarifa.alvo) * 100)}% do preço do crédito.</p>

      <Block title="Margem por plano" note="Preço do crédito = mensalidade ÷ créditos do mês. O custo-alvo é o teto de custo real por crédito.">
        <table className="w-full text-xs"><thead><tr className="text-left text-muted"><th>Plano</th><th>Assinaturas vivas</th><th>Preço por crédito</th><th>Custo-alvo por crédito</th></tr></thead>
          <tbody>{o.planos.map((p) => (
            <tr key={p.plano}><td>{planOf(p.plano)?.name ?? p.plano}</td><td>{p.assinaturas}</td><td>{brl(Math.round(Number(p.preco_por_credito_centavos)))}</td><td>{brl(Math.round(Number(p.custo_alvo_por_credito_centavos)))}</td></tr>
          ))}</tbody></table>
      </Block>

      <Block title={`Custo real por conta, 30 dias (${rows.length})`} note="Créditos liquidados e custo de IA das execuções ligadas a eles. Tweets ainda não ligam custo ao crédito (pendência registrada).">
        {rows.length === 0 ? <p className="text-xs text-muted">Nenhum crédito liquidado nos últimos 30 dias.</p> : (
          <table className="w-full text-xs"><thead><tr className="text-left text-muted"><th>Conta</th><th>Plano</th><th>Créditos</th><th>Custo real</th><th>Por crédito</th><th></th></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.tenant_id}><td className="font-mono">{c.tenant_id.slice(0, 8)}</td><td>{c.plano ?? "sem plano"}</td><td>{c.creditos}</td><td>{brl(Number(c.custo_centavos))}</td>
                <td>{brl(Math.round(c.perCredit))}</td><td>{c.above ? <span className="font-semibold text-danger">acima do esperado</span> : ""}</td></tr>
            ))}</tbody></table>
        )}
      </Block>
    </main>
  );
}
