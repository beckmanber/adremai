import type { Files } from "../build/package";

// Renderização do site para a crítica visual (D41). Porta com adaptadores:
//  - simulado: não renderiza (crítica "não realizada"), usado na esteira de testes e em produção
//    enquanto não houver template E2B com Chromium (exige autorização do fundador);
//  - local (local-renderer.ts): sobe o runtime do pacote num diretório temporário e fotografa com o
//    Chrome da máquina. Só laboratório e testes do operador: recusado com NODE_ENV=production.
// Este arquivo não acessa disco, rede nem processos: pode ser usado pelo código dos agentes.
// O pacote renderizado é o runtime homologado + design validado (sem JavaScript do design).

export type Viewport = "desktop" | "celular";
export type Shot = { page: string; viewport: Viewport; part: number; png: string; width: number; height: number };
export type RenderedMetrics = {
  page: string; viewport: Viewport; overflowX: boolean; lowContrast: { text: string; ratio: number }[]; smallBody: number; longLines: number;
  smallTargets: string[]; headingSkips: boolean; hiddenWaiting: number; consoleErrors: string[];
  /** Evidências de composição (não bloqueiam): linhas do título principal, chamada da primeira seção, alinhamento, links repetidos, formulário. */
  h1Lines?: number; h1Chars?: number; viewportHeight?: number; ctaBottom?: number | null; headerLeft?: number | null; contentLeft?: number | null;
  dupLinks?: string[]; formInputWidth?: number | null; formFieldGap?: number | null; halfSections?: string[]; titleBreaks?: string[];
  /** 0.2.4: colunas lado a lado com vazio, seção fora do eixo do cabeçalho, mesma geometria em seções seguidas, faixas e altura do cabeçalho. */
  unbalanced?: string[]; offAxis?: string[]; sameLayout?: string[]; headerRows?: number | null; headerHeight?: number | null;
  /** Falhas inequívocas: texto sobre texto, âncora sem destino, placeholder esquecido, contato de exemplo. */
  overlaps?: string[]; brokenAnchors?: string[]; placeholders?: string[]; exampleContacts?: string[];
};
export type RenderResult = { shots: Shot[]; metrics: RenderedMetrics[] };

export interface Renderer {
  readonly kind: "simulado" | "local" | "e2b";
  render(files: Files): Promise<RenderResult | null>;
}

/** Páginas e recortes fotografados: o suficiente para julgar, sem desperdiçar tokens de imagem. */
export const PLAN: { page: string; viewport: Viewport; parts: number }[] = [
  { page: "/", viewport: "desktop", parts: 4 }, { page: "/", viewport: "celular", parts: 3 },
  { page: "/contato", viewport: "desktop", parts: 1 }, { page: "/privacidade", viewport: "desktop", parts: 1 },
];
export const SIZE: Record<Viewport, { width: number; height: number }> = { desktop: { width: 1440, height: 900 }, celular: { width: 390, height: 844 } };

