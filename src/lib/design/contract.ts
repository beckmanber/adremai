// Contrato do design de site (D41): o que o agente de site escreve é DADO, nunca HTML em texto nem
// script. Uma árvore JSON com lista fechada de tags e atributos e uma folha de CSS restrita. Esta é
// a validação da plataforma; o runtime do site (templates/t1/lib/design.mjs) valida de novo, com
// código próprio, antes de renderizar (defesa em profundidade). Funções puras.

export type SlotName = "form" | "logo" | "nome" | "legal_links" | "contato_email" | "ano";
export type MarkupNode =
  | { slot: SlotName }
  | { tag: string; class?: string; id?: string; attrs?: Record<string, string>; text?: string; children?: MarkupNode[] };

export type DesignAsset = { id: string; kind: "font" | "image"; file: string; mediaType: string; family?: string; weight?: string; style?: string; alt?: string };

export type DesignV1 = {
  version: 1;
  tokens: { cores: Record<string, string>; fonte_titulo: string; fonte_texto: string; raio_px: number; espacamento: number[] };
  css: string;
  chrome: { header: MarkupNode[]; footer: MarkupNode[] };
  home: MarkupNode[];
  page: { prose_class: string; form_class: string };
  painel: { tema: "claro" | "escuro" };
  assets: DesignAsset[];
  /** Ids das seções da home com dados ilustrativos (selo "Dados ilustrativos" obrigatório). */
  ilustrativo: string[];
};

export const TAGS = new Set(["section", "header", "footer", "nav", "div", "span", "p", "h1", "h2", "h3", "h4", "ul", "ol", "li", "a", "strong", "em", "small",
  "figure", "figcaption", "img", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "details", "summary", "hr", "br"]);
export const VOID = new Set(["img", "hr", "br"]);
export const SLOTS = new Set<SlotName>(["form", "logo", "nome", "legal_links", "contato_email", "ano"]);
const ATTRS = new Set(["aria-label", "aria-hidden", "role", "href", "alt", "src"]);
const ROLES = new Set(["presentation", "list", "listitem", "region", "note", "group", "img"]);
const INTERNAL_LINKS = new Set(["/", "/contato", "/privacidade", "/cookies", "/termos", "/seus-dados", "/acessibilidade"]);
const CLASS = /^[a-z][a-z0-9-]{0,40}$/;
const ID = /^[a-z][a-z0-9-]{0,40}$/;
const MAX_NODES = 700;
const MAX_DEPTH = 14;
const MAX_TEXT = 2000;
const MAX_CSS = 48 * 1024;
export const ILLUSTRATIVE_SEAL = "Dados ilustrativos";
/** Classes do runtime que o design não pode estilizar (conformidade, acessibilidade, antispam). */
const PROTECTED_CLASSES = ["consentimento", "finalidade", "armadilha", "pular", "aviso-rascunho", "legal-links", "selo-ilustrativo", "painel-nav"];

export type Issue = { path: string; problem: string };

