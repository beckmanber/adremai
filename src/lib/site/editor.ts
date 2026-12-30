import type { DesignV1, MarkupNode } from "../design/contract";
import { validateDesign } from "../design/contract";
import { designGates } from "../design/detector";

// Editor do site (fundador, 27/11/2026; pacote do redesign, "Site, editor e domínios"): o titular edita o site
// publicado NO PAINEL, clicando na própria página. Nada toca no DOM do site (outra origem): a edição é sobre a
// árvore do design e vira uma nova versão do escopo e uma nova construção; a anterior continua publicada até a
// nova passar e fica no histórico. O texto continua sendo texto: o runtime escapa tudo ao montar a página.
//
// Funções (fundador, 27/11/2026: "o máximo de funções de edição e criação que for viável"): textos, formatação
// (negrito, itálico, alinhamento, tamanho), destino dos links, excluir e duplicar seções e blocos, seção de texto
// nova e ordem das seções; negrito e itálico também em parte de um texto (fundador, 28/11/2026). Tudo por operações fechadas sobre a árvore e validado pelas MESMAS regras do design
// gerado (forma, segurança, conformidade, selo dos dados ilustrativos): nada de HTML, CSS ou atributo livre.

/** Tags cujo texto o titular pode editar. */
const TEXT_TAGS = new Set(["h1", "h2", "h3", "h4", "p", "li", "span", "strong", "em", "small", "a", "figcaption", "blockquote", "summary", "td", "th", "div"]);
const MAX_TEXT = 2_000;
const MAX_OPS = 400;
const ID = /^[a-z][a-z0-9-]{0,40}$/;
/** Chave de nó: caminho original (seção.índice...) ou de nó criado na edição (n3, n3>caminho, n3.0.1). */
export const NODE_KEY = /^[a-z0-9][a-z0-9.>-]{0,300}$/;
const NEW_KEY = /^n\d{1,4}$/;

export type EditableField = { path: string; tag: string; text: string };
/** fixed: a seção de apresentação (com o título principal) fica no topo, para a hierarquia de títulos valer. */
export type EditableSection = { id: string; label: string; fields: EditableField[]; fixed: boolean };

type El = Exclude<MarkupNode, { slot: string }>;
const isEl = (n: MarkupNode): n is El => !("slot" in n);
const isText = (n: El) => typeof n.text === "string" && !!n.text.trim() && TEXT_TAGS.has(n.tag);

// --- Trechos (negrito e itálico em parte do texto) -----------------------------------------------------------
/** Trecho de um texto: o titular deixa só parte do parágrafo em negrito ou itálico. */
export type TextRun = { text: string; negrito?: boolean; italico?: boolean };
const RUN_TAGS = new Set(["span", "strong", "em"]);
const MAX_RUNS = 300;
const bare = (n: El) => !n.class && !n.id && !Object.keys(n.attrs ?? {}).length;
/** Trechos de um filho: span/strong/em sem classe nem atributo, com texto ou com outro trecho dentro (strong > em). */
function runsOfChild(n: MarkupNode, flags: { negrito?: boolean; italico?: boolean }, depth: number): TextRun[] | null {
  if (!isEl(n) || !RUN_TAGS.has(n.tag) || !bare(n) || depth > 2) return null;
  const f = { negrito: flags.negrito || n.tag === "strong", italico: flags.italico || n.tag === "em" };
  const own = typeof n.text === "string" && n.text ? [{ text: n.text, ...f }] : [];
  if (!n.children?.length) return own;
  const kids = n.children.map((c) => runsOfChild(c, f, depth + 1));
  return kids.some((k) => k === null) ? null : [...own, ...kids.flat() as TextRun[]];
}
/**
 * Texto do nó como trechos, quando ele é um texto editável inteiro: texto simples, ou texto feito só de trechos
 * (o que o próprio editor grava e o "texto <strong>x</strong> mais" do design). Senão, null.
 */
