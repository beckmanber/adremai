import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/loading";
import { getActor } from "@/lib/auth/session";
import { isOperator } from "@/lib/ops/operator";
import { loadSeoOverview } from "@/lib/ops/seo";
import { getPool } from "@/lib/server/db";
import { Painel } from "./painel";

// Central de aquisição orgânica de adremai.com (ADR 0042). Só operadores (404 para os demais).
// A tela fica em painel.tsx (componente puro, testado com dados de exemplo); aqui só autorização e leitura.

export const metadata = { title: "SEO · Área interna · Adremai", robots: { index: false, follow: false } };

export default function SeoPage() {
  return <Suspense fallback={<PageLoading label="Abrindo o SEO…" />}><Seo /></Suspense>;
}

async function Seo() {
  const actor = await getActor();
  if (!actor) redirect("/entrar");
  if (!(await isOperator(getPool(), actor.userId))) notFound();
  return <Painel {...await loadSeoOverview(getPool())} />;
}