function checkHref(href: string, email: string | null): boolean {
  if (INTERNAL_LINKS.has(href)) return true;
  if (/^#[a-z][a-z0-9-]{0,40}$/.test(href)) return true;
  return !!email && href === `mailto:${email}`;
}

/** Valida a árvore: tags, atributos, links e imagens internas, limites. */
function validateTree(nodes: unknown, where: string, ctx: { email: string | null; imageIds: Set<string> }, issues: Issue[], counter = { n: 0 }, depth = 0): void {
  if (!Array.isArray(nodes)) { issues.push({ path: where, problem: "deve ser uma lista" }); return; }
  if (depth > MAX_DEPTH) { issues.push({ path: where, problem: "profundidade demais" }); return; }
  nodes.forEach((raw, i) => {
    const p = `${where}[${i}]`;
    if (++counter.n > MAX_NODES) { if (counter.n === MAX_NODES + 1) issues.push({ path: p, problem: `mais de ${MAX_NODES} elementos` }); return; }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) { issues.push({ path: p, problem: "nó inválido" }); return; }
    const n = raw as Record<string, unknown>;
    if ("slot" in n) {
      if (Object.keys(n).length !== 1 || !SLOTS.has(n.slot as SlotName)) issues.push({ path: p, problem: `slot inválido: ${String(n.slot)}` });
      return;
    }
    const allowed = new Set(["tag", "class", "id", "attrs", "text", "children"]);
    for (const k of Object.keys(n)) if (!allowed.has(k)) issues.push({ path: p, problem: `chave não permitida: ${k}` });
    const tag = n.tag;
    if (typeof tag !== "string" || !TAGS.has(tag)) { issues.push({ path: p, problem: `tag não permitida: ${String(tag)}` }); return; }
    if (n.class !== undefined && (typeof n.class !== "string" || !n.class.split(" ").every((c) => CLASS.test(c)) || n.class.split(" ").some((c) => PROTECTED_CLASSES.includes(c)))) {
      issues.push({ path: p, problem: "classe inválida ou reservada" });
    }
    if (n.id !== undefined && (typeof n.id !== "string" || !ID.test(n.id))) issues.push({ path: p, problem: "id inválido" });
    if (n.text !== undefined && (typeof n.text !== "string" || n.text.length > MAX_TEXT)) issues.push({ path: p, problem: "texto inválido" });
    if (VOID.has(tag) && (n.text !== undefined || n.children !== undefined)) issues.push({ path: p, problem: `${tag} não tem conteúdo` });
    const attrs = n.attrs;
    if (attrs !== undefined) {
      if (!attrs || typeof attrs !== "object" || Array.isArray(attrs)) issues.push({ path: p, problem: "attrs inválido" });
      else for (const [k, v] of Object.entries(attrs as Record<string, unknown>)) {
        if (!ATTRS.has(k) || typeof v !== "string" || v.length > 300) { issues.push({ path: p, problem: `atributo não permitido: ${k}` }); continue; }
        if (k === "href" && (tag !== "a" || !checkHref(v, ctx.email))) issues.push({ path: p, problem: `link não permitido: ${v}` });
        if (k === "src" && (tag !== "img" || !/^asset:[a-z0-9-]{1,60}$/.test(v) || !ctx.imageIds.has(v.slice(6)))) issues.push({ path: p, problem: `imagem não permitida: ${v}` });
        if (k === "alt" && tag !== "img") issues.push({ path: p, problem: "alt só em img" });
        if (k === "role" && !ROLES.has(v)) issues.push({ path: p, problem: `role não permitido: ${v}` });
        if (k === "aria-hidden" && v !== "true") issues.push({ path: p, problem: "aria-hidden só \"true\"" });
      }
    }
    if (tag === "img" && (!attrs || typeof (attrs as Record<string, unknown>).src !== "string")) issues.push({ path: p, problem: "img sem src" });
    if (tag === "a" && (!attrs || typeof (attrs as Record<string, unknown>).href !== "string")) issues.push({ path: p, problem: "link sem href" });
    if (n.children !== undefined) validateTree(n.children, `${p}.children`, ctx, issues, counter, depth + 1);
  });
}

// --- CSS ---------------------------------------------------------------------------------------

const CSS_NAMED_COLORS = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse " +
  "chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange " +
  "darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue " +
  "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender " +
  "lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
  "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple " +
  "mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab " +
  "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown " +
  "royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato " +
  "turquoise violet wheat white whitesmoke yellow yellowgreen").split(" "));
const AT_RULES = new Set(["media", "supports", "keyframes", "container"]);

export type CssRule = { selector: string; decls: { prop: string; value: string }[]; at: string | null };

/** Parser mínimo (comentários removidos, chaves balanceadas): regras com seletor e declarações. */
export function parseCss(css: string): { rules: CssRule[]; error: string | null } {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  let i = 0;
  function block(at: string | null, depth: number): string | null {
    while (i < src.length) {
      const open = src.indexOf("{", i);
      const close = src.indexOf("}", i);
      if (close !== -1 && (open === -1 || close < open)) { if (src.slice(i, close).trim()) return "declaração solta"; i = close + 1; return depth === 0 ? "chave fechada sobrando" : null; }
      if (open === -1) return src.slice(i).trim() ? "regra sem chave" : null;
      const head = src.slice(i, open).trim();
      i = open + 1;
      if (head.startsWith("@")) {
        const name = /^@([a-z-]+)/.exec(head)?.[1] ?? "";
        if (!AT_RULES.has(name)) return `@${name} não permitido`;
        const err = name === "keyframes" ? skipKeyframes() : block(head, depth + 1);
        if (err) return err;
        continue;
      }
      const end = src.indexOf("}", i);
      if (end === -1) return "chave não fechada";
      const body = src.slice(i, end);
      if (body.includes("{")) return "bloco aninhado não permitido";
      i = end + 1;
      rules.push({ selector: head, at, decls: body.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
        const k = d.indexOf(":");
        return { prop: d.slice(0, k).trim().toLowerCase(), value: d.slice(k + 1).trim() };
      }) });
    }
    return depth === 0 ? null : "bloco não fechado";
  }
  function skipKeyframes(): string | null {
    let level = 1;
    while (i < src.length && level > 0) { if (src[i] === "{") level++; else if (src[i] === "}") level--; i++; }
    return level === 0 ? null : "@keyframes não fechado";
  }
  const error = block(null, 0);
  return { rules, error };
}

