import type { ReactNode } from "react";

/** Bloco das páginas da área de operação: título, nota opcional e conteúdo. */
export function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="border-b border-line py-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      <div className="mt-3 text-sm">{children}</div>
    </section>
  );
}
