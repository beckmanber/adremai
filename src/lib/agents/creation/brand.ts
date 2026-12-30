// Verificações determinísticas da identidade visual (D33): logotipo SVG, contraste e fontes.
// O SVG do modelo NUNCA é usado como veio: é lido por um analisador estrito, que recusa tudo o
// que não estiver na lista permitida, e reescrito a partir da árvore validada. Sem script,
// estilo, links, imagens, texto, fontes externas ou referências fora do próprio arquivo.

const ELEMENTS = new Set(["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "linearGradient", "radialGradient", "stop", "title"]);
const ATTRS = new Set([
  "viewBox", "width", "height", "xmlns", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points",
  "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "fill-rule", "clip-rule",
  "opacity", "fill-opacity", "stroke-opacity", "transform", "id", "offset", "stop-color", "stop-opacity", "gradientUnits",
  "gradientTransform", "fx", "fy", "role", "aria-label", "aria-hidden",
]);
const MAX_SVG_BYTES = 12_000;
const MAX_NODES = 120;

export type SvgNode = { name: string; attrs: [string, string][]; children: SvgNode[]; text?: string };
export type SvgCheck = { ok: true; svg: string; nodes: number } | { ok: false; error: string };

// Valores: cor (#hex, nome simples, none, currentColor), url(#id) interno, números e comandos de path.
const COLOR = /^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|none|currentColor|transparent|black|white)$/;
const SAFE_VALUE = /^[0-9a-zA-Z_#.,\s\-+%()]*$/;

function checkValue(name: string, value: string): string | null {
  if (value.length > 4000) return `valor longo demais em ${name}`;
  if (!SAFE_VALUE.test(value)) return `caractere não permitido em ${name}`;
  if (/url\s*\(/i.test(value)) {
    if (!/^url\(#[A-Za-z][\w-]{0,40}\)$/.test(value.trim())) return `referência externa em ${name}`;
    return null;
  }
  if (/(javascript|data|expression|http)/i.test(value)) return `valor proibido em ${name}`;
  if ((name === "fill" || name === "stroke" || name === "stop-color") && !COLOR.test(value.trim())) return `cor inválida em ${name}: ${value}`;
  if (name === "xmlns" && value !== "http://www.w3.org/2000/svg") return "namespace inválido";
  return null;
}

/** Analisador estrito: só elementos e atributos permitidos, sem comentários, CDATA, DOCTYPE ou entidades. */
function parseSvg(src: string): { ok: true; root: SvgNode; nodes: number } | { ok: false; error: string } {
  if (src.length > MAX_SVG_BYTES) return { ok: false, error: `SVG maior que ${MAX_SVG_BYTES} bytes` };
  if (/<!|<\?|&/.test(src.replace(/^<\?xml[^>]*\?>/, ""))) return { ok: false, error: "comentário, DOCTYPE, instrução ou entidade não permitidos" };
  let i = 0;
  let nodes = 0;
  const stack: SvgNode[] = [];
  let root: SvgNode | null = null;
  const s = src.replace(/^<\?xml[^>]*\?>/, "").trim();
  // xmlns é o único atributo cujo valor precisa de ":" e "/"; o resto passa por checkValue.
  while (i < s.length) {
    if (s[i] !== "<") {
      const next = s.indexOf("<", i);
      const text = s.slice(i, next < 0 ? s.length : next);
      const parent = stack[stack.length - 1];
      if (text.trim()) {
        if (parent?.name !== "title" || text.length > 120 || /[<>]/.test(text)) return { ok: false, error: "texto fora de <title>" };
        parent.text = text.trim();
      }
      i = next < 0 ? s.length : next;
      continue;
    }
    if (s[i + 1] === "/") {
      const end = s.indexOf(">", i);
      if (end < 0) return { ok: false, error: "tag de fechamento incompleta" };
      const name = s.slice(i + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) return { ok: false, error: `fechamento inesperado: ${name}` };
      i = end + 1;
      continue;
    }
    // Aspas duplas ou simples (B2, 14/11/2026: dentro de JSON o modelo usa aspas simples e o SVG inteiro era
    // recusado). O valor passa pelo mesmo checkValue (que não aceita aspas) e a saída é sempre reescrita.
    const m = /^<([A-Za-z][A-Za-z0-9]*)((?:\s+[A-Za-z][\w:-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(s.slice(i));
    if (!m) return { ok: false, error: `marcação inválida perto de: ${s.slice(i, i + 40)}` };
    const [whole, name, rawAttrs, selfClose] = m;
    if (!ELEMENTS.has(name)) return { ok: false, error: `elemento não permitido: ${name}` };
    if (++nodes > MAX_NODES) return { ok: false, error: `mais de ${MAX_NODES} elementos` };
    const attrs: [string, string][] = [];
    for (const a of rawAttrs.matchAll(/([A-Za-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const an = a[1];
      const av = a[2] ?? a[3];
      if (!ATTRS.has(an)) return { ok: false, error: `atributo não permitido: ${an}` };
      if (an !== "xmlns") {
        const err = checkValue(an, av);
        if (err) return { ok: false, error: err };
      } else if (av !== "http://www.w3.org/2000/svg") {
        return { ok: false, error: "namespace inválido" };
      }
      attrs.push([an, av]);
    }
    const node: SvgNode = { name, attrs, children: [] };
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else if (root) return { ok: false, error: "mais de um elemento raiz" };
    else root = node;
    if (!selfClose) stack.push(node);
    i += whole.length;
  }
  if (stack.length) return { ok: false, error: "elemento sem fechamento" };
  if (!root || root.name !== "svg") return { ok: false, error: "a raiz precisa ser <svg>" };
  if (!root.attrs.some(([k]) => k === "viewBox")) return { ok: false, error: "<svg> sem viewBox" };
  return { ok: true, root, nodes };
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function serialize(n: SvgNode): string {
  const attrs = n.attrs.filter(([k]) => k !== "xmlns").map(([k, v]) => ` ${k}="${esc(v)}"`).join("");
  const ns = n.name === "svg" ? ' xmlns="http://www.w3.org/2000/svg"' : "";
  const inner = (n.text ? esc(n.text) : "") + n.children.map(serialize).join("");
  return inner ? `<${n.name}${ns}${attrs}>${inner}</${n.name}>` : `<${n.name}${ns}${attrs}/>`;
}

/** Valida e reescreve o SVG a partir da árvore aceita (o texto original nunca é servido). */
export function sanitizeSvg(src: string): SvgCheck {
  const p = parseSvg(src.trim());
  if (!p.ok) return p;
  const drawn = (n: SvgNode): number => (["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"].includes(n.name) ? 1 : 0) + n.children.reduce((a, c) => a + drawn(c), 0);
  if (drawn(p.root) === 0) return { ok: false, error: "SVG sem nenhuma forma desenhada" };
  return { ok: true, svg: serialize(p.root), nodes: p.nodes };
}

// --- Cor e contraste (WCAG 2.1) --------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number | null {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  if (!x || !y) return null;
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return Math.round(((l1 + 0.05) / (l2 + 0.05)) * 100) / 100;
}

/** Texto sobre a cor (botão): branco ou quase preto, o que tiver mais contraste. */
export function textOn(bg: string): { color: string; ratio: number } {
  const white = contrast("#ffffff", bg) ?? 0;
  const dark = contrast("#111111", bg) ?? 0;
  return white >= dark ? { color: "#ffffff", ratio: white } : { color: "#111111", ratio: dark };
}

// --- Fontes ------------------------------------------------------------------------------------

/**
 * Fontes permitidas: famílias com licença SIL Open Font License (podem ser empacotadas no site,
 * sem carregar de servidor de terceiros, o que exporia o IP do visitante). Pilha de reserva do sistema.
 */
export const FONTS: Record<string, { category: "sans" | "serif" | "mono" | "display"; fallback: string }> = {
  "Inter": { category: "sans", fallback: "system-ui, sans-serif" },
  "Manrope": { category: "sans", fallback: "system-ui, sans-serif" },
  "Space Grotesk": { category: "sans", fallback: "system-ui, sans-serif" },
  "IBM Plex Sans": { category: "sans", fallback: "system-ui, sans-serif" },
  "DM Sans": { category: "sans", fallback: "system-ui, sans-serif" },
  "Sora": { category: "sans", fallback: "system-ui, sans-serif" },
  "Outfit": { category: "sans", fallback: "system-ui, sans-serif" },
  "Plus Jakarta Sans": { category: "sans", fallback: "system-ui, sans-serif" },
  "Work Sans": { category: "sans", fallback: "system-ui, sans-serif" },
  "Figtree": { category: "sans", fallback: "system-ui, sans-serif" },
  "Archivo": { category: "sans", fallback: "system-ui, sans-serif" },
  "Rubik": { category: "sans", fallback: "system-ui, sans-serif" },
  "IBM Plex Serif": { category: "serif", fallback: "Georgia, serif" },
  "Source Serif 4": { category: "serif", fallback: "Georgia, serif" },
  "Fraunces": { category: "serif", fallback: "Georgia, serif" },
  "Lora": { category: "serif", fallback: "Georgia, serif" },
  "DM Serif Display": { category: "display", fallback: "Georgia, serif" },
  "Playfair Display": { category: "display", fallback: "Georgia, serif" },
  "JetBrains Mono": { category: "mono", fallback: "ui-monospace, monospace" },
  "IBM Plex Mono": { category: "mono", fallback: "ui-monospace, monospace" },
};
export const FONT_NAMES = Object.keys(FONTS);
export const fontStack = (name: string) => `"${name}", ${FONTS[name]?.fallback ?? "system-ui, sans-serif"}`;
