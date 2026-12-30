"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMovable } from "./layout";

// Peças visuais do painel da empresa (D37/D38): seção com régua, botões de ferramenta como teclas, grupo de
// teclas encostadas, chave liga/desliga e menu "⋯". Usadas por todas as seções para manter um só desenho.

export type Tone = "ember" | "sage" | "ochre" | "slate" | "danger" | "neutral";
const DOT: Record<Tone, string> = { ember: "bg-ember", sage: "bg-sage", ochre: "bg-ochre", slate: "bg-slate", danger: "bg-danger", neutral: "bg-line-strong" };

/** Estado em texto com um ponto de cor (no lugar de chips coloridos). */
export function StatusText({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className="inline-flex items-center gap-1.5 text-xs text-ink-soft"><span aria-hidden className={`size-1.5 shrink-0 rounded-full ${DOT[tone]}`} />{children}</span>;
}

/** Seção do painel (D38): título em serifa sobre uma régua, conteúdo aberto (sem cartão). Dentro do painel
 * personalizável (layout.tsx), ganha a alça de arrastar e aceita soltar outra seção para trocar de lugar. */
export function Section({ title, children, action, id }: { title: string; children: ReactNode; action?: ReactNode; id: string }) {
  const m = useMovable();
  const target = m && m.dragging && m.dragging !== m.id;
  const KEYS: Record<string, "up" | "down" | "left" | "right"> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
  return (
    <section id={id} aria-labelledby={`${id}-t`}
      onDragOver={m ? (e) => { if (target) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } } : undefined}
      onDragEnter={m ? () => { if (target) m.enter(m.id); } : undefined}
      onDrop={m ? (e) => { e.preventDefault(); m.drop(m.id); } : undefined}
      className={`workspace-card min-w-0 scroll-mt-4 py-3 transition-[opacity,outline-color] ${m?.dragging === m?.id && m ? "opacity-40" : ""} ${target && m.over === m.id ? "rounded outline-2 outline-offset-4 outline-ember outline-dashed" : target ? "rounded outline-1 outline-offset-4 outline-line-strong outline-dashed" : ""}`}>
      <div className="flex items-end gap-2 border-b border-ink/80 pb-2">
        {m && (
          <button type="button" draggable aria-label={`Mover ${title}: arraste até outra seção, ou use as setas`}
            title="Arraste para trocar de lugar (ou use as setas do teclado)"
            onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", m.id); m.start(m.id); }}
            onDragEnd={() => m.end()}
            onKeyDown={(e) => { const d = KEYS[e.key]; if (d) { e.preventDefault(); m.key(m.id, d); } }}
            className="-ml-1 grid h-6 w-4 shrink-0 cursor-grab place-items-center self-center text-muted hover:text-ink active:cursor-grabbing">
            <svg aria-hidden viewBox="0 0 8 14" className="h-3.5 w-2 fill-current"><circle cx="2" cy="2" r="1.2" /><circle cx="6" cy="2" r="1.2" /><circle cx="2" cy="7" r="1.2" /><circle cx="6" cy="7" r="1.2" /><circle cx="2" cy="12" r="1.2" /><circle cx="6" cy="12" r="1.2" /></svg>
          </button>
        )}
        <h2 id={`${id}-t`} className="font-display text-[22px] leading-none tracking-tight">{title}</h2>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">{action}</div>
      </div>
      <div className="pt-3">{children}</div>
    </section>
  );
}

const KEY = "inline-flex min-h-9 items-center gap-1.5 border border-ink bg-paper-raised px-3 font-mono text-[12px] tracking-widest uppercase hover:bg-paper-sunken disabled:cursor-not-allowed disabled:opacity-50";

/** Botão de ferramenta (D38): caixa com contorno e texto em caixa alta, como uma tecla. */
export const ToolBtn = ({ onClick, children, label, disabled, title }: { onClick?: () => void; children: ReactNode; label?: string; disabled?: boolean; title?: string }) => (
  <button type="button" onClick={onClick} aria-label={label} disabled={disabled} title={title}
    className={`${KEY} rounded shadow-[0_1px_0_var(--color-ink)]`}>{children}</button>
);

