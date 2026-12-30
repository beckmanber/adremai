import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageLoading } from "@/components/loading";
import { WorkspaceNav } from "@/components/workspace-nav";
import { PlansView } from "@/components/plans/plans-view";
import { getActor } from "@/lib/auth/session";
import { loadBilling } from "@/lib/billing/service";
import { legalEntity } from "@/lib/legal/entity";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";
import "./planos.css";

// Planos e cobrança (marco D, ADR 0039). O cliente vê plano e créditos; nunca tokens, modelos ou custo de IA.
export const metadata: Metadata = { title: "Planos · Adremai" };

export default function PlansPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<PageLoading label="Carregando os planos…" />}>
      <PlansContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PlansContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const pool = getPool();
  const [state, operator, sp] = await Promise.all([loadBilling(pool, actor), isOperator(pool, actor.userId), searchParams]);
  const entity = legalEntity();
  const pedido = typeof sp.pedido === "string" && /^[0-9a-f-]{36}$/.test(sp.pedido) ? sp.pedido : null;
  return (
    <>
      <WorkspaceNav email={actor.email} />
      <AppHeader email={actor.email} operator={operator} title="Planos" />
      <PlansView initial={state} returnedOrder={pedido} supplier={entity.identification} supplierContact={entity.contact} />
    </>
  );
}