/** Medições na página renderizada (rodam no navegador; sem dependência). */
export const METRICS_SCRIPT = `(() => {
  const lum = (c) => { const m = c.match(/[\\d.]+/g); if (!m) return null; const [r, g, b] = m.slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return { l: 0.2126 * r + 0.7152 * g + 0.0722 * b, a: m[3] === undefined ? 1 : Number(m[3]) }; };
  const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== "none") return null; const c = lum(s.backgroundColor); if (c && c.a > 0.5) return c.l; } return 1; };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && Number(s.opacity) > 0.1; };
  // Demonstração do produto (seção com o selo "Dados ilustrativos") imita uma interface: densidade menor é legítima.
  const demo = (el) => { const sec = el.closest("section"); return !!sec && sec.textContent.includes("Dados ilustrativos"); };
  const low = [];
  let smallBody = 0, longLines = 0, hiddenWaiting = 0;
  for (const el of document.querySelectorAll("body *")) {
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent.trim()).join(" ");
    if (!own) continue;
    if (el.closest(".armadilha, .pular, svg, title, head")) continue;
    const s = getComputedStyle(el);
    if (!visible(el)) { if (!el.closest("details:not([open])")) hiddenWaiting++; continue; }
    const fg = lum(s.color); const bg = bgOf(el);
    if (fg && bg !== null) { const [a, b] = [fg.l, bg].sort((x, y) => y - x); const ratio = (a + 0.05) / (b + 0.05); const size = parseFloat(s.fontSize); const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700); if (ratio < (large ? 3 : 4.5)) low.push({ text: own.slice(0, 40), ratio: Math.round(ratio * 100) / 100 }); }
    if ((el.tagName === "P" || el.tagName === "LI" || el.tagName === "TD") && el.closest("main") && parseFloat(s.fontSize) < 16.5 && !el.closest("small, footer, .legal-links, .selo-ilustrativo, .finalidade") && !demo(el)) smallBody++;
    if (el.tagName === "P" && el.closest("main") && el.getBoundingClientRect().width / (parseFloat(s.fontSize) * 0.5) > 90) longLines++;
  }
  const smallTargets = [...document.querySelectorAll("a, button, summary, input, select, textarea")].filter((el) => visible(el) && !el.closest("p, li p, td") && el.getBoundingClientRect().height < 40).map((el) => (el.textContent || el.getAttribute("name") || el.tagName).trim().slice(0, 30));
  const levels = [...document.querySelectorAll("main h1, main h2, main h3, main h4")].map((h) => Number(h.tagName[1]));
  const vh = window.innerHeight;
  const h1 = document.querySelector("main h1");
  let h1Lines = 0, h1Chars = 0;
  if (h1 && visible(h1)) { const hs = getComputedStyle(h1); const lh = parseFloat(hs.lineHeight) || parseFloat(hs.fontSize) * 1.2; h1Lines = Math.round(h1.getBoundingClientRect().height / lh); h1Chars = h1.textContent.trim().length; }
  const first = document.querySelector("main section") || document.querySelector("main > *");
  const cta = first ? [...first.querySelectorAll("a[href], button")].find(visible) : null;
  const ctaBottom = cta ? Math.round(cta.getBoundingClientRect().bottom) : null;
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const leftOf = (root) => { let min = Infinity; for (const el of root.querySelectorAll("*")) { if (!visible(el) || el.closest(".pular")) continue; if (ownText(el) || el.tagName === "svg" || el.tagName === "IMG") min = Math.min(min, el.getBoundingClientRect().left); } return min === Infinity ? null : Math.round(min); };
  const header = document.querySelector("body > header");
  const footer = document.querySelector("body > footer");
  const dupLinks = [];
  for (const root of [header, footer]) { if (!root) continue; const seen = new Set(); for (const a of root.querySelectorAll("a[href]")) { if (!visible(a)) continue; const k = a.getAttribute("href") + "|" + a.textContent.trim().toLowerCase(); if (seen.has(k)) dupLinks.push(a.textContent.trim().slice(0, 30)); seen.add(k); } }
  const brokenAnchors = [...document.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute("href").slice(1)).filter((id) => id && !document.getElementById(id));
  // "todo" é palavra comum em português: marcadores de rascunho só em maiúsculas.
  const PH = /lorem ipsum|\\[(nome|texto|link|empresa|e-?mail|telefone|cidade)[^\\]]*\\]|\\{\\{[^}]*\\}\\}/gi;
  const PH_CAPS = /\\b(TODO|TBD|FIXME|XXX+)\\b/g;
  const placeholders = [...(document.body.innerText.match(PH) || []), ...(document.body.innerText.match(PH_CAPS) || [])].slice(0, 5);
  const EX = /\\b(exemplo|example)\\.(com|org|net)\\b|seu-?e-?mail@|nome@(empresa|dominio)|\\(00\\)|0000-?0000|99999-?9999/i;
  const exampleContacts = [...[...document.querySelectorAll('a[href^="mailto:"], a[href^="tel:"]')].map((a) => a.getAttribute("href") + " " + a.textContent.trim()),
    ...[header, footer].filter(Boolean).map((r) => r.innerText)].filter((t) => EX.test(t)).map((t) => t.match(EX)[0]).slice(0, 5);
  // Texto sobre texto: caixas de linha de nós de texto de blocos diferentes que se cruzam.
  const blockOf = (el) => { for (let e = el; e; e = e.parentElement) { if (!getComputedStyle(e).display.startsWith("inline")) return e; } return null; };
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && boxes.length < 1500; n = walker.nextNode()) {
    const el = n.parentElement; if (!el || !n.textContent.trim() || !visible(el) || el.closest(".armadilha, .pular, svg, details:not([open])")) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (b.width > 2 && b.height > 2) boxes.push({ b, block: blockOf(el), text: n.textContent.trim().slice(0, 30) });
  }
  const overlaps = [];
  for (let i = 0; i < boxes.length && overlaps.length < 5; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], c = boxes[j]; if (a.block === c.block || a.block.contains(c.block) || c.block.contains(a.block)) continue;
    const w = Math.min(a.b.right, c.b.right) - Math.max(a.b.left, c.b.left), h = Math.min(a.b.bottom, c.b.bottom) - Math.max(a.b.top, c.b.top);
    if (w > 0 && h > 0 && w * h > 0.35 * Math.min(a.b.width * a.b.height, c.b.width * c.b.height)) { overlaps.push(a.text + " × " + c.text); break; }
  }
  // Seção com metade da largura vazia: conteúdo termina antes de 70% da largura útil (cabeçalho como régua).
  const rightOf = (root) => { let max = -Infinity; for (const el of root.querySelectorAll("*")) { if (!visible(el) || el.closest(".pular")) continue; if (ownText(el) || el.tagName === "svg" || el.tagName === "IMG") max = Math.max(max, el.getBoundingClientRect().right); } return max === -Infinity ? null : Math.round(max); };
  const hl = header ? leftOf(header) : null, hr = header ? rightOf(header) : null;
  const halfSections = [];
  if (hl !== null && hr !== null && hr - hl > 600) {
    for (const sec of document.querySelectorAll("main section")) {
      if (!visible(sec) || sec.parentElement.closest("main section") || sec.getBoundingClientRect().height < 160) continue;
      const right = rightOf(sec);
      if (right !== null && right < hl + 0.7 * (hr - hl)) halfSections.push(sec.id || (sec.querySelector("h1, h2, h3")?.textContent || "seção").trim().slice(0, 40));
    }
  }
  // Título quebrando no meio de uma expressão (linha terminando em palavra de ligação) ou palavra sozinha na última linha.
  const WEAK = new Set(["a", "o", "as", "os", "e", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas", "um", "uma", "para", "por", "com", "que", "ao", "à", "se"]);
  const titleBreaks = [];
  for (const h of document.querySelectorAll("main h1, main h2")) {
    if (!visible(h)) continue;
    const words = [];
    const tw = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      const re = /\\S+/g; let mm;
      while ((mm = re.exec(n.textContent))) { const rg = document.createRange(); rg.setStart(n, mm.index); rg.setEnd(n, mm.index + mm[0].length); words.push({ w: mm[0], top: Math.round(rg.getBoundingClientRect().top) }); }
    }
    const lines = [];
    for (const x of words) { const l = lines[lines.length - 1]; if (l && Math.abs(l.top - x.top) < 4) l.ws.push(x.w); else lines.push({ top: x.top, ws: [x.w] }); }
    if (lines.length < 2) continue;
    const weakEnd = lines.slice(0, -1).some((l) => WEAK.has(l.ws[l.ws.length - 1].toLowerCase().replace(/[.,;:!?]+$/, "")));
    const orphan = lines[lines.length - 1].ws.length === 1;
    if (weakEnd || orphan) titleBreaks.push(lines.map((l) => l.ws.join(" ")).join(" / ").slice(0, 120));
  }
  // Colunas lado a lado (0.2.4): filhos visíveis de um grid/flex na mesma faixa vertical, cada um com 25%+ da largura do grid.
  // Inclui o próprio elemento: coluna pode ser um <p> ou <h3> com texto direto (validação real de 04/11).
  const extent = (root) => { const ls = [root, ...root.querySelectorAll("*")].filter((el) => visible(el) && !el.closest(".pular") && (ownText(el) || ["svg", "IMG", "INPUT", "TEXTAREA"].includes(el.tagName))); if (!ls.length) return null;
    const rs = ls.map((e) => e.getBoundingClientRect()); return { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) }; };
  const label = (sec) => sec.id || (sec.querySelector("h1, h2, h3")?.textContent || "seção").trim().slice(0, 40);
  const topSections = [...document.querySelectorAll("main section")].filter((s) => visible(s) && !s.parentElement.closest("main section"));
  const columnsOf = (sec) => {
    const w = hl !== null && hr !== null ? hr - hl : sec.getBoundingClientRect().width;
    for (const c of [sec, ...sec.querySelectorAll("*")]) {
      if (!/grid|flex/.test(getComputedStyle(c).display)) continue;
      const kids = [...c.children].filter((k) => visible(k) && k.getBoundingClientRect().width >= 0.25 * w && extent(k));
      if (kids.length < 2) continue;
      const r0 = kids[0].getBoundingClientRect();
      const row = kids.filter((k) => { const r = k.getBoundingClientRect(); return r.top < r0.bottom - 4 && r.bottom > r0.top + 4; });
      if (row.length >= 2) return row;
    }
    return null;
  };
  // Coluna que termina (ou começa) muito antes da vizinha deixa um vazio; formulário é alto por natureza e não conta.
  const unbalanced = [], layouts = [];
  for (const sec of topSections) {
    const cols = columnsOf(sec);
    if (cols && !sec.querySelector("form")) {
      const ex = cols.map(extent), bs = ex.map((e) => e.bottom), ts = ex.map((e) => e.top);
      const gap = Math.max(Math.max(...bs) - Math.min(...bs), Math.max(...ts) - Math.min(...ts)), h = Math.max(...bs) - Math.min(...ts);
      if (gap > 160 && gap > 0.3 * h) unbalanced.push(label(sec) + " (" + Math.round(gap) + "px)");
    }
    const head = sec.querySelector("h1, h2");
    layouts.push({ id: label(sec), sig: cols ? (head && cols.some((c) => c.contains(head)) ? "título numa coluna e conteúdo na outra" : "título em cima e " + cols.length + " colunas") : "uma coluna" });
  }
  // Ritmo: a mesma geometria em 3+ seções seguidas.
  const sameLayout = [];
  for (let i = 0; i < layouts.length; ) { let j = i; while (j + 1 < layouts.length && layouts[j + 1].sig === layouts[i].sig) j++; if (j - i >= 2) sameLayout.push(layouts[i].sig + ": " + layouts.slice(i, j + 1).map((x) => x.id).join(", ")); i = j + 1; }
  // Fora do eixo: seção que começa longe do eixo do cabeçalho sem ser uma composição centralizada.
  const offAxis = [];
  if (hl !== null) for (const sec of topSections) {
    const e = extent(sec); const head = sec.querySelector("h1, h2, h3");
    if (e && e.left - hl > 32 && !(head && getComputedStyle(head).textAlign === "center")) offAxis.push(label(sec) + " começa em " + Math.round(e.left) + "px");
  }
  // Cabeçalho: faixas visuais e altura.
  let headerRows = null, headerHeight = null;
  if (header) {
    const rows = [];
    for (const r of [...header.querySelectorAll("*")].filter((el) => visible(el) && !el.closest(".pular") && (ownText(el) || el.tagName === "svg" || el.tagName === "IMG")).map((el) => el.getBoundingClientRect()).sort((a, b) => a.top - b.top)) {
      const l = rows[rows.length - 1]; if (l && r.top < l.bottom - 2) l.bottom = Math.max(l.bottom, r.bottom); else rows.push({ bottom: r.bottom });
    }
    headerRows = rows.length; headerHeight = Math.round(header.getBoundingClientRect().height);
  }
  const campos = [...document.querySelectorAll("form .campo")].filter(visible);
  const inputs = [...document.querySelectorAll("form input:not([type=hidden]), form textarea, form select")].filter((x) => visible(x) && !x.closest(".armadilha"));
  const formInputWidth = inputs.length ? Math.round(Math.max(...inputs.map((x) => x.getBoundingClientRect().width))) : null;
  // Espaço visível entre campos: do fim do controle de um campo ao rótulo do seguinte (margens internas contam).
  const ctl = (c) => c.querySelector("input, textarea, select");
  const lab = (c) => c.querySelector("label") || c;
  const formFieldGap = campos.length > 1 ? Math.round(Math.max(...campos.slice(1).map((c, i) => lab(c).getBoundingClientRect().top - (ctl(campos[i]) || campos[i]).getBoundingClientRect().bottom))) : null;
  return { overflowX: document.documentElement.scrollWidth > window.innerWidth + 1, lowContrast: low.slice(0, 10), smallBody, longLines, smallTargets: smallTargets.slice(0, 10),
    headingSkips: levels.some((h, i) => i > 0 && h > levels[i - 1] + 1) || (levels.length > 0 && levels[0] !== 1), hiddenWaiting,
    h1Lines, h1Chars, viewportHeight: vh, ctaBottom, headerLeft: header ? leftOf(header) : null, contentLeft: h1 && visible(h1) ? Math.round(h1.getBoundingClientRect().left) : null,
    dupLinks: dupLinks.slice(0, 5), formInputWidth, formFieldGap, overlaps, brokenAnchors: [...new Set(brokenAnchors)].slice(0, 5), placeholders, exampleContacts,
    halfSections: halfSections.slice(0, 6), titleBreaks: titleBreaks.slice(0, 4),
    unbalanced: unbalanced.slice(0, 4), offAxis: offAxis.slice(0, 4), sameLayout: sameLayout.slice(0, 3), headerRows, headerHeight };
})()`;

