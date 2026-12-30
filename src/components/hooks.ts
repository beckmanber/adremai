"use client";

import { useEffect, useRef } from "react";

/** Fecha o menu ou pop-up aberto ao clicar fora dele ou apertar Esc. Devolve a ref do contêiner. */
export function useDismiss(open: boolean, setOpen: (open: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, setOpen]);
  return ref;
}

/** Carrega já (fora da renderização) e repete a cada `ms` enquanto a aba está visível. */
export function usePolling(load: () => unknown, ms: number) {
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const id = setInterval(() => { if (document.visibilityState === "visible") void load(); }, ms);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [load, ms]);
}
