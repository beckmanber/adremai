"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Notification } from "@/lib/app/notifications";
import { useDismiss, usePolling } from "./hooks";
import { api } from "./workspace/api";

// Sino de notificações ao lado do Menu (fundador, 09/11/2026): tarefa concluída, site pronto, resumo de rotina e
// alertas, de todas as empresas da pessoa. "Visto até" fica neste navegador (sem dado novo no servidor).

const SEEN = "adremai:notificacoes-vistas-ate";
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.round(h / 24)} d`;
};
const DOT = { resultado: "bg-sage", alerta: "bg-ochre", tarefa: "bg-ink" } as const;

export function NotificationsBell() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<string>("");
  const ref = useDismiss(open, setOpen);
  usePolling(useCallback(async () => {
    setSeen((cur) => cur || (localStorage.getItem(SEEN) ?? ""));
    const r = await api<{ items: Notification[] }>("/api/me/notifications");
    if (r.ok) setItems(r.data.items);
  }, []), 30_000);

  const unread = (items ?? []).filter((n) => n.at > seen).length;
  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && items?.[0]) { localStorage.setItem(SEEN, items[0].at); setTimeout(() => setSeen(items[0].at), 1500); }
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Notificações: ${unread} novas` : "Notificações"}
        className="relative inline-flex min-h-9 items-center rounded border border-ink bg-paper-raised px-2.5 shadow-[0_1px_0_var(--color-ink)] hover:bg-paper-sunken">
        <svg aria-hidden viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 11V7a4 4 0 018 0v4l1 1.5H3zM6.5 13.5a1.5 1.5 0 003 0" />
        </svg>
        {unread > 0 && <span className="absolute -top-1.5 -right-1.5 grid min-w-4 place-items-center rounded-full bg-ember px-1 font-mono text-[10px] leading-4 text-paper-raised">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Notificações" className="absolute right-0 z-40 mt-1 w-80 border border-ink bg-paper-raised shadow-lg">
          <p className="border-b border-line px-4 py-2 font-mono text-[12px] tracking-widest uppercase">Notificações</p>
          {!items ? <p className="px-4 py-3 text-sm text-muted">Carregando…</p> : items.length === 0 ? <p className="px-4 py-3 text-sm text-muted">Nada novo por aqui.</p> : (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.href ?? `/empresas/${n.companyId}`} onClick={() => setOpen(false)} className="flex gap-3 px-4 py-2.5 hover:bg-paper-sunken">
                    <span aria-hidden className={`mt-1.5 size-1.5 shrink-0 rounded-full ${DOT[n.kind]} ${n.at > seen ? "" : "opacity-40"}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug [overflow-wrap:anywhere]">{n.text}</span>
                      <span className="mt-0.5 block font-mono text-[11px] tracking-wide text-muted">{n.companyName} · {ago(n.at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
