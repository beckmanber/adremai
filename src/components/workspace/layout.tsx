"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

// Painel personalizável (fundador, 10/11/2026): arrastar uma seção sobre outra troca as duas de lugar, nas duas
// colunas. A troca mantém tudo organizado: nenhuma seção fica solta, some ou se repete. Fixos: o terminal, a
// conversa e "Seu cofundador" (sempre no topo da primeira coluna). A ordem fica neste navegador.

export const MOVABLE = ["negocio", "site", "midia", "tarefas", "docs", "rotinas", "x", "meta"] as const;
export type PanelId = (typeof MOVABLE)[number];
export type Layout = { left: PanelId[]; right: PanelId[] };

export const DEFAULT_LAYOUT: Layout = { left: ["site", "docs", "negocio", "midia"], right: ["tarefas", "rotinas", "x", "meta"] };
const KEY = "adremai:painel:v1";

const isId = (x: unknown): x is PanelId => typeof x === "string" && (MOVABLE as readonly string[]).includes(x);

/** Ordem salva → ordem válida: sem desconhecidas, sem repetidas e com todas as seções (as novas entram na coluna mais curta). */
export function normalizeLayout(raw: unknown): Layout {
  const r = (raw && typeof raw === "object" ? raw : {}) as { left?: unknown; right?: unknown };
  const seen = new Set<PanelId>();
  const clean = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is PanelId => isId(x) && !seen.has(x) && (seen.add(x), true));
  const out: Layout = { left: clean(r.left), right: clean(r.right) };
  if (!out.left.length && !out.right.length) return { left: [...DEFAULT_LAYOUT.left], right: [...DEFAULT_LAYOUT.right] };
  for (const id of MOVABLE) if (!seen.has(id)) (out.left.length + 1 <= out.right.length ? out.left : out.right).push(id);
  return out;
}

const where = (l: Layout, id: PanelId) => (["left", "right"] as const).map((c) => [c, l[c].indexOf(id)] as const).find(([, i]) => i >= 0)!;

/** Troca duas seções de lugar (inclusive entre colunas). */
export function swapPanels(l: Layout, a: PanelId, b: PanelId): Layout {
  if (a === b) return l;
  const n: Layout = { left: [...l.left], right: [...l.right] };
  const [ca, ia] = where(n, a);
  const [cb, ib] = where(n, b);
  n[ca][ia] = b;
  n[cb][ib] = a;
  return n;
}

/** Teclado: cima/baixo troca com a vizinha da coluna; esquerda/direita troca com a da mesma altura na outra coluna. */
export function movePanel(l: Layout, id: PanelId, dir: "up" | "down" | "left" | "right"): Layout {
  const [c, i] = where(l, id);
  if (dir === "up" || dir === "down") {
    const j = i + (dir === "up" ? -1 : 1);
    return j < 0 || j >= l[c].length ? l : swapPanels(l, id, l[c][j]);
  }
  const other = c === "left" ? "right" : "left";
  if ((dir === "left") !== (c === "right")) return l;
  const target = l[other][Math.min(i, l[other].length - 1)];
  return target ? swapPanels(l, id, target) : l;
}

// Leitura do navegador sem hidratar diferente do servidor: no servidor (e antes de montar) vale a ordem padrão.
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  window.addEventListener("storage", f);
  return () => { listeners.delete(f); window.removeEventListener("storage", f); };
};
const read = () => { try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; } };

export function usePanelLayout() {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const layout = useMemo(() => {
    try { return raw ? normalizeLayout(JSON.parse(raw)) : DEFAULT_LAYOUT; } catch { return DEFAULT_LAYOUT; }
  }, [raw]);
  const save = useCallback((l: Layout) => {
    try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* navegador sem armazenamento: vale só nesta visita */ }
    listeners.forEach((f) => f());
  }, []);
  const reset = useCallback(() => { try { localStorage.removeItem(KEY); } catch { /* idem */ } listeners.forEach((f) => f()); }, []);
  const custom = raw !== "" && JSON.stringify(layout) !== JSON.stringify(DEFAULT_LAYOUT);
  return { layout, save, reset, custom };
}

// --- Arrastar ----------------------------------------------------------------------------------------

type Move = { id: PanelId; title?: string; dragging: PanelId | null; over: PanelId | null;
  start: (id: PanelId) => void; enter: (id: PanelId) => void; drop: (id: PanelId) => void; end: () => void; key: (id: PanelId, dir: "up" | "down" | "left" | "right") => void };
const MoveCtx = createContext<Move | null>(null);
export const useMovable = () => useContext(MoveCtx);

/** Contexto do arrastar para as seções do painel (a seção desenha a alça e recebe a soltura). */
export function PanelDnd({ layout, onChange, children }: { layout: Layout; onChange: (l: Layout) => void; children: (wrap: (id: PanelId, node: ReactNode) => ReactNode) => ReactNode }) {
  const [dragging, setDragging] = useState<PanelId | null>(null);
  const [over, setOver] = useState<PanelId | null>(null);
  const base = {
    dragging, over,
    start: (id: PanelId) => setDragging(id),
    enter: (id: PanelId) => setOver(id),
    drop: (id: PanelId) => { if (dragging && dragging !== id) onChange(swapPanels(layout, dragging, id)); setDragging(null); setOver(null); },
    end: () => { setDragging(null); setOver(null); },
    key: (id: PanelId, dir: "up" | "down" | "left" | "right") => onChange(movePanel(layout, id, dir)),
  };
  return <>{children((id, node) => <MoveCtx.Provider key={id} value={{ ...base, id }}>{node}</MoveCtx.Provider>)}</>;
}
