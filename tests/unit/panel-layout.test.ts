import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, MOVABLE, movePanel, normalizeLayout, swapPanels, type Layout } from "@/components/workspace/layout";

// Painel personalizável (10/11/2026): trocar de lugar nunca deixa seção solta, sumida ou repetida.
const all = (l: Layout) => [...l.left, ...l.right].sort();
const complete = (l: Layout) => expect(all(l)).toEqual([...MOVABLE].sort());

describe("painel personalizável", () => {
  it("troca duas seções, inclusive entre colunas (ex.: Documentos com Site)", () => {
    const l = swapPanels(DEFAULT_LAYOUT, "docs", "site");
    expect(l.left).toEqual(["docs", "site", "negocio", "midia"]);
    expect(l.right).toEqual(["tarefas", "rotinas", "x", "meta"]);
    complete(l);
    expect(swapPanels(l, "x", "x")).toBe(l);
  });

  it("teclado: setas trocam com a vizinha ou com a da mesma altura na outra coluna, sem sair das bordas", () => {
    // Painel de 25/11/2026: Site e Documentos no alto da coluna esquerda, Tarefas no alto da direita.
    expect(movePanel(DEFAULT_LAYOUT, "docs", "up").left).toEqual(["docs", "site", "negocio", "midia"]);
    expect(movePanel(DEFAULT_LAYOUT, "site", "up")).toBe(DEFAULT_LAYOUT);
    expect(movePanel(DEFAULT_LAYOUT, "meta", "down")).toBe(DEFAULT_LAYOUT);
    expect(movePanel(DEFAULT_LAYOUT, "negocio", "left")).toBe(DEFAULT_LAYOUT);
    const r = movePanel(DEFAULT_LAYOUT, "negocio", "right");
    expect(r.right[2]).toBe("negocio");
    expect(r.left[2]).toBe("x");
    // Colunas da mesma altura: troca com a da mesma posição.
    expect(movePanel(DEFAULT_LAYOUT, "meta", "left").left[3]).toBe("meta");
    complete(r);
  });

  it("ordem salva corrompida ou antiga vira ordem válida: sem desconhecidas, repetidas ou fixas; seções novas entram", () => {
    complete(normalizeLayout({ left: ["site", "site", "cofundador", "terminal", "conversa"], right: ["docs"] }));
    expect(normalizeLayout({ left: ["site", "site"], right: ["docs"] }).left[0]).toBe("site");
    expect(normalizeLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(normalizeLayout("lixo")).toEqual(DEFAULT_LAYOUT);
    const n = normalizeLayout({ left: ["negocio"], right: ["tarefas"] });
    complete(n);
    expect(Math.abs(n.left.length - n.right.length)).toBeLessThanOrEqual(1);
  });

  it("muitas trocas aleatórias nunca perdem nem duplicam seção", () => {
    let l = DEFAULT_LAYOUT;
    for (let i = 0; i < 500; i++) {
      const a = MOVABLE[(i * 7) % MOVABLE.length], b = MOVABLE[(i * 3 + 1) % MOVABLE.length];
      l = i % 3 ? swapPanels(l, a, b) : movePanel(l, a, (["up", "down", "left", "right"] as const)[i % 4]);
      complete(l);
    }
  });
});
