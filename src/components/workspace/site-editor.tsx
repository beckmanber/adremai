"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "./api";

// Editor do site DENTRO da prévia (fundador, 27/11/2026): clica num texto e escreve; formata (negrito, itálico,
// alinhamento, tamanho); escolhe o destino dos links; exclui ou duplica blocos e seções; cria seção de texto; muda
// a ordem; desfaz. No fim, "Salvar alterações". A página editável é montada pelo painel no próprio domínio (o site
// publicado está em outra origem), sem script e sem rede. Cada elemento traz data-node com a chave estável que o
// servidor usa; o painel envia as operações na ordem em que foram feitas e o servidor refaz tudo na árvore do
// design, valida com as mesmas regras do design gerado, constrói, testa e publica. A atual fica no ar até lá.
//
// Fundador, 28/11/2026: ⌘Z / ⌘⇧Z (Ctrl+Z / Ctrl+Y) desfazem e refazem tudo, inclusive a digitação, como num editor
// comum; ⌘B e ⌘I formatam. Com um trecho selecionado, negrito e itálico valem só para ele; sem seleção, para o
// texto inteiro. O trecho vai ao servidor como lista de trechos (texto + negrito/itálico), nunca como HTML.

type Op =
  | { op: "texto"; node: string; text: string }
  | { op: "trechos"; node: string; runs: Run[] }
  | { op: "estilo"; node: string; estilo: Style }
  | { op: "link"; node: string; href: string }
  | { op: "excluir"; node: string }
  | { op: "duplicar"; node: string; novo: string; id?: string }
  | { op: "nova_secao"; novo: string; id: string };
type Style = { alinhar?: "inicio" | "centro" | "fim"; tamanho?: "menor" | "maior"; negrito?: boolean; italico?: boolean };
type Run = { text: string; negrito?: boolean; italico?: boolean };
type Sel = { field?: string; item?: string; section?: string; link?: string; locked: boolean; itemLocked: boolean; cls: string[] };

const PAGES: [string, string][] = [["/", "Início"], ["/contato", "Contato"], ["/privacidade", "Privacidade"], ["/termos", "Termos de uso"], ["/cookies", "Cookies"], ["/seus-dados", "Seus dados"], ["/acessibilidade", "Acessibilidade"]];
const NEW_TEXT = { titulo: "Título da nova seção", texto: "Escreva aqui o texto desta seção." };
const EMPTY: Sel = { locked: true, itemLocked: true, cls: [] };
const edClasses = (el: Element) => Array.from(el.classList).filter((c) => c.startsWith("ed-")).sort();
const baseClass = (el: Element) => el.className.replace(/\bed-\S+/g, "").trim();