/** Teclas encostadas (Site, Mídia): a primeira e a última arredondam, as do meio dividem a borda. */
export function KeyGroup({ children, label }: { children: ReactNode; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex rounded shadow-[0_1px_0_var(--color-ink)] [&>*:first-child]:rounded-l [&>*:last-child]:rounded-r [&>*:not(:first-child)]:-ml-px">{children}</div>;
}
export const Key = ({ onClick, children, label, disabled, title, expanded }: { onClick?: () => void; children: ReactNode; label?: string; disabled?: boolean; title?: string; expanded?: boolean }) => (
  <button type="button" onClick={onClick} aria-label={label} disabled={disabled} title={title} aria-expanded={expanded} className={KEY}>{children}</button>
);

/** Menu "⋯" ligado a uma tecla do grupo; fecha com Esc e clique fora. */
export function MoreMenu({ items, label = "Mais opções" }: { items: { label: string; icon?: ReactNode; onClick: () => void; disabled?: boolean; hint?: string }[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} className="relative -ml-px">
      <Key onClick={() => setOpen(!open)} label={label} expanded={open}>⋯</Key>
      {open && (
        <ul role="menu" className="absolute left-0 z-30 mt-1 w-72 divide-y divide-line border border-ink bg-paper-raised shadow-lg">
          {items.map((it) => (
            <li key={it.label} role="none">
              <button role="menuitem" type="button" disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left font-mono text-[12px] tracking-widest uppercase hover:bg-paper-sunken disabled:cursor-not-allowed disabled:opacity-50">
                {it.icon && <span aria-hidden className="w-4 text-center">{it.icon}</span>}
                <span className="flex-1 whitespace-nowrap">{it.label}</span>
                {it.hint && <span className="whitespace-nowrap font-sans text-[11px] tracking-normal text-muted normal-case">{it.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Chave liga/desliga acessível (role="switch"). */
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className="routine-switch">
      <span aria-hidden className="routine-track"><span className="routine-thumb" /></span>
    </button>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm leading-relaxed text-muted">{children}</p>;
export const Loading = () => <p className="text-sm text-muted" role="status">Carregando…</p>;
export const ErrorNote = ({ e }: { e: string }) => <p role="alert" className="text-xs text-danger">Não foi possível atualizar: {e}</p>;
export const LinkBtn = ({ onClick, children, label }: { onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" onClick={onClick} aria-label={label} className="min-h-8 px-1.5 text-xs font-medium text-ink-soft underline-offset-2 hover:text-ember-strong hover:underline">{children}</button>
);

/** Ícones de traço (16 px, herdam a cor do texto). */
const PATHS = {
  business: "M2 13.5h12M3.5 13V5l5-2v10M8.5 6.5H13V13M5.7 6.4v.5m0 2.3v.5M10.7 9v.5",
  guide: "M3 2.5h7l3 3v8H3zM9.5 2.5V6H13M5.5 8.5h5M5.5 11h3",
  roadmap: "M3 3v10M3 4h8l-2 2 2 2H3",
  document: "M3.5 2.5h9v11h-9zM6 6h4M6 9h3",
  moon: "M13.5 9.5A5.6 5.6 0 016.5 2.6a5.7 5.7 0 107 6.9z",
  play: "M5 3.5l7 4.5-7 4.5z",
  chevron: "m4 6 4 4 4-4",
  link: "M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 014 4l-1 1M9 11.5l-1 1a2.8 2.8 0 01-4-4l1-1",
  clock: "M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM8 5v3l2 1.5",
  open: "M9 3h4v4M13 3L7.5 8.5M11.5 9.5V13H3V4.5h3.5",
  image: "M2.5 3.5h11v9h-11zM2.5 10.5l3-3 3 3 2-2 3 3M10.5 6.2a.7.7 0 100 .1",
  video: "M2.5 4.5h8v7h-8zM10.5 7l3-2v6l-3-2",
  send: "M2.5 7.5l11-5-5 11-1.5-4.5zM7 9l6.5-6.5",
  bell: "M4 11V7a4 4 0 018 0v4l1 1.5H3zM6.5 13.5a1.5 1.5 0 003 0",
  info: "M8 2.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM8 7.5v3.5M8 5.2v.1",
  x: "M3 3l10 10M13 3L3 13",
} as const;
export function Icon({ name, className = "" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={`inline-block size-4 shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
