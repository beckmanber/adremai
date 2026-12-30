import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-header";
import { PageLoading } from "@/components/loading";
import { LegalLinks } from "@/components/legal-blocks";
import { StartPanel } from "@/components/start-panel";
import { getActor } from "@/lib/auth/session";
import { isOperator } from "@/lib/ops/operator";
import { getPool } from "@/lib/server/db";

// Nova empresa (D38): fora do portfólio, no menu. Começar já autoriza a criação até a prévia (D36).
export default function NewCompany() {
  return (
    <Suspense fallback={<PageLoading label="Abrindo…" />}>
      <NewCompanyContent />
    </Suspense>
  );
}

async function NewCompanyContent() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  const operator = await isOperator(getPool(), actor.userId);
  return (
    <>
      <AppHeader email={actor.email} operator={operator} title="Nova empresa" />
      <main className="onboard mx-auto w-full max-w-5xl px-5 py-8 sm:py-12">
        <p className="mb-6 max-w-3xl text-lg text-ink-soft">
          Seu cofundador pesquisa o mercado, define a estratégia, cria nome, marca e textos e constrói o site. Você vê tudo pronto e muda o que quiser pela conversa.
        </p>
        <StartPanel />
        <LegalLinks className="mt-16 border-t border-line pt-4" />
      </main>
    </>
  );
}
