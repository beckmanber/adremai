// Design próprio do site (gerado pelo Adremai): árvore JSON + CSS restrito. Segunda camada de
// validação, independente da plataforma: só tags e atributos permitidos, links internos, imagens do
// próprio site, CSS sem recurso externo nem !important e sem tocar nos elementos de conformidade.
// Todo texto passa por escape(). Sem design válido, o site usa o tema padrão.
import { escape as e } from "./http.mjs";

const TAGS = new Set(["section", "header", "footer", "nav", "div", "span", "p", "h1", "h2", "h3", "h4", "ul", "ol", "li", "a", "strong", "em", "small",
  "figure", "figcaption", "img", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "details", "summary", "hr", "br"]);
const VOID = new Set(["img", "hr", "br"]);
const SLOTS = new Set(["form", "logo", "nome", "legal_links", "contato_email", "ano"]);
const ATTRS = new Set(["aria-label", "aria-hidden", "role", "href", "alt", "src"]);
const ROLES = new Set(["presentation", "list", "listitem", "region", "note", "group", "img"]);
const LINKS = new Set(["/", "/contato", "/privacidade", "/cookies", "/termos", "/seus-dados", "/acessibilidade"]);
const PROTECTED = ["consentimento", "finalidade", "armadilha", "pular", "aviso-rascunho", "legal-links", "selo-ilustrativo", "painel-nav"];
const NAME = /^[a-z][a-z0-9-]{0,40}$/;
const MEDIA = new Set(["font/woff2", "image/webp", "image/png", "image/jpeg"]);
const MAX_ASSET = 384 * 1024;

function fail(msg) {
  throw new Error(`design inválido: ${msg}`);
}

function checkNodes(nodes, ctx, depth = 0) {
  if (!Array.isArray(nodes) || depth > 14) fail("árvore");
  for (const n of nodes) {
    if (++ctx.count > 700) fail("elementos demais");
    if (!n || typeof n !== "object") fail("nó");
    if ("slot" in n) { if (Object.keys(n).length !== 1 || !SLOTS.has(n.slot)) fail("slot"); continue; }
    for (const k of Object.keys(n)) if (!["tag", "class", "id", "attrs", "text", "children"].includes(k)) fail(`chave ${k}`);
    if (!TAGS.has(n.tag)) fail(`tag ${n.tag}`);
    if (n.class != null && (typeof n.class !== "string" || n.class.split(" ").some((c) => !NAME.test(c) || PROTECTED.includes(c)))) fail("classe");
    if (n.id != null && (typeof n.id !== "string" || !NAME.test(n.id))) fail("id");
    if (n.text != null && (typeof n.text !== "string" || n.text.length > 2000)) fail("texto");
    for (const [k, v] of Object.entries(n.attrs ?? {})) {
      if (!ATTRS.has(k) || typeof v !== "string" || v.length > 300) fail(`atributo ${k}`);
      if (k === "href" && !(n.tag === "a" && (LINKS.has(v) || /^#[a-z][a-z0-9-]{0,40}$/.test(v) || (ctx.email && v === `mailto:${ctx.email}`)))) fail("link");
      if (k === "src" && !(n.tag === "img" && /^asset:[a-z0-9-]{1,60}$/.test(v) && ctx.images.has(v.slice(6)))) fail("imagem");
      if (k === "role" && !ROLES.has(v)) fail("role");
      if (k === "aria-hidden" && v !== "true") fail("aria-hidden");
    }
    if (n.children != null) checkNodes(n.children, ctx, depth + 1);
  }
}

export function checkCss(css, images) {
  if (typeof css !== "string" || Buffer.byteLength(css) > 48 * 1024) fail("css");
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/[\\<]|!important|expression\s*\(|javascript:|(?:^|[^\w-])(?:-ms-)?behavior\s*:|-moz-binding|@import|@charset|@namespace|@font-face/i.test(bare)) fail("css: construção proibida");
  for (const m of bare.matchAll(/url\(\s*([^)]*)\)/gi)) {
    const ref = m[1].trim().replace(/^['"]|['"]$/g, "");
    if (!/^asset:[a-z0-9-]{1,60}$/.test(ref) || !images.has(ref.slice(6))) fail("css: url externa");
  }
  for (const c of PROTECTED) if (new RegExp(`\\.${c}(?![a-z0-9-])`).test(bare)) fail(`css: elemento protegido ${c}`);
  for (const m of bare.matchAll(/(^|[;{])\s*content\s*:\s*([^;}]*)/gi)) if (!/^(""|'')$/.test(m[2].trim())) fail("css: content");
  if (/animation(-fill-mode)?\s*:[^;}]*\b(forwards|both)\b/i.test(bare)) fail("css: animação presa");
  // Fora de @keyframes, nada pode esconder conteúdo (links legais, avisos e formulário continuam visíveis).
  const outside = bare.replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/gi, "");
  if (/(^|[;{])\s*(display\s*:\s*none|visibility\s*:\s*(hidden|collapse)|opacity\s*:\s*(0(\.[01]\d*)?|\.[01]\d*)\s*[;}]|font-size\s*:\s*0(px|em|rem|%)?\s*[;}]|clip(-path)?\s*:|text-indent\s*:\s*-)/i.test(outside))
    fail("css: esconde conteúdo");
  if (/(left|top|right|bottom|inset|margin[a-z-]*)\s*:[^;}]*-\d{3,}/i.test(outside) || /transform\s*:[^;}]*scale\(\s*0(\.0\d*)?\s*[,)]/i.test(outside)) fail("css: tira da tela");
  for (const m of bare.matchAll(/@([a-z-]+)/gi)) if (!["media", "supports", "keyframes", "container"].includes(m[1].toLowerCase())) fail(`css: @${m[1]}`);
  return css;
}