/** Critérios na página renderizada (D41), a partir das medições. */
export function renderedGates(metrics: RenderedMetrics[]) {
  const where = (m: RenderedMetrics) => `${m.page} (${m.viewport})`;
  const gate = (id: string, hard: boolean, bad: RenderedMetrics[], detail: (m: RenderedMetrics) => string) =>
    ({ id, hard, passed: bad.length === 0, detail: bad.length ? bad.map((m) => `${where(m)}: ${detail(m)}`).join("; ").slice(0, 300) : undefined });
  return [
    gate("sem_rolagem_horizontal", true, metrics.filter((m) => m.overflowX), () => "conteúdo mais largo que a tela"),
    gate("contraste_aa", true, metrics.filter((m) => m.lowContrast.length), (m) => m.lowContrast.slice(0, 3).map((x) => `"${x.text}" ${x.ratio}:1`).join(", ")),
    gate("titulos_em_ordem", true, metrics.filter((m) => m.headingSkips), () => "salto de nível de título"),
    gate("sem_erro_de_script", true, metrics.filter((m) => m.consoleErrors.length), (m) => m.consoleErrors[0].slice(0, 80)),
    gate("nada_escondido_esperando", true, metrics.filter((m) => m.hiddenWaiting > 0), (m) => `${m.hiddenWaiting} elemento(s) com texto invisível`),
    gate("corpo_legivel", false, metrics.filter((m) => m.smallBody > 0), (m) => `${m.smallBody} parágrafo(s) com 16px ou menos (corpo pede 17px)`),
    // Corpo de texto pequeno em vários parágrafos é erro (pede correção); legenda e nota em <small> não contam (03/11/2026).
    gate("corpo_de_texto_minimo", true, metrics.filter((m) => m.smallBody >= 3), (m) => `${m.smallBody} parágrafos de corpo com 16px ou menos (mínimo 17px; legendas em <small>)`),
    gate("linhas_confortaveis", false, metrics.filter((m) => m.longLines > 0), (m) => `${m.longLines} parágrafo(s) com linha longa demais`),
    gate("alvos_de_toque", false, metrics.filter((m) => m.viewport === "celular" && m.smallTargets.length), (m) => `pequenos: ${m.smallTargets.slice(0, 4).join(", ")}`),
    // Falhas inequívocas: bloqueiam.
    gate("sem_texto_sobreposto", true, metrics.filter((m) => m.overlaps?.length), (m) => m.overlaps!.slice(0, 2).join("; ")),
    gate("ancoras_com_destino", true, metrics.filter((m) => m.brokenAnchors?.length), (m) => `#${m.brokenAnchors!.join(", #")} sem seção correspondente`),
    gate("sem_placeholder", true, metrics.filter((m) => m.placeholders?.length), (m) => m.placeholders!.slice(0, 3).join(", ")),
    gate("sem_contato_de_exemplo", true, metrics.filter((m) => m.exampleContacts?.length), (m) => m.exampleContacts!.slice(0, 3).join(", ")),
    // Evidências de composição para a crítica e a correção: não bloqueiam (contexto, legibilidade e intenção decidem).
    gate("evidencia_linhas_do_titulo", false, metrics.filter((m) => m.page === "/" && (m.h1Lines ?? 0) > (m.viewport === "desktop" ? 4 : 6)),
      (m) => `título principal em ${m.h1Lines} linhas (${m.h1Chars} caracteres)`),
    gate("evidencia_chamada_na_primeira_tela", false, metrics.filter((m) => m.page === "/" && m.ctaBottom != null && m.viewportHeight != null && m.ctaBottom > m.viewportHeight),
      (m) => `primeira ação da página termina em ${m.ctaBottom}px; a tela tem ${m.viewportHeight}px`),
    gate("evidencia_alinhamento_cabecalho", false, metrics.filter((m) => m.page === "/" && m.viewport === "desktop" && m.headerLeft != null && m.contentLeft != null && Math.abs(m.headerLeft - m.contentLeft) > 24),
      (m) => `cabeçalho começa em ${m.headerLeft}px e o título em ${m.contentLeft}px`),
    gate("evidencia_secao_meia_largura", false, metrics.filter((m) => m.page === "/" && m.viewport === "desktop" && m.halfSections?.length),
      (m) => `conteúdo só na metade esquerda, com o resto vazio: ${m.halfSections!.join(", ")}`),
    gate("evidencia_quebra_de_titulo", false, metrics.filter((m) => m.titleBreaks?.length), (m) => `quebra no meio da expressão ou palavra sozinha: ${m.titleBreaks!.join(" | ")}`),
    // 0.2.4: padrões que a crítica apontou e a correção não resolveu na execução de 03/11.
    gate("evidencia_colunas_desequilibradas", false, metrics.filter((m) => m.viewport === "desktop" && m.unbalanced?.length),
      (m) => `uma coluna termina muito antes da vizinha e deixa um vazio: ${m.unbalanced!.join(", ")}`),
    gate("evidencia_fora_do_eixo", false, metrics.filter((m) => m.page === "/" && m.viewport === "desktop" && m.offAxis?.length && m.headerLeft != null),
      (m) => `fora do eixo do cabeçalho (${m.headerLeft}px), sem composição centralizada: ${m.offAxis!.join(", ")}`),
    gate("evidencia_ritmo_repetido", false, metrics.filter((m) => m.page === "/" && m.viewport === "desktop" && m.sameLayout?.length),
      (m) => `mesma composição em seções seguidas: ${m.sameLayout!.join("; ")}`),
    gate("evidencia_cabecalho_celular", false, metrics.filter((m) => m.viewport === "celular" && ((m.headerRows ?? 0) > 2 || (m.headerHeight ?? 0) > 120)),
      (m) => `cabeçalho com ${m.headerRows} faixas e ${m.headerHeight}px de altura`),
    gate("evidencia_links_repetidos", false, metrics.filter((m) => m.dupLinks?.length), (m) => `repetidos no cabeçalho/rodapé: ${m.dupLinks!.join(", ")}`),
    gate("evidencia_formulario", false, metrics.filter((m) => m.viewport === "desktop" && ((m.formInputWidth ?? 0) > 640 || (m.formFieldGap ?? 0) > 40)),
      (m) => `campo com até ${m.formInputWidth}px de largura; até ${m.formFieldGap}px entre um campo e o rótulo do seguinte`),
  ];
}
