import Link from "next/link";
import type { Block } from "@/lib/documents/model";

/** Blocos de documento renderizados no servidor (páginas legais). Sempre texto. */
export function LegalBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-ink-soft">
      {blocks.map((b, i) => {
        if (b.t === "h") return <h2 key={i} className="pt-4 font-display text-lg font-semibold text-ink">{b.text}</h2>;
        if (b.t === "p") return <p key={i}>{b.text}</p>;
        if (b.t === "list") return <ul key={i} className="list-disc space-y-1.5 pl-5">{b.items.map((x, j) => <li key={j}>{x}</li>)}</ul>;
        if (b.t === "fields") return <dl key={i} className="space-y-2">{b.items.map((f, j) => <div key={j}><dt className="text-sm font-semibold text-ink">{f.label}</dt><dd>{f.value}</dd></div>)}</dl>;
        if (b.t === "note") return <p key={i} className="border-l-2 border-line px-3 py-2 text-sm">{b.text}</p>;
        return null; // cores e links só existem nos documentos da empresa
      })}
    </div>
  );
}

/** Links discretos para os termos (rodapé, login e início). */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Termos e privacidade" className={`flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted ${className}`}>
      <Link className="hover:text-ink hover:underline" href="/legal/termos">Termos</Link>
      <Link className="hover:text-ink hover:underline" href="/legal/privacidade">Privacidade</Link>
      <Link className="hover:text-ink hover:underline" href="/legal/uso-aceitavel">Uso aceitável</Link>
    </nav>
  );
}