/** Declarações que escondem conteúdo: proibidas no design (protege links legais, avisos e formulário). */
function hides(prop: string, value: string): boolean {
  const v = value.toLowerCase().replace(/\s+/g, " ").trim();
  return (prop === "display" && v === "none") || (prop === "visibility" && /hidden|collapse/.test(v)) || (prop === "opacity" && parseFloat(v) < 0.2)
    || (prop === "font-size" && /^0(px|em|rem|%)?$/.test(v)) || prop === "clip" || prop === "clip-path" || (prop === "text-indent" && v.startsWith("-"))
    || (/^(left|top|right|bottom|inset|margin(-[a-z]+)?)$/.test(prop) && /-\d{3,}/.test(v)) || (prop === "transform" && /scale\(\s*0(\.0\d*)?\s*[,)]/.test(v));
}

/** Segurança e sistema de design no CSS do site. */
export function validateCss(css: unknown, ctx: { imageIds: Set<string>; fontIds: Set<string> }): Issue[] {
  const issues: Issue[] = [];
  const add = (problem: string) => issues.push({ path: "css", problem });
  if (typeof css !== "string") return [{ path: "css", problem: "deve ser texto" }];
  if (Buffer.byteLength(css) > MAX_CSS) add(`acima de ${MAX_CSS} bytes`);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/[\\<]/.test(bare)) add("caractere não permitido (\\ ou <)");
  if (/!important/i.test(bare)) add("!important não permitido");
  // behavior/-ms-behavior (HTC do IE) barrados; scroll-behavior e overscroll-behavior são CSS legítimo.
  if (/expression\s*\(|javascript:|(?:^|[^\w-])(?:-ms-)?behavior\s*:|-moz-binding|@import|@charset|@namespace|@font-face/i.test(bare)) add("construção proibida");
  for (const m of bare.matchAll(/url\(\s*([^)]*)\)/gi)) {
    const ref = m[1].trim().replace(/^['"]|['"]$/g, "");
    if (!/^asset:[a-z0-9-]{1,60}$/.test(ref) || !ctx.imageIds.has(ref.slice(6))) add(`url() só com imagem do próprio site: ${ref.slice(0, 40)}`);
  }
  if (/animation(-fill-mode)?\s*:[^;}]*\b(forwards|both)\b/i.test(bare)) add("animação não pode terminar presa (forwards/both)");
  const { rules, error } = parseCss(bare);
  if (error) add(`CSS inválido: ${error}`);
  for (const r of rules) {
    if (PROTECTED_CLASSES.some((c) => new RegExp(`\\.${c}(?![a-z0-9-])`).test(r.selector))) add(`seletor estiliza elemento protegido: ${r.selector.slice(0, 60)}`);
    for (const d of r.decls) {
      if (d.prop === "content" && !/^(""|'')$/.test(d.value)) add("content só vazio (decorativo)");
      if (hides(d.prop, d.value)) add(`o design não pode esconder conteúdo: ${d.prop}: ${d.value.slice(0, 30)}`);
      if (/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i.test(d.value) && !d.prop.startsWith("--")) add(`cor fora do sistema em ${d.prop}`);
      if (d.prop.startsWith("--")) add(`variável não permitida no design: ${d.prop}`);
      for (const w of d.value.toLowerCase().match(/[a-z]+/g) ?? []) if (CSS_NAMED_COLORS.has(w)) { add(`cor fora do sistema em ${d.prop}: ${w}`); break; }
      // Fonte da marca, com reserva genérica opcional (serif, sans-serif...): nenhuma fonte nomeada de fora (validação real de 03/11).
      if (d.prop === "font-family" && !/^var\(--fonte-(titulo|texto)\)(\s*,\s*(serif|sans-serif|system-ui|ui-serif|ui-sans-serif))*$/i.test(d.value.trim())) add(`fonte fora do sistema: ${d.value.slice(0, 40)}`);
      if (/^border(-[a-z-]+)?-radius$/.test(d.prop) && !d.value.split(/\s+/).every((v) => /^(0|999px|50%|var\(--raio(-[a-z0-9]+)?\))$/.test(v))) add(`raio fora do sistema: ${d.value}`);
    }
  }
  return issues;
}

export type DesignContext = { email: string | null; brandFonts: { titulo: string; texto: string }; palette: Record<string, string> };

