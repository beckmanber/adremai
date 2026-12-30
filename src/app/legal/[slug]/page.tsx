import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LegalBlocks } from "@/components/legal-blocks";
import { LEGAL_DOCS, LEGAL_ORDER, legalDoc } from "@/lib/legal/documents";
import { legalEntity } from "@/lib/legal/entity";

// Termos públicos do Adremai (D31). Página simples, legível e sem rastreamento; PDF ao lado.

export function generateStaticParams() {
  return LEGAL_ORDER.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/legal/[slug]">): Promise<Metadata> {
  const d = legalDoc((await params).slug);
  return { title: d ? `${d.title} · Adremai` : "Adremai" };
}

export default async function LegalPage({ params }: PageProps<"/legal/[slug]">) {
  const d = legalDoc((await params).slug);
  if (!d) notFound();
  return (
    <main className="editorial-shell mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="font-display text-lg font-semibold">adremai<span className="text-ember">.</span></Link>
      <h1 className="mt-8 font-display text-3xl font-semibold">{d.title}</h1>
      <p className="mt-1 text-sm text-muted">Versão {d.version} · atualizado em {d.updated} · <a className="underline" href={`/legal/${d.slug}/pdf`}>baixar PDF</a></p>
      <div className="mt-6"><LegalBlocks blocks={d.blocks(legalEntity())} /></div>
      <nav aria-label="Outros documentos" className="mt-10 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-sm text-muted">
        {LEGAL_ORDER.filter((s) => s !== d.slug).map((s) => <Link key={s} className="hover:text-ink hover:underline" href={`/legal/${s}`}>{LEGAL_DOCS[s].title}</Link>)}
      </nav>
    </main>
  );
}
