import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { CreationScreen } from "@/components/creation-screen";
import { PageLoading } from "@/components/loading";
import { onboardingDone } from "@/lib/app/onboarding";
import { loadCompanyState } from "@/lib/app/state";
import { getActor } from "@/lib/auth/session";
import { getPool } from "@/lib/server/db";
import "./criacao.css";

export const metadata: Metadata = { title: "Criação da marca · Adremai" };

// Tela de criação (fundador, 28/11/2026): a pessoa fica aqui enquanto o Adremai cria tudo; o painel abre sozinho quando termina.
export default function CreationPage({ params }: PageProps<"/empresas/[id]/criando">) {
  return (
    <Suspense fallback={<PageLoading label="Abrindo…" />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  // RLS do usuário: empresa de outro workspace não existe aqui.
  const state = await loadCompanyState(getPool(), actor, id);
  if (!state) notFound();
  // Criação já terminada (ou empresa dispensada dela): direto para o painel, sem tela intermediária.
  if (onboardingDone(state)) redirect(`/empresas/${id}`);
  return <CreationScreen initial={state} owner={state.role === "owner"} />;
}
