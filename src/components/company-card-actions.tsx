"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDismiss } from "./hooks";

/** Menu "⋮" da linha do portfólio: arquivar ou desarquivar (só o titular; nada é apagado). */
export function CompanyCardActions({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDismiss(open, setOpen);
  async function toggle() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/companies/${id}/archive`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: !archived }) });
    setBusy(false);
    if (!res.ok) return setError("Não foi possível. Tente de novo.");
    setOpen(false);
    router.refresh();
  }
  return (
    <div ref={ref} className="relative inline-block">
      <button aria-label={`Ações de ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        className="grid size-9 place-items-center rounded text-lg text-muted hover:bg-paper-sunken hover:text-ink">⋮</button>
      {open && (
        <div role="menu" className="absolute right-0 z-30 mt-1 w-44 border border-ink bg-paper-raised py-1 text-left shadow-lg">
          <button role="menuitem" onClick={toggle} disabled={busy} className="flex min-h-10 w-full items-center px-3 font-mono text-xs tracking-wide uppercase hover:bg-paper-sunken disabled:opacity-50">
            {busy ? "…" : archived ? "Desarquivar" : "Arquivar"}</button>
          {error && <p role="alert" className="px-3 pb-1 text-xs text-danger">{error}</p>}
        </div>
      )}
    </div>
  );
}