function richRuns(n: El): TextRun[] | null {
  if (!TEXT_TAGS.has(n.tag)) return null;
  const own: TextRun[] = typeof n.text === "string" && n.text ? [{ text: n.text }] : [];
  if (!n.children?.length) return own.length ? own : null;
  const kids = n.children.map((c) => runsOfChild(c, {}, 0));
  if (kids.some((k) => k === null)) return null;
  const all = [...own, ...kids.flat() as TextRun[]];
  return all.map((r) => r.text).join("").trim() ? all.map((r) => ({ text: r.text, ...(r.negrito ? { negrito: true } : {}), ...(r.italico ? { italico: true } : {}) })) : null;
}
/** O nó tem trechos como filhos (é um campo só; os filhos não são campos). */
export const hasRunChildren = (n: El) => !!n.children?.length && richRuns(n) !== null;
/** Texto do campo editável, ou null se o nó não é campo. */
export function fieldText(n: El): string | null {
  if (hasRunChildren(n)) return richRuns(n)!.map((r) => r.text).join("").trim();
  return isText(n) ? n.text! : null;
}
function runNodes(runs: TextRun[]): MarkupNode[] {
  return runs.map((r): MarkupNode => {
    const inner: El = r.italico ? { tag: "em", text: r.text } : { tag: "span", text: r.text };
    return r.negrito ? (r.italico ? { tag: "strong", children: [inner] } : { tag: "strong", text: r.text }) : inner;
  });
}

function walkFields(nodes: MarkupNode[] | undefined, base: string, out: EditableField[]) {
  (nodes ?? []).forEach((n, i) => {
    if (!isEl(n)) return;
    const path = `${base}.${i}`;
    const t = fieldText(n);
    if (t !== null) out.push({ path, tag: n.tag, text: t });
    if (!hasRunChildren(n)) walkFields(n.children, path, out);
  });
}

/** Seções da página inicial com os textos editáveis, na ordem atual. */
export function editableContent(d: DesignV1): EditableSection[] {
  return d.home.filter(isEl).filter((n) => typeof n.id === "string" && n.id).map((n) => {
    const fields: EditableField[] = [];
    walkFields(n.children, n.id!, fields);
    const own = fieldText(n);
    if (own !== null) fields.unshift({ path: `${n.id}`, tag: n.tag, text: own });
    const heading = fields.find((f) => /^h[1-4]$/.test(f.tag))?.text;
    return { id: n.id!, label: (heading ?? n.id!).slice(0, 80), fields, fixed: fields.some((f) => f.tag === "h1") };
  });
}

// --- Formatação ---------------------------------------------------------------------------------------------
/** Formatação do titular: conjunto fechado de classes, com regras geradas aqui (sem cor nem medida livre). */
export type TextStyle = { alinhar?: "inicio" | "centro" | "fim" | null; tamanho?: "menor" | "maior" | null; negrito?: boolean | null; italico?: boolean | null };
const ED = /^ed-/;
const STYLE_CLASS = {
  alinhar: { inicio: "ed-alinhar-inicio", centro: "ed-alinhar-centro", fim: "ed-alinhar-fim" },
  tamanho: { menor: "ed-menor", maior: "ed-maior" },
} as const;
const EDITOR_CSS_MARK = "/* editor do titular */";
/** Classe repetida para vencer as regras das seções sem !important (proibido no design). */
const triple = (c: string) => `.${c}.${c}.${c}`;
export const EDITOR_CSS = `${EDITOR_CSS_MARK}\n${[
  `${triple("ed-alinhar-inicio")}{text-align:start}`, `${triple("ed-alinhar-centro")}{text-align:center}`, `${triple("ed-alinhar-fim")}{text-align:end}`,
  `${triple("ed-menor")}{font-size:.85em}`, `${triple("ed-maior")}{font-size:1.25em}`,
  `${triple("ed-negrito")}{font-weight:700}`, `${triple("ed-regular")}{font-weight:400}`, `${triple("ed-italico")}{font-style:italic}`,
].join("\n")}\n`;