// --- Trechos: o texto de um campo como caracteres com negrito/itálico -----------------------------------------
type Ch = { ch: string; b: boolean; i: boolean };
type Caret = { key: string; start: number; end: number };
type Snap = { html: string; ops: Op[]; counter: number; caret: Caret | null };
const BOLD = new Set(["STRONG", "B"]);
const ITALIC = new Set(["EM", "I"]);
/** Campo que aceita trechos: não tem outro campo dentro. */
const plainField = (el: HTMLElement) => !el.querySelector("[data-node]");
function charsOf(root: Node): Ch[] {
  const out: Ch[] = [];
  const walk = (n: Node, b: boolean, i: boolean) => {
    if (n.nodeType === 3) { for (const ch of n.nodeValue ?? "") out.push({ ch: ch === "\u00a0" ? " " : ch, b, i }); return; }
    if (n.nodeType !== 1) return;
    const tag = (n as Element).tagName;
    if (tag === "BR") { out.push({ ch: "\n", b, i }); return; }
    n.childNodes.forEach((c) => walk(c, b || BOLD.has(tag), i || ITALIC.has(tag)));
  };
  root.childNodes.forEach((c) => walk(c, false, false));
  return out;
}
/** Posição (em caracteres) de um ponto da seleção dentro do campo. */
function offsetOf(el: HTMLElement, node: Node, off: number): number {
  if (!el.contains(node)) return node.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING ? 0 : charsOf(el).length;
  const r = el.ownerDocument.createRange();
  r.selectNodeContents(el);
  r.setEnd(node, off);
  return charsOf(r.cloneContents()).length;
}
/** Ponto do DOM na posição k (inverso de offsetOf). */
function pointAt(el: HTMLElement, k: number): [Node, number] {
  let left = k;
  let found: [Node, number] | null = null;
  const walk = (n: Node) => {
    if (found) return;
    if (n.nodeType === 3) { const l = n.nodeValue?.length ?? 0; if (left <= l) found = [n, left]; else left -= l; return; }
    if ((n as Element).tagName === "BR") { if (left === 0) found = [n.parentNode!, Array.from(n.parentNode!.childNodes).indexOf(n as ChildNode)]; else left -= 1; return; }
    n.childNodes.forEach(walk);
  };
  el.childNodes.forEach(walk);
  return found ?? [el, el.childNodes.length];
}
function place(el: HTMLElement, start: number, end: number) {
  const [a, ao] = pointAt(el, start);
  const [b, bo] = pointAt(el, end);
  el.ownerDocument.getSelection()?.setBaseAndExtent(a, ao, b, bo);
}
/** Remonta o campo a partir dos caracteres: texto, <strong>, <em> e <strong><em>. */
function paint(el: HTMLElement, chars: Ch[]) {
  const d = el.ownerDocument;
  el.replaceChildren();
  for (let k = 0; k < chars.length;) {
    const { b, i } = chars[k];
    let t = "";
    while (k < chars.length && chars[k].b === b && chars[k].i === i) t += chars[k++].ch;
    let node: Node = d.createTextNode(t);
    if (i) { const em = d.createElement("em"); em.append(node); node = em; }
    if (b) { const st = d.createElement("strong"); st.append(node); node = st; }
    el.append(node);
  }
}
/** Trechos para o servidor: vizinhos iguais juntos, sem espaço nas pontas. */
function runsOf(el: HTMLElement): Run[] {
  const out: Run[] = [];
  for (const c of charsOf(el)) {
    const last = out.at(-1);
    if (last && !!last.negrito === c.b && !!last.italico === c.i) last.text += c.ch;
    else out.push({ text: c.ch, ...(c.b ? { negrito: true } : {}), ...(c.i ? { italico: true } : {}) });
  }
  if (out[0]) out[0].text = out[0].text.trimStart();
  if (out.at(-1)) out.at(-1)!.text = out.at(-1)!.text.trimEnd();
  return out.filter((r) => r.text);
}
const hasInline = (el: HTMLElement) => Array.from(el.querySelectorAll("*")).some((x) => x.tagName !== "BR");

function styleOf(cls: string[]): Style {
  const s: Style = {};
  for (const a of ["inicio", "centro", "fim"] as const) if (cls.includes(`ed-alinhar-${a}`)) s.alinhar = a;
  if (cls.includes("ed-menor")) s.tamanho = "menor";
  if (cls.includes("ed-maior")) s.tamanho = "maior";
  if (cls.includes("ed-negrito")) s.negrito = true;
  if (cls.includes("ed-regular")) s.negrito = false;
  if (cls.includes("ed-italico")) s.italico = true;
  return s;
}