/** Validação completa da plataforma: forma, árvore, CSS, slots obrigatórios e coerência com a marca. */
export function validateDesign(d: unknown, ctx: DesignContext): Issue[] {
  const issues: Issue[] = [];
  if (!d || typeof d !== "object") return [{ path: "", problem: "design ausente" }];
  const x = d as DesignV1;
  if (x.version !== 1) issues.push({ path: "version", problem: "deve ser 1" });
  const assets = Array.isArray(x.assets) ? x.assets : [];
  const imageIds = new Set(assets.filter((a) => a?.kind === "image").map((a) => a.id));
  const fontIds = new Set(assets.filter((a) => a?.kind === "font").map((a) => a.id));
  for (const a of assets) {
    if (!a || !/^[a-z0-9-]{1,60}$/.test(a.id) || !["font", "image"].includes(a.kind)) issues.push({ path: "assets", problem: "asset inválido" });
    else if (a.kind === "image" && (!a.alt || !["image/webp", "image/png", "image/jpeg"].includes(a.mediaType))) issues.push({ path: `assets.${a.id}`, problem: "imagem sem alt ou formato não permitido" });
    else if (a.kind === "font" && (a.mediaType !== "font/woff2" || ![ctx.brandFonts.titulo, ctx.brandFonts.texto].includes(a.family ?? ""))) issues.push({ path: `assets.${a.id}`, problem: "fonte fora da marca" });
  }
  const t = x.tokens;
  if (!t || typeof t !== "object") issues.push({ path: "tokens", problem: "ausente" });
  else {
    if (t.fonte_titulo !== ctx.brandFonts.titulo || t.fonte_texto !== ctx.brandFonts.texto) issues.push({ path: "tokens", problem: "fontes diferentes das da marca" });
    const brandHex = new Set(Object.values(ctx.palette).map((h) => h.toLowerCase()));
    for (const [k, v] of Object.entries(t.cores ?? {})) {
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(k) || typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) issues.push({ path: `tokens.cores.${k}`, problem: "cor inválida" });
      else if (!brandHex.has(v.toLowerCase())) issues.push({ path: `tokens.cores.${k}`, problem: `cor fora da paleta da marca: ${v}` });
    }
    if (!Number.isInteger(t.raio_px) || t.raio_px < 0 || t.raio_px > 24) issues.push({ path: "tokens.raio_px", problem: "inválido" });
    if (!Array.isArray(t.espacamento) || t.espacamento.length < 4 || t.espacamento.some((n) => !Number.isInteger(n) || n < 0 || n > 200)) issues.push({ path: "tokens.espacamento", problem: "inválido" });
  }
  issues.push(...validateCss(x.css, { imageIds, fontIds }));
  const tctx = { email: ctx.email, imageIds };
  validateTree(x.chrome?.header, "chrome.header", tctx, issues);
  validateTree(x.chrome?.footer, "chrome.footer", tctx, issues);
  validateTree(x.home, "home", tctx, issues);
  const slotsIn = (nodes: unknown): string[] => (Array.isArray(nodes) ? nodes.flatMap((n) => (n && typeof n === "object" ? ("slot" in n ? [String((n as { slot: string }).slot)] : slotsIn((n as { children?: unknown }).children)) : [])) : []);
  if (!slotsIn(x.chrome?.footer).includes("legal_links")) issues.push({ path: "chrome.footer", problem: "o rodapé precisa do slot legal_links" });
  if (!slotsIn(x.chrome?.header).includes("logo") && !slotsIn(x.chrome?.header).includes("nome")) issues.push({ path: "chrome.header", problem: "o cabeçalho precisa do logo ou do nome" });
  if (!x.page || !CLASS.test(x.page.prose_class ?? "") || !CLASS.test(x.page.form_class ?? "")) issues.push({ path: "page", problem: "classes inválidas" });
  if (!x.painel || !["claro", "escuro"].includes(x.painel.tema)) issues.push({ path: "painel", problem: "tema inválido" });
  if (!Array.isArray(x.ilustrativo)) issues.push({ path: "ilustrativo", problem: "deve ser lista" });
  return issues;
}

/** Percorre os nós com os ancestrais (para o detector). */
export function walk(nodes: MarkupNode[], fn: (n: Exclude<MarkupNode, { slot: SlotName }>, parents: Exclude<MarkupNode, { slot: SlotName }>[]) => void,
  parents: Exclude<MarkupNode, { slot: SlotName }>[] = []): void {
  for (const n of nodes) {
    if ("slot" in n) continue;
    fn(n, parents);
    if (n.children) walk(n.children, fn, [...parents, n]);
  }
}