function styleClasses(s: TextStyle): string[] {
  const out: string[] = [];
  if (s.alinhar && s.alinhar in STYLE_CLASS.alinhar) out.push(STYLE_CLASS.alinhar[s.alinhar]);
  if (s.tamanho && s.tamanho in STYLE_CLASS.tamanho) out.push(STYLE_CLASS.tamanho[s.tamanho]);
  if (s.negrito === true) out.push("ed-negrito");
  if (s.negrito === false) out.push("ed-regular");
  if (s.italico === true) out.push("ed-italico");
  return out;
}

// --- Operações ----------------------------------------------------------------------------------------------
export type EditOp =
  | { op: "texto"; node: string; text: string }
  | { op: "trechos"; node: string; runs: TextRun[] }
  | { op: "estilo"; node: string; estilo: TextStyle }
  | { op: "link"; node: string; href: string }
  | { op: "excluir"; node: string }
  | { op: "duplicar"; node: string; novo: string; id?: string }
  | { op: "nova_secao"; novo: string; id: string };

/** order: chaves das seções na ordem final (a seção original tem como chave o próprio id). */
export type SiteEdit = { order: string[]; ops?: EditOp[] };
export type EditResult = { ok: true; design: DesignV1; changed: number } | { ok: false; problems: string[] };

/** Texto limpo: sem caracteres de controle, espaços normalizados, com limite. */
const cleanText = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/[ \t]+/g, " ").trim();
/** Trechos limpos: mesma limpeza do texto, sem cortar os espaços entre um trecho e outro; vizinhos iguais se juntam. */
function cleanRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    const text = r.text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/[ \t]+/g, " ");
    const f = { ...(r.negrito ? { negrito: true } : {}), ...(r.italico ? { italico: true } : {}) };
    const last = out.at(-1);
    if (last && !!last.negrito === !!f.negrito && !!last.italico === !!f.italico) last.text = (last.text + text).replace(/ {2,}/g, " ");
    else out.push({ text, ...f });
  }
  if (out[0]) out[0].text = out[0].text.trimStart();
  if (out.at(-1)) out.at(-1)!.text = out.at(-1)!.text.trimEnd();
  return out.filter((r) => r.text);
}

/** Critérios do design que a edição do titular não aplica: são de redação da IA, e a afirmação passa a ser dele. */
const FOUNDER_SKIPS = new Set(["sem_numero_inventado", "sem_prova_inventada", "sem_frase_vaga"]);

/** Textos de exemplo da seção nova: precisam ser trocados antes de publicar. */
const NEW_SECTION_TEXT = { titulo: "Título da nova seção", texto: "Escreva aqui o texto desta seção." };

/** Seção de texto nova, no estilo das páginas de texto do próprio site (prose_class). */
function newSection(id: string, proseClass: string): El {
  return { tag: "section", id, children: [{ tag: "div", class: proseClass, children: [{ tag: "h2", text: NEW_SECTION_TEXT.titulo }, { tag: "p", text: NEW_SECTION_TEXT.texto }] }] };
}

