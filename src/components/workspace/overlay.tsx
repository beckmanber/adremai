"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

// Modal (centro) ou gaveta (lateral direita) sobre o workspace: o contexto continua por trás,
// e o chat lateral não é desmontado. Acessível: role="dialog", aria-modal, Esc fecha, foco
// entra no diálogo e volta para quem o abriu.

export function Overlay({ title, subtitle, onClose, children, variant = "drawer", wide = false, headless = false }: {
  title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; variant?: "drawer" | "modal"; wide?: boolean;
  /** Sem barra de título: o conteúdo traz o próprio cabeçalho (leitor de documentos); o título vira o nome acessível. */
  headless?: boolean;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); close.current(); }
      if (e.key === "Tab" && box.current) {
        // Mantém o foco dentro do diálogo.
        const f = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex='-1'])")];
        if (f.length === 0) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      opener?.focus?.();
    };
  }, []);

  const frame = variant === "modal"
    ? "m-auto max-h-[88dvh] rounded-2xl"
    : `ml-auto h-dvh w-full ${wide ? "sm:w-[min(880px,92vw)]" : "sm:w-[min(560px,92vw)]"} sm:rounded-l-2xl`;
  return (
    <div className="fixed inset-0 z-50 flex bg-ink/35 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" {...(headless ? { "aria-label": title } : { "aria-labelledby": `${id}-t` })} tabIndex={-1}
        className={`relative flex flex-col overflow-hidden border border-line bg-paper shadow-2xl outline-none ${frame}`}
        style={variant === "modal" ? { width: `min(${wide ? 1000 : 720}px, calc(100vw - 1.5rem))` } : undefined}>
        {headless ? (
          <button onClick={onClose} aria-label="Fechar" className="absolute top-3 right-3 z-10 grid size-10 place-items-center rounded-lg bg-paper/90 text-2xl text-ink-soft backdrop-blur-sm hover:bg-paper-sunken">×</button>
        ) : <header className="flex items-start gap-3 border-b border-line bg-paper-raised px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-t`} className="font-display text-lg leading-tight font-semibold">{title}</h2>
            {subtitle && <div className="mt-1 text-sm text-muted">{subtitle}</div>}
          </div>
          <button onClick={onClose} aria-label="Fechar" className="grid size-9 shrink-0 place-items-center rounded-lg text-xl text-ink-soft hover:bg-paper-sunken">×</button>
        </header>}
        <div className={`min-h-0 flex-1 overflow-y-auto ${headless ? "px-6 py-8 sm:px-12 sm:py-10" : "px-5 py-4"}`}>{children}</div>
      </div>
    </div>
  );
}
