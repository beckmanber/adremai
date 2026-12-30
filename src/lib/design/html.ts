import { SLOTS, TAGS, VOID, type MarkupNode, type SlotName } from "./contract";

// HTML restrito do agente de site → árvore do design (D41). Modelos escrevem HTML melhor do que JSON
// aninhado; este analisador aceita só o subconjunto permitido e recusa todo o resto (comentário,
// DOCTYPE, script, entidades desconhecidas, atributos sem aspas duplas). O resultado ainda passa
// por validateTree. Espaços reservados: <slot name="form"></slot>. Texto misturado com elementos
// vira <span> sem classe (a ordem do conteúdo é preservada). Função pura.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", "#39": "'", apos: "'", nbsp: " " };
const MAX_HTML = 120_000;

export type HtmlResult = { ok: true; nodes: MarkupNode[] } | { ok: false; error: string };

function decode(s: string): string | null {
  let bad = false;
  const out = s.replace(/&([a-z0-9#]+);/gi, (_, n: string) => {
    const v = ENTITIES[n.toLowerCase()];
    if (v === undefined) bad = true;
    return v ?? "";
  });
  return bad || /&(?![a-z0-9#]+;)/i.test(s.replace(/&([a-z0-9#]+);/gi, "")) ? null : out;
}

type Open = { tag: string; node: Exclude<MarkupNode, { slot: SlotName }>; parts: (MarkupNode | string)[] };

export function parseHtml(src: string): HtmlResult {
  if (typeof src !== "string") return { ok: false, error: "não é texto" };
  if (src.length > MAX_HTML) return { ok: false, error: `HTML acima de ${MAX_HTML} caracteres` };
  if (/<!|<\?/.test(src)) return { ok: false, error: "comentário, DOCTYPE ou instrução não permitidos" };
  const root: Open = { tag: "#root", node: { tag: "div" }, parts: [] };
  const stack: Open[] = [root];
  let i = 0;
  const INLINE = new Set(["a", "strong", "em", "span", "small", "br"]);
  const isInline = (p: MarkupNode | string | undefined) => typeof p === "string" || (!!p && !("slot" in p) && INLINE.has(p.tag)) || (!!p && "slot" in p);
  const finish = (o: Open): void => {
    const parts = o.parts.map((p) => (typeof p === "string" ? p.replace(/\s+/g, " ") : p));
    if (parts.every((p) => typeof p === "string")) {
      const text = (parts as string[]).join("").trim();
      if (text) o.node.text = text;
      return;
    }
    const kids: MarkupNode[] = [];
    parts.forEach((p, k) => {
      if (typeof p !== "string") { kids.push(p); return; }
      // Espaço só entre elementos inline (mantém "texto <strong>x</strong> mais"); nas bordas de blocos, cai.
      const keepLeft = isInline(parts[k - 1]) && k > 0;
      const keepRight = isInline(parts[k + 1]) && k < parts.length - 1;
      let t = p;
      if (!keepLeft) t = t.trimStart();
      if (!keepRight) t = t.trimEnd();
      if (t.trim() === "" && !(keepLeft && keepRight && t === " ")) return;
      kids.push({ tag: "span", text: t });
    });
    if (kids.length) o.node.children = kids;
  };
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt !== i) {
      const raw = src.slice(i, lt < 0 ? src.length : lt);
      if (/>/.test(raw)) return { ok: false, error: "caractere > solto no texto" };
      const text = decode(raw);
      if (text === null) return { ok: false, error: "entidade não permitida" };
      stack[stack.length - 1].parts.push(text);
      i = lt < 0 ? src.length : lt;
      continue;
    }
    if (src[i + 1] === "/") {
      const m = /^<\/([a-z][a-z0-9]*)\s*>/.exec(src.slice(i));
      if (!m) return { ok: false, error: "fechamento inválido" };
      const top = stack.pop();
      if (!top || top.tag !== m[1]) return { ok: false, error: `fechamento inesperado: </${m[1]}>` };
      if (top.tag !== "slot") finish(top);
      i += m[0].length;
      continue;
    }
    const m = /^<([a-z][a-z0-9]*)((?:\s+[a-z][a-z0-9-]*="[^"<>]*")*)\s*(\/?)>/.exec(src.slice(i));
    if (!m) return { ok: false, error: `marcação inválida perto de: ${src.slice(i, i + 40)}` };
    const [whole, tag, rawAttrs, selfClose] = m;
    const attrs: Record<string, string> = {};
    for (const a of rawAttrs.matchAll(/([a-z][a-z0-9-]*)="([^"]*)"/g)) {
      const v = decode(a[2]);
      if (v === null) return { ok: false, error: "entidade não permitida em atributo" };
      if (a[1] in attrs) return { ok: false, error: `atributo repetido: ${a[1]}` };
      attrs[a[1]] = v;
    }
    i += whole.length;
    if (tag === "slot") {
      const name = attrs.name as SlotName;
      if (Object.keys(attrs).length !== 1 || !SLOTS.has(name)) return { ok: false, error: `slot inválido: ${attrs.name ?? ""}` };
      stack[stack.length - 1].parts.push({ slot: name });
      if (!selfClose) stack.push({ tag: "slot", node: { tag: "div" }, parts: [] });
      continue;
    }
    if (!TAGS.has(tag)) return { ok: false, error: `tag não permitida: <${tag}>` };
    const node: Exclude<MarkupNode, { slot: SlotName }> = { tag };
    if (attrs.class !== undefined) { node.class = attrs.class.trim().replace(/\s+/g, " "); delete attrs.class; }
    if (attrs.id !== undefined) { node.id = attrs.id; delete attrs.id; }
    if (Object.keys(attrs).length) node.attrs = attrs;
    stack[stack.length - 1].parts.push(node);
    if (!VOID.has(tag) && !selfClose) stack.push({ tag, node, parts: [] });
  }
  if (stack.length !== 1) return { ok: false, error: `elemento não fechado: <${stack[stack.length - 1].tag}>` };
  const parts = root.parts.filter((p) => typeof p !== "string" || p.trim() !== "");
  if (parts.some((p) => typeof p === "string")) return { ok: false, error: "texto solto fora de elemento" };
  return { ok: true, nodes: parts as MarkupNode[] };
}
