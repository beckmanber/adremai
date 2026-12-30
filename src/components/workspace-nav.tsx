"use client";
import { useState } from "react";
import Link from "next/link";
import { SettingsDialog } from "./workspace/company-settings";

export type Destination = "overview" | "site" | "tarefas" | "redes" | "estudio" | "docs" | "rotinas" | "conversa";
export const destinations: [Destination, string, string][] = [
  ["overview", "Visão geral", "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
  ["site", "Site", "M3 4h18v16H3zM3 9h18"],
  ["tarefas", "Tarefas", "m3 6 2 2 4-5M12 6h9M3 15l2 2 4-5M12 15h9"],
  ["docs", "Documentos", "M5 3h9l5 5v13H5zM14 3v6h5M8 13h8M8 16h6"],
  ["rotinas", "Rotinas", "M20 9a8 8 0 1 0 0 7M20 3v6h-6"],
  ["redes", "Redes sociais", "M6 12 17 5M6 12l11 7M3 10h4v4H3zM16 3h4v4h-4zM16 17h4v4h-4z"],
  ["estudio", "Estúdio", "M3 5h18v15H3zM3 16l6-6 5 5 3-3 4 4"],
  ["conversa", "Conversa", "M3 4h18v13H9l-6 4z"],
];
export function WorkspaceNav({ company, active, onSelect, email }: { email?: string | null; company?: string; active?: string; onSelect?: (key: Destination) => void }) {
  const [profile,setProfile] = useState(false);
  return <><aside className="workspace-rail" aria-label="Navegação principal">
    <Link href="/" className="word-logo" aria-label="Adremai · portfólio" />
    <div className="rail-group"><small>Workspace</small>
      <Link href="/" aria-current={!company ? "page" : undefined}><span aria-hidden>▦</span>Portfólio</Link>
      <Link href="/nova"><span aria-hidden>＋</span>Nova empresa</Link>
      <Link href="/planos"><span aria-hidden>◎</span>Planos</Link>
    </div>
    {company && <nav className="rail-group" aria-label={company}><small>{company}</small>
      {destinations.map(([key,label,path]) => <button key={key} aria-pressed={active === key} onClick={() => onSelect?.(key)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d={path}/></svg>{label}
      </button>)}
    </nav>}
    {email && <button className="rail-account" onClick={() => setProfile(true)} title={email}><b aria-hidden>{email[0].toUpperCase()}</b><span>{email}</span><i aria-hidden>⚙</i></button>}
  </aside>{profile && <SettingsDialog onClose={() => setProfile(false)} />}</>;
}
