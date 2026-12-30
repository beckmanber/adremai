import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { PageLoading } from "@/components/loading";
import { CompanyWorkspace } from "@/components/workspace/company-workspace";
import { onboardingDone } from "@/lib/app/onboarding";
import { loadCompanyState } from "@/lib/app/state";
import { getActor } from "@/lib/auth/session";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";

export default function CompanyPage({ params, searchParams }: PageProps<"/empresas/[id]">) {
  return (
    <Suspense fallback={<PageLoading label="Abrindo a empresa…" />}>
      <CompanyContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CompanyContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  // Leitura com a RLS do usuário: empresa de outro workspace simplesmente não existe aqui.
  const [state, operator] = await Promise.all([loadCompanyState(getPool(), actor, id), isOperator(getPool(), actor.userId)]);
  if (!state) notFound();
  // Tela de criação (fundador, 28/11/2026): o painel só abre com a criação concluída, também por link direto.
  if (!onboardingDone(state)) redirect(`/empresas/${id}/criando`);
  // ?doc= (D40): abre o leitor no documento pedido, só se for uma entrega desta empresa; senão, ignora.
  const doc = (await searchParams).doc;
  const openDoc = typeof doc === "string" && state.artifacts.some((a) => a.id === doc) ? doc : undefined;
  return (
    <div className="flex h-dvh flex-col">
      {/* operator: só libera o atalho do laboratório em empresa fictícia de avaliação (D37) e o item "Área interna" do menu; a API segue autorizando por conta própria. */}
      <CompanyWorkspace initial={state} operator={operator} email={actor.email} openDoc={openDoc} />
    </div>
  );
}
