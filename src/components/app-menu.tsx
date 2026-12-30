"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDismiss } from "./hooks";
import { NotificationsBell } from "./notifications-bell";
import { api } from "./workspace/api";
import { SettingsDialog } from "./workspace/company-settings";

// Menu da conta (D38): configurações, portfólio, nova empresa, área interna (só operador) e sair.
// Criar empresa mora aqui, fora do portfólio. Dentro de uma empresa, `onSettings` abre as configurações
// com a aba Empresa; fora dela, o próprio menu abre só o Perfil.
export function AppMenu({ operator = false, email, onSettings }: { operator?: boolean; email?: string | null; onSettings?: () => void }) {
  const [open, setOpen] = useState(false);
  const [ownSettings, setOwnSettings] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const ref = useDismiss(open, setOpen);
  // O nome do perfil é lido a cada abertura do menu (uma leitura), para refletir o que foi salvo.
  useEffect(() => {
    if (!open) return;
    let live = true;
    void api<{ fullName: string | null }>("/api/me/profile").then((r) => { if (live && r.ok) setName(r.data.fullName); });
    return () => { live = false; };
  }, [open]);
  const item = "flex min-h-11 w-full items-center gap-3 px-4 font-mono text-[13px] tracking-wide uppercase hover:bg-paper-sunken focus-visible:bg-paper-sunken";
  return (
    <div className="flex items-center gap-2">
    <NotificationsBell />
    <div ref={ref} className="relative">
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}
        className="inline-flex min-h-9 items-center gap-2 rounded border border-ink bg-paper-raised px-3 font-mono text-[13px] tracking-wide uppercase shadow-[0_1px_0_var(--color-ink)] hover:bg-paper-sunken">
        Menu <span aria-hidden className="text-[10px]">▾</span>
      </button>
      {open && (
        <div role="menu" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}
          className="absolute right-0 z-40 mt-1 w-64 border border-ink bg-paper-raised py-1 shadow-lg">
          {(name || email) && (
            <div className="border-b border-line px-4 pt-1 pb-2">
              {name && <p className="truncate text-sm font-medium">{name}</p>}
              {email && <p className="truncate text-xs text-muted">{email}</p>}
            </div>
          )}
          <button role="menuitem" onClick={() => { setOpen(false); if (onSettings) onSettings(); else setOwnSettings(true); }} className={item}>
            <span aria-hidden>⚙</span>Configurações
          </button>
          <Link role="menuitem" href="/" className={item}><span aria-hidden>▦</span>Seu portfólio</Link>
          <Link role="menuitem" href="/nova" className={item}><span aria-hidden>＋</span>Nova empresa</Link>
          <Link role="menuitem" href="/planos" className={item}><span aria-hidden>◎</span>Planos</Link>
          {operator && <Link role="menuitem" href="/operacao" className={item}><span aria-hidden>⚙</span>Área interna</Link>}
          <form action="/auth/sair" method="post" className="border-t border-line">
            <button role="menuitem" className={item}><span aria-hidden>⎋</span>Sair</button>
          </form>
        </div>
      )}
      {ownSettings && <SettingsDialog onClose={() => setOwnSettings(false)} onProfileSaved={(n) => setName(n)} />}
    </div>
    </div>
  );
}