const hasH1 = (n: El): boolean => n.tag === "h1" || (n.children ?? []).some((c) => isEl(c) && hasH1(c));
const idsIn = (nodes: MarkupNode[] | undefined, out = new Set<string>()): Set<string> => {
  for (const n of nodes ?? []) if (isEl(n)) { if (n.id) out.add(n.id); idsIn(n.children, out); }
  return out;
};
const stripIds = (n: El): El => ({ ...n, id: undefined, children: n.children?.map((c) => (isEl(c) ? stripIds(c) : c)) });
const clean = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** Tira links internos (#id) para âncoras que não existem mais; o item de lista que só tinha o link sai junto. */
function dropDeadAnchors(nodes: MarkupNode[] | undefined, alive: Set<string>): MarkupNode[] | undefined {
  if (!nodes) return nodes;
  const dead = (n: MarkupNode) => isEl(n) && n.tag === "a" && /^#/.test(n.attrs?.href ?? "") && !alive.has(n.attrs!.href.slice(1));
  return nodes.flatMap((n): MarkupNode[] => {
    if (!isEl(n)) return [n];
    if (dead(n)) return [];
    const kids = dropDeadAnchors(n.children, alive);
    if (n.tag === "li" && n.children?.length && kids?.length === 0) return [];
    return [{ ...n, ...(n.children ? { children: kids } : {}) }];
  });
}

/**
 * Aplica a edição sobre uma cópia do design. As operações vêm na ordem em que o titular as fez e endereçam os nós
 * por chave estável (não por posição), então excluir ou duplicar não desloca as demais. Qualquer problema recusa
 * a edição inteira; o resultado passa pelas mesmas validações do design gerado.
 */
export function applySiteEdit(d: DesignV1, edit: SiteEdit, ctx: { email: string | null }): EditResult {
  const problems: string[] = [];
  const next = clean(d);
  const byKey = new Map<string, El>();
  const keyOf = new Map<El, string>();
  const parentOf = new Map<El, MarkupNode[]>();
  const register = (n: El, key: string, parent: MarkupNode[]) => { byKey.set(key, n); keyOf.set(n, key); parentOf.set(n, parent); };
  const registerTree = (nodes: MarkupNode[] | undefined, base: string) => (nodes ?? []).forEach((c, i) => {
    if (!isEl(c)) return;
    register(c, `${base}.${i}`, nodes!);
    registerTree(c.children, `${base}.${i}`);
  });
  const isSection = (n: El) => parentOf.get(n) === next.home && !!n.id;
  for (const n of next.home) if (isEl(n) && n.id) { register(n, n.id, next.home); registerTree(n.children, n.id); }
  const originalOrder = next.home.filter(isEl).filter((n) => n.id).map((n) => n.id!);
  const hero = next.home.find((n) => isEl(n) && n.id && hasH1(n)) as El | undefined;

  const ops: EditOp[] = edit.ops ?? [];
  if (ops.length > MAX_OPS) return { ok: false, problems: ["edições demais de uma vez"] };
  let changed = 0;
  let styled = false;
  const label = (n: El) => `“${(fieldText(n) ?? n.id ?? n.tag).slice(0, 40)}”`;
  const freeId = (id: string) => ID.test(id) && !idsIn(next.home).has(id) && !idsIn(next.chrome.header).has(id) && !idsIn(next.chrome.footer).has(id);

  for (const op of ops) {
    const n = byKey.get(op.op === "nova_secao" ? "" : op.node);
    if (op.op === "nova_secao") {
      if (!NEW_KEY.test(op.novo) || byKey.has(op.novo)) { problems.push("seção nova com chave inválida"); continue; }
      if (!freeId(op.id)) { problems.push(`nome de seção já usado ou inválido: ${op.id}`); continue; }
      const s = newSection(op.id, next.page.prose_class);
      next.home.push(s);
      register(s, op.novo, next.home);
      registerTree(s.children, op.novo);
      changed++;
      continue;
    }
    if (!n) { problems.push(`trecho não encontrado: ${op.node}`); continue; }
    if (op.op === "texto") {
      if (typeof op.text !== "string" || typeof n.text !== "string" || !TEXT_TAGS.has(n.tag)) { problems.push(`trecho não editável: ${op.node}`); continue; }
      const text = cleanText(op.text);
      if (!text) { problems.push(`texto vazio em ${label(n)}`); continue; }
      if (text.length > MAX_TEXT) { problems.push(`texto longo demais em ${label(n)} (máximo ${MAX_TEXT} caracteres)`); continue; }
      if (text !== n.text) { n.text = text; changed++; }
    } else if (op.op === "trechos") {
      const valid = Array.isArray(op.runs) && op.runs.length <= MAX_RUNS && op.runs.every((r) => r && typeof r.text === "string"
        && (r.negrito === undefined || typeof r.negrito === "boolean") && (r.italico === undefined || typeof r.italico === "boolean"));
      const before = valid ? richRuns(n) : null;
      if (!before) { problems.push(`trecho não editável: ${op.node}`); continue; }
      const runs = cleanRuns(op.runs);
      const text = runs.map((r) => r.text).join("");
      if (!text.trim()) { problems.push(`texto vazio em ${label(n)}`); continue; }
      if (text.length > MAX_TEXT) { problems.push(`texto longo demais em ${label(n)} (máximo ${MAX_TEXT} caracteres)`); continue; }
      if (JSON.stringify(cleanRuns(before)) === JSON.stringify(runs)) continue;
      if (runs.every((r) => !r.negrito && !r.italico)) { n.text = text; delete n.children; }
      else { delete n.text; n.children = runNodes(runs); }
      changed++;
    } else if (op.op === "estilo") {
      if ((typeof n.text !== "string" && !richRuns(n)) || !op.estilo || typeof op.estilo !== "object") { problems.push(`formatação só em texto: ${op.node}`); continue; }
      const base = (n.class ?? "").split(" ").filter((c) => c && !ED.test(c));
      const before = (n.class ?? "").split(" ").filter((c) => ED.test(c)).sort().join(" ");
      const add = styleClasses(op.estilo);
      if (add.sort().join(" ") !== before) changed++;
      const cls = [...base, ...add].join(" ");
      n.class = cls || undefined;
      if (add.length) styled = true;
    } else if (op.op === "link") {
      if (n.tag !== "a" || typeof op.href !== "string") { problems.push(`só links têm destino: ${op.node}`); continue; }
      if (n.attrs?.href !== op.href) { n.attrs = { ...(n.attrs ?? {}), href: op.href }; changed++; }
    } else if (op.op === "excluir") {
      if (hasH1(n)) { problems.push("a apresentação do site (com o título principal) não pode ser excluída"); continue; }
      const parent = parentOf.get(n)!;
      const i = parent.indexOf(n);
      if (i < 0) { problems.push(`trecho já excluído: ${op.node}`); continue; }
      if (isSection(n)) next.ilustrativo = next.ilustrativo.filter((x) => x !== n.id);
      parent.splice(i, 1);
      byKey.delete(op.node);
      changed++;
    } else if (op.op === "duplicar") {
      if (hasH1(n)) { problems.push("a apresentação do site (com o título principal) não pode ser duplicada"); continue; }
      if (!NEW_KEY.test(op.novo) || byKey.has(op.novo)) { problems.push("cópia com chave inválida"); continue; }
      const parent = parentOf.get(n)!;
      const i = parent.indexOf(n);
      if (i < 0) { problems.push(`trecho já excluído: ${op.node}`); continue; }
      const section = isSection(n);
      if (section && (!op.id || !freeId(op.id))) { problems.push(`nome de seção já usado ou inválido: ${op.id ?? ""}`); continue; }
      const copy = clean(stripIds(n));
      if (section) copy.id = op.id;
      parent.splice(i + 1, 0, copy);
      register(copy, op.novo, parent);
      // Chaves dos descendentes da cópia: "nova>chave do original" (o painel marca o DOM igual).
      const pair = (a: MarkupNode[] | undefined, b: MarkupNode[] | undefined) => (a ?? []).forEach((o, k) => {
        const c = b?.[k];
        if (!c || !isEl(o) || !isEl(c)) return;
        const ok = keyOf.get(o);
        if (ok) register(c, `${op.novo}>${ok}`, b!);
        pair(o.children, c.children);
      });
      pair(n.children, copy.children);
      if (section && next.ilustrativo.includes(n.id!)) next.ilustrativo.push(op.id!);
      changed++;
    } else problems.push("operação desconhecida");
  }
  if (problems.length) return { ok: false, problems };

  // Ordem final das seções (chaves) e a apresentação no lugar.
  const sections = next.home.filter(isEl).filter((n) => n.id);
  const keys = sections.map((n) => keyOf.get(n)!);
  const order = Array.isArray(edit.order) ? edit.order : [];
  if (order.length !== keys.length || new Set(order).size !== order.length || order.some((x) => !keys.includes(x))) {
    return { ok: false, problems: ["a ordem das seções não confere com o site atual (recarregue a página)"] };
  }
  if (hero && order[0] !== keyOf.get(hero)) return { ok: false, problems: ["a apresentação do site (com o título principal) fica sempre no topo"] };
  let k = 0;
  next.home = next.home.map((n) => (isEl(n) && n.id ? byKey.get(order[k++])! : n));
  const finalOrder = next.home.filter(isEl).filter((n) => n.id).map((n) => n.id!);
  if (finalOrder.join(" ") !== originalOrder.join(" ")) changed++;

  // A seção nova não vai ao ar com o texto de exemplo.
  const placeholder = (nodes: MarkupNode[] | undefined): boolean => (nodes ?? []).some((n) => isEl(n)
    && (n.text === NEW_SECTION_TEXT.titulo || n.text === NEW_SECTION_TEXT.texto || placeholder(n.children)));
  if (placeholder(next.home)) return { ok: false, problems: ["escreva o título e o texto da seção nova antes de salvar"] };

  // Âncoras: o que apontava para seção excluída sai do menu e da página; link novo precisa ter destino.
  const alive = new Set([...idsIn(next.home), ...idsIn(next.chrome.header), ...idsIn(next.chrome.footer)]);
  const deadLink = ops.find((o) => o.op === "link" && o.href.startsWith("#") && !alive.has(o.href.slice(1)));
  if (deadLink) return { ok: false, problems: ["o link aponta para uma seção que não existe mais"] };
  next.home = dropDeadAnchors(next.home, alive)!;
  next.chrome = { header: dropDeadAnchors(next.chrome.header, alive)!, footer: dropDeadAnchors(next.chrome.footer, alive)! };
  next.ilustrativo = next.ilustrativo.filter((id) => finalOrder.includes(id));
  if (styled && !next.css.includes(EDITOR_CSS_MARK)) next.css = `${next.css}\n${EDITOR_CSS}`;

  const issues = validateDesign(next, { email: ctx.email, brandFonts: { titulo: next.tokens.fonte_titulo, texto: next.tokens.fonte_texto }, palette: next.tokens.cores });
  const gates = designGates(next, { knownNumbers: new Set() }).filter((g) => g.hard && !g.passed && !FOUNDER_SKIPS.has(g.id));
  if (issues.length || gates.length) {
    return { ok: false, problems: [...issues.slice(0, 4).map((i) => `${i.path}: ${i.problem}`), ...gates.map(gateMessage)] };
  }
  return { ok: true, design: next, changed };
}

/** Critérios do design explicados ao titular, sem jargão. */
function gateMessage(g: { id: string; detail?: string }): string {
  const m: Record<string, string> = {
    selo_nos_dados_ilustrativos: "as seções com dados de exemplo precisam manter o texto “Dados ilustrativos”",
    no_maximo_uma_grade_de_cards_iguais: "o site pode ter só uma grade de cartões iguais; exclua a cópia ou mude outra seção",
    sem_cards_aninhados: "um cartão não pode ficar dentro de outro cartão",
    um_h1: "o site precisa de exatamente um título principal",
    sem_salto_de_titulo: "a ordem dos títulos ficou quebrada (um subtítulo antes do título da seção)",
    rotulos_acima_de_titulo: "há rótulos demais acima dos títulos",
    sem_icone_de_simbolo: "símbolos e emojis não são usados como ícone no site",
  };
  return m[g.id] ?? `${g.id}${g.detail ? ` (${g.detail})` : ""}`;
}