export function SiteTextEditor({ companyId, name, onClose, onSaved }: { companyId: string; name: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const original = useRef(new Map<string, { text: string; cls: string; runs: string; rich: boolean }>());
  const ops = useRef<Op[]>([]);
  const counter = useRef(0);
  const history = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  /** Digitação em curso (um passo de desfazer por sequência, como nos editores) e última seleção num campo. */
  const typing = useRef<{ key: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const caret = useRef<Caret | null>(null);
  /** Ações com o estado atual, para os atalhos de teclado (os ouvintes são presos uma vez só). */
  const act = useRef({ undo: () => {}, redo: () => {}, bold: () => {}, italic: () => {}, typed: ((() => {}) as (k?: string) => void), track: () => {} });
  const clean = useRef<() => void>(() => {});
  const [sel, setSel] = useState<Sel>(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  /** Negrito/itálico do trecho selecionado (para o botão aparecer ligado). */
  const [fmt, setFmt] = useState({ b: false, i: false });
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  /** A página não pode ser editada agora (ex.: versão nova em construção): mostra o motivo, não uma tela em branco. */
  const [blocked, setBlocked] = useState("");
  /** Posição da seção selecionada e destinos de link (calculados nos eventos, não na renderização). */
  const [pos, setPos] = useState({ up: false, down: false });
  const [targets, setTargets] = useState<[string, string][]>([]);

  useEffect(() => {
    dialog.current?.showModal();
    // Atalhos também com o foco no painel (depois de clicar num botão da barra).
    const onKey = (e: KeyboardEvent) => { if (shortcut(e)) e.preventDefault(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); clean.current(); };
  }, []);

  /** ⌘Z/Ctrl+Z desfaz, ⌘⇧Z/Ctrl+Y refaz, ⌘B negrito, ⌘I itálico. true = o atalho foi tratado aqui. */
  function shortcut(e: KeyboardEvent): boolean {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
    const k = e.key.toLowerCase();
    if (k === "z") { if (e.shiftKey) act.current.redo(); else act.current.undo(); return true; }
    if (k === "y" && !e.shiftKey) { act.current.redo(); return true; }
    if (k === "b" && !e.shiftKey) { act.current.bold(); return true; }
    if (k === "i" && !e.shiftKey) { act.current.italic(); return true; }
    return false;
  }

  const doc = () => frame.current?.contentDocument ?? null;
  const byKey = (k?: string) => (k ? doc()?.querySelector<HTMLElement>(`[data-node="${CSS.escape(k)}"]`) ?? null : null);
  const sections = () => Array.from(doc()?.querySelectorAll<HTMLElement>("[data-section]") ?? []);
  const hasH1 = (el: Element | null) => !!el && (el.tagName === "H1" || !!el.querySelector("h1"));

  function close(force = false) {
    if (!force && (saving || (dirty && !window.confirm("Descartar as alterações desta edição?")))) return;
    clean.current();
    dialog.current?.close();
    onClose();
  }

  /** Bloco repetido mais próximo (cartão, item de lista, pergunta); sem repetição, o próprio texto. */
  function itemOf(field: HTMLElement): HTMLElement {
    for (let c: HTMLElement | null = field; c && !c.hasAttribute("data-section"); c = c.parentElement) {
      const p = c.parentElement;
      if (!p || !c.dataset.node) continue;
      const me = c;
      if (Array.from(p.children).filter((x) => x.tagName === me.tagName && baseClass(x) === baseClass(me)).length >= 2) return c;
    }
    return field;
  }

  function position(key?: string) {
    const list = sections();
    const i = list.findIndex((el) => el.dataset.node === key);
    if (i < 0 || hasH1(list[i])) return { up: false, down: false };
    return { up: i > 0 && !hasH1(list[i - 1]), down: i < list.length - 1 };
  }

  function linkTargets(): [string, string][] {
    const secs = sections().filter((s) => s.id).map((s): [string, string] => [`#${s.id}`, `Seção: ${(s.querySelector("h1,h2,h3")?.textContent ?? s.id).trim().slice(0, 40)}`]);
    return [...secs, ...PAGES.map(([v, l]): [string, string] => [v, `Página: ${l}`])];
  }

  function select(target: EventTarget | null) {
    const d = doc();
    if (!d) return;
    d.querySelectorAll("[data-selected],[data-item]").forEach((x) => { x.removeAttribute("data-selected"); x.removeAttribute("data-item"); });
    const el = target && d.defaultView && target instanceof d.defaultView.HTMLElement ? target : null;
    const field = el?.closest<HTMLElement>("[data-field]") ?? undefined;
    const section = el?.closest<HTMLElement>("[data-section]") ?? undefined;
    const item = field && section ? itemOf(field) : undefined;
    section?.setAttribute("data-selected", "");
    item?.setAttribute("data-item", "");
    setSel({
      field: section ? field?.dataset.node : undefined, item: item?.dataset.node, section: section?.dataset.node,
      link: section && field?.tagName === "A" ? field.getAttribute("href") ?? "" : undefined,
      locked: hasH1(section ?? null), itemLocked: !item || hasH1(item) || item === section, cls: field ? edClasses(field) : [],
    });
    setPos(position(section?.dataset.node));
    if (field?.tagName === "A") setTargets(linkTargets());
  }

  function prepare(root: ParentNode) {
    root.querySelectorAll<HTMLElement>("[data-field]").forEach((el) => {
      el.contentEditable = "plaintext-only";
      el.setAttribute("tabindex", "0");
    });
  }

  function attach() {
    clean.current();
    const d = doc();
    if (!d?.body?.hasAttribute("data-edition") || !d.querySelector("[data-field]")) {
      const msg = (() => { try { return String(JSON.parse(d?.body?.innerText ?? "").message ?? ""); } catch { return ""; } })();
      setBlocked(msg || "Este site ainda não tem textos editáveis.");
      return;
    }
    const style = d.createElement("style");
    style.textContent = "[data-field]{outline:1px dashed #c67252;outline-offset:3px;cursor:text;overflow-wrap:anywhere}[data-field]:focus{outline:2px solid #d97757}"
      + "[data-selected]{box-shadow:0 0 0 2px #d97757}[data-item]:not([data-section]){box-shadow:0 0 0 2px #8fb3a0;border-radius:2px}";
    d.head.append(style);
    original.current = new Map();
    d.querySelectorAll<HTMLElement>("[data-field]").forEach((el) => original.current.set(el.dataset.node!, {
      text: plainField(el) ? runsOf(el).map((r) => r.text).join("") : el.innerText.trim(), cls: edClasses(el).join(" "),
      runs: JSON.stringify(runsOf(el)), rich: hasInline(el),
    }));
    prepare(d);
    const onSelect = (e: Event) => {
      if (e.type === "click" && (e.target as Element).closest?.("a")) e.preventDefault(); // nada navega dentro da edição
      select(e.target);
    };
    const block = (e: Event) => e.preventDefault();
    const input = () => setDirty(true);
    const onKey = (e: KeyboardEvent) => { if (shortcut(e)) e.preventDefault(); };
    // Desfazer/refazer e formatação pelo menu Editar do navegador também passam pelo histórico do editor.
    const before = (e: InputEvent) => {
      const t = e.inputType;
      if (t === "historyUndo" || t === "historyRedo") { e.preventDefault(); if (t === "historyUndo") act.current.undo(); else act.current.redo(); return; }
      if (t === "formatBold" || t === "formatItalic") { e.preventDefault(); if (t === "formatBold") act.current.bold(); else act.current.italic(); return; }
      if (t.startsWith("format")) { e.preventDefault(); return; } // sublinhado, cor etc. não existem no site
      act.current.typed((e.target as Element | null)?.closest?.<HTMLElement>("[data-field]")?.dataset.node);
    };
    const track = () => act.current.track();
    d.addEventListener("focusin", onSelect);
    d.addEventListener("click", onSelect);
    d.addEventListener("submit", block, true);
    d.addEventListener("input", input);
    d.addEventListener("keydown", onKey);
    d.addEventListener("beforeinput", before);
    d.addEventListener("selectionchange", track);
    clean.current = () => {
      d.removeEventListener("focusin", onSelect);
      d.removeEventListener("click", onSelect);
      d.removeEventListener("submit", block, true);
      d.removeEventListener("input", input);
      d.removeEventListener("keydown", onKey);
      d.removeEventListener("beforeinput", before);
      d.removeEventListener("selectionchange", track);
    };
  }

  const snap = (d: Document): Snap => ({ html: d.body.innerHTML, ops: [...ops.current], counter: counter.current, caret: caret.current });
  const endTyping = () => { if (typing.current) clearTimeout(typing.current.timer); typing.current = null; };
  /** Guarda o estado atual como um passo de "Desfazer" (e apaga o "Refazer", como nos editores). */
  function checkpoint(d: Document) {
    history.current.push(snap(d));
    if (history.current.length > 100) history.current.shift();
    future.current = [];
    setCanUndo(true);
    setCanRedo(false);
  }

  /** Toda mudança feita pelos botões passa por aqui: um passo de desfazer e a edição marcada como alterada. */
  function change(fn: (d: Document) => void) {
    const d = doc();
    if (!d || saving) return;
    endTyping();
    checkpoint(d);
    fn(d);
    setDirty(true);
  }

  /** Digitação: o primeiro caractere de cada sequência (pausa de 1 s ou outro texto) abre um passo de desfazer. */
  function typed(key?: string) {
    const d = doc();
    if (!d || !key || saving) return;
    if (typing.current?.key !== key) { endTyping(); checkpoint(d); }
    if (typing.current) clearTimeout(typing.current.timer);
    typing.current = { key, timer: setTimeout(() => { typing.current = null; }, 1000) };
  }

  function restore(d: Document, s: Snap) {
    d.body.innerHTML = s.html;
    ops.current = s.ops;
    counter.current = s.counter;
    select(null);
    const el = s.caret && byKey(s.caret.key);
    if (el && s.caret) {
      el.focus({ preventScroll: true });
      place(el, s.caret.start, s.caret.end);
      el.scrollIntoView({ block: "nearest" });
      caret.current = s.caret;
    }
  }

  function undo() {
    const d = doc();
    if (!d || saving || !history.current.length) return;
    endTyping();
    future.current.push(snap(d));
    restore(d, history.current.pop()!);
    setCanUndo(history.current.length > 0);
    setCanRedo(true);
    setDirty(true);
  }

  function redo() {
    const d = doc();
    if (!d || saving || !future.current.length) return;
    endTyping();
    history.current.push(snap(d));
    restore(d, future.current.pop()!);
    setCanUndo(true);
    setCanRedo(future.current.length > 0);
    setDirty(true);
  }

  /** Seleção atual dentro de um campo (em caracteres), para formatar só o trecho. */
  function track() {
    const d = doc();
    const s = d?.getSelection();
    if (!d || !s?.rangeCount) return;
    const r = s.getRangeAt(0);
    const at = r.commonAncestorContainer;
    const host = (at.nodeType === 1 ? (at as Element) : at.parentElement)?.closest<HTMLElement>("[data-field]");
    if (!host || !plainField(host)) return;
    const start = offsetOf(host, r.startContainer, r.startOffset);
    const end = offsetOf(host, r.endContainer, r.endOffset);
    caret.current = { key: host.dataset.node!, start, end };
    const cs = charsOf(host);
    const part = end > start ? cs.slice(start, end) : cs.slice(Math.max(0, start - 1), start);
    const next = { b: part.length > 0 && part.every((c) => c.b), i: part.length > 0 && part.every((c) => c.i) };
    setFmt((f) => (f.b === next.b && f.i === next.i ? f : next));
  }

  /** Negrito/itálico só no trecho selecionado. false = não há trecho selecionado neste campo. */
  function partial(flag: "b" | "i"): boolean {
    const c = caret.current;
    if (!c || c.key !== sel.field || c.end <= c.start) return false;
    const el = byKey(c.key);
    if (!el || !plainField(el)) return false;
    change(() => {
      const cs = charsOf(el);
      const part = cs.slice(c.start, c.end);
      const on = !part.every((x) => x[flag]);
      part.forEach((x) => { x[flag] = on; });
      paint(el, cs);
      el.focus({ preventScroll: true });
      place(el, c.start, c.end);
    });
    track();
    return true;
  }

  const newKey = (d: Document) => {
    let k = "";
    do k = `n${++counter.current}`; while (d.querySelector(`[data-node="${k}"]`));
    return k;
  };
  const newId = (d: Document, base: string) => {
    const stem = base.replace(/(-copia(-\d+)?)+$/, "").slice(0, 28);
    for (let i = 1; ; i++) {
      const id = i === 1 ? `${stem}-copia` : `${stem}-copia-${i}`;
      if (!d.getElementById(id)) return id;
    }
  };

  function restyle(fn: (el: HTMLElement) => void) {
    const el = byKey(sel.field);
    if (!el) return;
    change(() => fn(el));
    setSel({ ...sel, cls: edClasses(el) });
  }
  const boldAll = () => restyle((el) => {
    const was = Number(getComputedStyle(el).fontWeight) >= 600;
    el.classList.remove("ed-negrito", "ed-regular");
    if ((Number(getComputedStyle(el).fontWeight) >= 600) === was) el.classList.add(was ? "ed-regular" : "ed-negrito");
  });
  const italicAll = () => restyle((el) => el.classList.toggle("ed-italico"));
  const bold = () => { if (sel.field && !partial("b")) boldAll(); };
  const italic = () => { if (sel.field && !partial("i")) italicAll(); };
  act.current = { undo, redo, bold, italic, typed, track };
  const align = (a: "inicio" | "centro" | "fim") => restyle((el) => {
    const on = el.classList.contains(`ed-alinhar-${a}`);
    el.classList.remove("ed-alinhar-inicio", "ed-alinhar-centro", "ed-alinhar-fim");
    if (!on) el.classList.add(`ed-alinhar-${a}`);
  });
  const size = (dir: 1 | -1) => restyle((el) => {
    if (el.classList.contains(dir > 0 ? "ed-menor" : "ed-maior")) el.classList.remove("ed-menor", "ed-maior");
    else el.classList.add(dir > 0 ? "ed-maior" : "ed-menor");
  });

  function setLink(href: string) {
    const el = byKey(sel.field);
    const key = sel.field;
    if (!el || !key) return;
    change(() => {
      el.setAttribute("href", href);
      ops.current.push({ op: "link", node: key, href });
    });
    setSel({ ...sel, link: href });
  }

  function duplicate(key?: string) {
    const src = byKey(key);
    if (!src || !key || hasH1(src)) return;
    change((d) => {
      const isSection = src.hasAttribute("data-section");
      const novo = newKey(d);
      const copy = src.cloneNode(true) as HTMLElement;
      copy.querySelectorAll<HTMLElement>("[data-node]").forEach((x) => { x.dataset.node = `${novo}>${x.dataset.node}`; if (x.dataset.field) x.dataset.field = x.dataset.node; });
      copy.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
      for (const x of [copy, ...Array.from(copy.querySelectorAll("[data-selected],[data-item]"))]) { x.removeAttribute("data-selected"); x.removeAttribute("data-item"); }
      copy.dataset.node = novo;
      if (copy.dataset.field) copy.dataset.field = novo;
      let id: string | undefined;
      if (isSection) { id = newId(d, src.id || "secao"); copy.id = id; copy.dataset.section = id; } else copy.removeAttribute("id");
      src.after(copy);
      ops.current.push({ op: "duplicar", node: key, novo, ...(id ? { id } : {}) });
      copy.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    select(null);
  }

  function remove(key?: string) {
    const el = byKey(key);
    if (!el || !key || hasH1(el)) return;
    if (el.hasAttribute("data-section") && !window.confirm("Excluir esta seção inteira do site?")) return;
    change((d) => {
      // Links do menu e da página para a seção excluída saem junto (o servidor faz o mesmo).
      const ids = [el.id, ...Array.from(el.querySelectorAll("[id]")).map((x) => x.id)].filter(Boolean);
      el.remove();
      for (const id of ids) d.querySelectorAll(`a[href="#${CSS.escape(id)}"]`).forEach((a) => {
        const li = a.parentElement?.tagName === "LI" && a.parentElement.children.length === 1 ? a.parentElement : null;
        (li ?? a).remove();
      });
      ops.current.push({ op: "excluir", node: key });
    });
    select(null);
  }

  function addSection() {
    change((d) => {
      const after = byKey(sel.section) ?? sections().at(-1);
      if (!after) return;
      const novo = newKey(d);
      let id = "nova-secao";
      for (let i = 2; d.getElementById(id); i++) id = `nova-secao-${i}`;
      const s = d.createElement("section");
      s.id = id;
      s.dataset.node = novo;
      s.dataset.section = id;
      const box = d.createElement("div");
      box.className = d.body.dataset.prose ?? "";
      box.dataset.node = `${novo}.0`;
      const h2 = d.createElement("h2");
      h2.textContent = NEW_TEXT.titulo;
      const p = d.createElement("p");
      p.textContent = NEW_TEXT.texto;
      [h2, p].forEach((x, i) => { x.dataset.node = `${novo}.0.${i}`; x.dataset.field = x.dataset.node; });
      box.append(h2, p);
      s.append(box);
      after.after(s);
      prepare(s);
      ops.current.push({ op: "nova_secao", novo, id });
      s.scrollIntoView({ block: "center", behavior: "smooth" });
      h2.focus();
    });
  }

  function move(dir: -1 | 1) {
    const list = sections();
    const i = list.findIndex((el) => el.dataset.node === sel.section);
    const n = list[i + dir];
    if (i < 0 || !n || hasH1(list[i]) || hasH1(n)) return;
    change(() => { if (dir < 0) n.before(list[i]); else n.after(list[i]); });
    list[i].scrollIntoView({ block: "nearest" });
    setPos(position(sel.section));
  }

  async function save() {
    const d = doc();
    if (!d || saving) return;
    const isNew = (k: string) => !original.current.has(k);
    const final: Op[] = [...ops.current];
    for (const el of d.querySelectorAll<HTMLElement>("[data-field]")) {
      const k = el.dataset.node!;
      const o = original.current.get(k);
      if (plainField(el)) {
        const runs = runsOf(el);
        const text = runs.map((r) => r.text).join("");
        // Com negrito/itálico em trecho (agora ou antes), o texto vai como trechos; senão, como texto simples.
        if (runs.some((r) => r.negrito || r.italico) || o?.rich || hasInline(el)) { if (!o || JSON.stringify(runs) !== o.runs) final.push({ op: "trechos", node: k, runs }); }
        else if (!o || text !== o.text) final.push({ op: "texto", node: k, text });
      } else {
        const text = el.innerText.replace(/\u00a0/g, " ").trim();
        if (!o || text !== o.text) final.push({ op: "texto", node: k, text });
      }
      const cls = edClasses(el).join(" ");
      if ((isNew(k) && cls) || (!isNew(k) && cls !== original.current.get(k)!.cls)) final.push({ op: "estilo", node: k, estilo: styleOf(edClasses(el)) });
    }
    const order = sections().map((el) => el.dataset.node!);
    setSaving(true);
    setNotice("");
    const r = await api(`/api/companies/${companyId}/site/content`, { baseSpecId: d.body.dataset.edition, order, ops: final, confirm: true });
    setSaving(false);
    if (!r.ok) return setNotice(r.message);
    setDirty(false);
    close(true);
    onSaved("Alterações salvas. Estou testando e publicando a nova versão; ela entra no ar em alguns minutos. Até lá, a versão atual continua no ar.");
  }

  const on = (c: string) => sel.cls.includes(c);
  const noText = saving || !sel.field;
  const hint = !sel.section ? "Clique num texto para editar. Os botões acima agem sobre o que estiver selecionado."
    : sel.field ? "Escreva direto no texto. Selecione um trecho para negrito (⌘B) ou itálico (⌘I) só nele; ⌘Z desfaz e ⌘⇧Z refaz." : "Seção selecionada.";

  return (
    <div className="site-browser">
      <dialog ref={dialog} className="site-lightbox" aria-label="Editar o site" onCancel={(e) => { e.preventDefault(); close(); }}>
        <header className="preview-tools">
          <strong>Editar site · {name}</strong>
          <button title="Desfazer (⌘Z)" disabled={!canUndo || saving} onClick={undo}>↶ Desfazer</button>
          <button title="Refazer (⌘⇧Z)" disabled={!canRedo || saving} onClick={redo}>↷ Refazer</button>
          <button className="preview-save" disabled={!dirty || saving} onClick={save}>{saving ? "Salvando…" : "Salvar alterações"}</button>
          <button disabled={saving} onClick={() => close()}>Cancelar ×</button>
        </header>
        {blocked && (
          <div className="edit-blocked" role="status">
            <p>{blocked}</p>
            <button onClick={() => close(true)}>Fechar</button>
          </div>
        )}
        <div className="edit-tools" role="toolbar" aria-label="Ferramentas de edição" hidden={!!blocked}>
          <span className="tool-group">
            <small>Texto</small>
            <button aria-label="Negrito" title="Negrito (⌘B): só no trecho selecionado, ou no texto todo" aria-pressed={on("ed-negrito") || fmt.b} disabled={noText} onClick={bold}><b>N</b></button>
            <button aria-label="Itálico" title="Itálico (⌘I): só no trecho selecionado, ou no texto todo" aria-pressed={on("ed-italico") || fmt.i} disabled={noText} onClick={italic}><i>I</i></button>
            <button aria-label="Alinhar à esquerda" aria-pressed={on("ed-alinhar-inicio")} disabled={noText} onClick={() => align("inicio")}>⇤</button>
            <button aria-label="Centralizar" aria-pressed={on("ed-alinhar-centro")} disabled={noText} onClick={() => align("centro")}>↔</button>
            <button aria-label="Alinhar à direita" aria-pressed={on("ed-alinhar-fim")} disabled={noText} onClick={() => align("fim")}>⇥</button>
            <button aria-label="Diminuir texto" aria-pressed={on("ed-menor")} disabled={noText} onClick={() => size(-1)}>A−</button>
            <button aria-label="Aumentar texto" aria-pressed={on("ed-maior")} disabled={noText} onClick={() => size(1)}>A+</button>
            {sel.link !== undefined && (
              <label className="link-pick">Leva para
                <select value={sel.link} disabled={saving} onChange={(e) => setLink(e.target.value)}>
                  {!targets.some(([v]) => v === sel.link) && <option value={sel.link}>{sel.link || "—"}</option>}
                  {targets.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            )}
          </span>
          <span className="tool-group">
            <small>Bloco</small>
            <button disabled={saving || sel.itemLocked} onClick={() => duplicate(sel.item)}>Duplicar</button>
            <button disabled={saving || sel.itemLocked} onClick={() => remove(sel.item)}>Excluir</button>
          </span>
          <span className="tool-group">
            <small>Seção</small>
            <button aria-label="Subir seção" disabled={saving || !pos.up} onClick={() => move(-1)}>↑</button>
            <button aria-label="Descer seção" disabled={saving || !pos.down} onClick={() => move(1)}>↓</button>
            <button disabled={saving || !sel.section || sel.locked} onClick={() => duplicate(sel.section)}>Duplicar</button>
            <button disabled={saving || !sel.section || sel.locked} onClick={() => remove(sel.section)}>Excluir</button>
            <button disabled={saving} onClick={addSection}>+ Nova seção</button>
          </span>
        </div>
        {!blocked && <p className="edit-hint">{hint}</p>}
        {notice && <p role="status">{notice}</p>}
        <iframe ref={frame} onLoad={attach} title="Página editável" src={`/api/companies/${companyId}/site/editable`}
          // allow-scripts: sem ele o Safari não entrega os cliques da página ao painel. Nenhum script roda nela: a
          // resposta tem CSP script-src 'none', e o HTML é montado pelo template T1 com todo texto escapado.
          sandbox="allow-same-origin allow-scripts" referrerPolicy="no-referrer" style={blocked ? { display: "none" } : saving ? { pointerEvents: "none" } : undefined} />
      </dialog>
    </div>
  );
}