/** Valida o design e decodifica os assets (base64 em config/assets/). Lança em qualquer violação. */
export function loadDesign(design, readAsset, email) {
  if (!design || design.version !== 1) fail("versão");
  const assets = new Map();
  for (const a of design.assets ?? []) {
    if (!/^[a-z0-9-]{1,60}$/.test(a.id) || !MEDIA.has(a.mediaType) || !/^[a-z0-9-]{1,60}\.b64$/.test(a.file)) fail("asset");
    if (a.kind === "font" ? a.mediaType !== "font/woff2" || !/^[A-Za-z0-9 ]{1,40}$/.test(a.family ?? "") || !/^\d{3}( \d{3})?$/.test(a.weight ?? "") || !["normal", "italic"].includes(a.style)
      : a.kind !== "image" || a.mediaType === "font/woff2" || typeof a.alt !== "string" || !a.alt.trim()) fail("asset: metadados");
    const data = Buffer.from(readAsset(a.file), "base64");
    if (data.length === 0 || data.length > MAX_ASSET) fail("asset: tamanho");
    assets.set(a.id, { ...a, data });
  }
  const images = new Set([...assets.values()].filter((a) => a.kind === "image").map((a) => a.id));
  const ctx = { count: 0, email, images };
  checkNodes(design.chrome?.header, ctx);
  checkNodes(design.chrome?.footer, ctx);
  checkNodes(design.home, ctx);
  checkCss(design.css, images);
  const t = design.tokens ?? fail("tokens");
  for (const [k, v] of Object.entries(t.cores ?? {})) if (!NAME.test(k) || !/^#[0-9a-fA-F]{6}$/.test(v)) fail("cor");
  if (![t.fonte_titulo, t.fonte_texto].every((f) => typeof f === "string" && /^[A-Za-z0-9 ]{1,40}$/.test(f))) fail("fontes");
  if (!Number.isInteger(t.raio_px) || t.raio_px < 0 || t.raio_px > 24) fail("raio");
  if (!Array.isArray(t.espacamento) || t.espacamento.some((n) => !Number.isInteger(n) || n < 0 || n > 200)) fail("espaçamento");
  if (!NAME.test(design.page?.prose_class ?? "") || !NAME.test(design.page?.form_class ?? "")) fail("page");
  return { spec: design, assets };
}

/** Folha do site: fontes empacotadas, tokens e o CSS do design (asset: → /assets/). */
export function siteCss(d) {
  const t = d.spec.tokens;
  const faces = [...d.assets.values()].filter((a) => a.kind === "font")
    .map((a) => `@font-face{font-family:"${a.family}";src:url(/assets/${a.id}) format("woff2");font-weight:${a.weight};font-style:${a.style};font-display:swap}`);
  const vars = [
    ...Object.entries(t.cores).map(([k, v]) => `--cor-${k}:${v}`),
    `--fonte-titulo:"${t.fonte_titulo}",system-ui,sans-serif`, `--fonte-texto:"${t.fonte_texto}",system-ui,sans-serif`,
    `--raio:${t.raio_px}px`, ...t.espacamento.map((px, i) => `--espaco-${i + 1}:${px}px`),
  ];
  return `${faces.join("\n")}\n:root{${vars.join(";")}}\n${d.spec.css.replace(/url\(\s*['"]?asset:([a-z0-9-]+)['"]?\s*\)/g, "url(/assets/$1)")}`;
}

const attr = (k, v) => ` ${k}="${e(v)}"`;

/**
 * Árvore → HTML. Slots preenchidos pelo runtime (HTML já seguro, gerado aqui). anchorBase: cabeçalho e
 * rodapé fora da home apontam as âncoras da página inicial ("#planos" → "/#planos"), senão o link não leva a nada.
 */
export function renderNodes(nodes, slots, anchorBase = "") {
  return nodes.map((n) => {
    if ("slot" in n) return slots[n.slot] ?? "";
    let a = "";
    if (n.class) a += attr("class", n.class);
    if (n.id) a += attr("id", n.id);
    for (const [k, v] of Object.entries(n.attrs ?? {})) a += attr(k, k === "src" ? `/assets/${v.slice(6)}` : k === "href" && anchorBase && v.startsWith("#") ? `${anchorBase}${v}` : v);
    if (n.tag === "img") a += ' loading="lazy" decoding="async"';
    if (VOID.has(n.tag)) return `<${n.tag}${a}>`;
    return `<${n.tag}${a}>${n.text != null ? e(n.text) : ""}${n.children ? renderNodes(n.children, slots, anchorBase) : ""}</${n.tag}>`;
  }).join("");
}
