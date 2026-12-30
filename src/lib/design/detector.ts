import { FAKE_PROOF } from "../agents/creation/contracts/textos";
import { ILLUSTRATIVE_SEAL, parseCss, walk, type DesignV1, type MarkupNode } from "./contract";

// Detector de "cara de site feito por IA" (D41): critérios determinísticos sobre o design, inspirados
// no catálogo do Impeccable (impeccable.style/slop, Apache 2.0) e na skill frontend-design da
// Anthropic. Cada critério tem id, se é obrigatório e um detalhe legível. Heurísticas, não juízo
// estético: o juízo fica com a crítica visual; aqui só o que dá para medir.

export type DesignGate = { id: string; hard: boolean; passed: boolean; detail?: string };
type El = Exclude<MarkupNode, { slot: string }>;

const textOf = (n: El): string => [n.text ?? "", ...(n.children ?? []).map((c) => ("slot" in c ? "" : textOf(c)))].join(" ").replace(/\s+/g, " ").trim();
const isHeading = (n: El) => /^h[1-4]$/.test(n.tag);

/** Frases vagas de marketing (português), da lista de clichês. */
const VAGUE = [/solução completa/i, /tudo (o )?que você precisa/i, /pr[óo]ximo n[íi]vel/i, /desbloqu(eie|ear)/i, /revolucion(e|ar|ário)/i, /potencializ(e|ar)/i,
  /o futuro d[aeo]/i, /feito para (times|equipes) modern/i, /transforme (seu|sua)/i, /de forma simples,? r[áa]pida/i, /experi[êe]ncia (única|incrível)/i, /\bseamless\b/i];
const FORCED_CONTRAST = /\bn[ãa]o (é|são) (apenas|só|somente) [^.]{1,60}[,—-] ?(é|são)\b/i;
/** "Ícone" feito de símbolo solto (✦, ⌁, emoji) num elemento próprio. ©, ® e ™ são sinais tipográficos, não ícones. */
const GLYPH_ONLY = /^(?![©®™]+$)[\p{Extended_Pictographic}\p{So}\p{Sm}✦✧★☆•◆◇▲►→↗⌁✓✔✗]{1,2}$/u;
/** Número de passo dentro de lista ordenada: sequência real, não rótulo decorativo. */
const STEP_NUMBER = /^\d{1,2}[.)º]?$/;

/** Maior desfoque (terceiro comprimento) entre as sombras de um box-shadow. */
export function maxBlur(value: string): number {
  return Math.max(0, ...value.split(/,(?![^(]*\))/).map((sh) => {
    const lens = sh.replace(/var\([^)]*\)|color-mix\([^)]*\)/g, "").match(/-?\d*\.?\d+(px|rem|em)?/g) ?? [];
    const v = lens[2] ?? "0";
    return parseFloat(v) * (/(r?em)$/.test(v) ? 16 : 1);
  }));
}

export function designGates(d: DesignV1, ctx: { knownNumbers: Set<string> }): DesignGate[] {
  const g: DesignGate[] = [];
  const all: { n: El; parents: El[] }[] = [];
  walk(d.home, (n, parents) => all.push({ n, parents }));
  const chrome: El[] = [];
  walk([...d.chrome.header, ...d.chrome.footer], (n) => chrome.push(n));

  // Hierarquia: uma h1 na home e sem salto de nível.
  const heads = all.filter((x) => isHeading(x.n)).map((x) => Number(x.n.tag[1]));
  g.push({ id: "um_h1", hard: true, passed: heads.filter((h) => h === 1).length === 1, detail: `${heads.filter((h) => h === 1).length} h1` });
  const skip = heads.some((h, i) => i > 0 && h > heads[i - 1] + 1);
  g.push({ id: "sem_salto_de_titulo", hard: true, passed: !skip && heads[0] === 1, detail: heads.join(" ") });

  // Rótulo acima do título: texto curto imediatamente antes de um título, no mesmo pai.
  const labels: string[] = [];
  let heroLabel = false;
  const check = (siblings: MarkupNode[] | undefined, inOrderedList: boolean) => {
    const els = (siblings ?? []).filter((c): c is El => !("slot" in c));
    els.forEach((c, i) => {
      const next = els[i + 1];
      if (next && isHeading(next) && ["p", "span", "small", "div", "strong"].includes(c.tag) && !c.children?.some((x) => !("slot" in x) && isHeading(x))) {
        const t = textOf(c);
        // Número de passo numa lista ordenada é sequência real (teste real de 03/11: "1 2 3" contados como rótulos).
        if (inOrderedList && STEP_NUMBER.test(t)) return;
        if (t && t.length <= 48) { labels.push(t); if (next.tag === "h1") heroLabel = true; }
      }
    });
  };
  check(d.home, false);
  walk(d.home, (n, parents) => check(n.children, n.tag === "ol" || parents.some((p) => p.tag === "ol")));
  g.push({ id: "heroi_sem_selo", hard: true, passed: !heroLabel, detail: heroLabel ? "rótulo/selo acima do título principal" : undefined });
  g.push({ id: "rotulos_acima_de_titulo", hard: true, passed: labels.length <= 2, detail: `${labels.length} rótulo(s) acima de título (máximo 2)` });

  // Ícone feito de símbolo ou emoji.
  const glyphs = [...all.map((x) => x.n), ...chrome].filter((n) => !n.children?.length && GLYPH_ONLY.test((n.text ?? "").trim()));
  g.push({ id: "sem_icone_de_simbolo", hard: true, passed: glyphs.length === 0, detail: glyphs.length ? `${glyphs.length} "ícone" de símbolo/emoji` : undefined });

  // Números de seção sem sequência real ("01", "02"...) fora de listas ordenadas.
  const numbered = all.filter((x) => /^0\d$/.test((x.n.text ?? "").trim()) && !x.parents.some((p) => p.tag === "ol"));
  g.push({ id: "sem_secoes_numeradas", hard: false, passed: numbered.length < 3, detail: numbered.length ? `${numbered.length} rótulo(s) "0N"` : undefined });

  // CSS: classes "cartão" (fundo/borda/sombra + raio) para cards aninhados, grade de cards iguais e sombra larga com borda fina.
  const { rules } = parseCss(d.css);
  const decls = (cls: string) => rules.filter((r) => new RegExp(`\\.${cls}(?![a-z0-9-])`).test(r.selector)).flatMap((r) => r.decls);
  const classesOf = (n: El) => (n.class ?? "").split(" ").filter(Boolean);
  // Cartão é bloco: grifo (span), botão (a) e ênfase com fundo e raio não contam (validação real de 04/11).
  const INLINE = new Set(["a", "span", "strong", "em", "small", "br"]);
  const cardLike = (n: El) => !INLINE.has(n.tag) && classesOf(n).some((c) => {
    const ds = decls(c);
    const boxed = ds.some((x) => /^(border|box-shadow|background(-color)?)$/.test(x.prop) && !/^(none|0|transparent)$/.test(x.value));
    return boxed && ds.some((x) => x.prop === "border-radius" && x.value !== "0") && ds.some((x) => x.prop.startsWith("padding"));
  });
  const nested = all.filter((x) => cardLike(x.n) && x.parents.some(cardLike));
  g.push({ id: "sem_cards_aninhados", hard: true, passed: nested.length === 0, detail: nested.length ? `${nested.length} cartão(ões) dentro de cartão` : undefined });
  let grids = 0;
  walk(d.home, (n) => {
    const kids = (n.children ?? []).filter((c): c is El => !("slot" in c));
    if (kids.length >= 3 && kids.every(cardLike)) {
      const shape = (k: El) => (k.children ?? []).map((c) => ("slot" in c ? "slot" : c.tag)).join(",");
      if (new Set(kids.map(shape)).size === 1) grids++;
    }
  });
  g.push({ id: "no_maximo_uma_grade_de_cards_iguais", hard: true, passed: grids <= 1, detail: `${grids} grade(s) de cartões idênticos` });
  const thinWide = rules.filter((r) => r.decls.some((x) => x.prop === "box-shadow" && maxBlur(x.value) >= 16) && r.decls.some((x) => x.prop === "border" && /^1px\b/.test(x.value)));
  g.push({ id: "sem_borda_fina_com_sombra_larga", hard: true, passed: thinWide.length === 0, detail: thinWide.map((r) => r.selector).join(", ") || undefined });
  const sideTab = rules.filter((r) => r.decls.some((x) => /^border-(left|right)(-width)?$/.test(x.prop) && Number(/(\d+)px/.exec(x.value)?.[1] ?? 0) >= 3)
    && r.decls.some((x) => x.prop === "border-radius" && x.value !== "0"));
  g.push({ id: "sem_faixa_lateral_decorativa", hard: true, passed: sideTab.length === 0, detail: sideTab.map((r) => r.selector).join(", ") || undefined });

  // Cor e efeitos: texto em gradiente, halo radial, gradientes demais, glassmorphism.
  const css = d.css.replace(/\/\*[\s\S]*?\*\//g, "");
  g.push({ id: "sem_texto_em_gradiente", hard: true, passed: !/background-clip\s*:\s*text|text-fill-color\s*:\s*transparent/i.test(css) });
  g.push({ id: "sem_halo_radial", hard: true, passed: !/radial-gradient/i.test(css) });
  const gradients = (css.match(/linear-gradient|conic-gradient/gi) ?? []).length;
  g.push({ id: "gradientes_contidos", hard: true, passed: gradients <= 1, detail: `${gradients} gradiente(s) (máximo 1)` });
  g.push({ id: "sem_vidro_decorativo", hard: false, passed: !/backdrop-filter/i.test(css) });

  // Movimento: sem infinito, sem elástico; com preferência por menos movimento quando houver animação.
  const animated = /@keyframes|animation\s*:|transition\s*:/i.test(css);
  g.push({ id: "sem_movimento_infinito", hard: true, passed: !/\binfinite\b/i.test(css) });
  const elastic = [...css.matchAll(/cubic-bezier\(([^)]*)\)/gi)].some((m) => m[1].split(",").map(Number).some((v, i) => (i === 1 || i === 3) && (v < 0 || v > 1)));
  g.push({ id: "sem_easing_elastico", hard: true, passed: !elastic });
  g.push({ id: "respeita_menos_movimento", hard: true, passed: !animated || /prefers-reduced-motion/i.test(css) });

  // Conteúdo honesto: selo nas seções ilustrativas; números só das entregas fora delas.
  const sections = d.home.filter((n): n is El => !("slot" in n));
  const missingSeal = d.ilustrativo.filter((id) => { const s = sections.find((x) => x.id === id); return !s || !textOf(s).includes(ILLUSTRATIVE_SEAL); });
  g.push({ id: "selo_nos_dados_ilustrativos", hard: true, passed: missingSeal.length === 0, detail: missingSeal.length ? `sem selo: ${missingSeal.join(", ")}` : undefined });
  const publicText = sections.filter((s) => !d.ilustrativo.includes(s.id ?? "")).map(textOf).join(" ");
  const nums = [...publicText.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0]).filter((n) => !ctx.knownNumbers.has(n.replace(/\D/g, "")) && !/^20\d\d$/.test(n));
  g.push({ id: "sem_numero_inventado", hard: true, passed: nums.length === 0, detail: nums.length ? nums.slice(0, 6).join(", ") : undefined });
  const fake = FAKE_PROOF.test(publicText);
  g.push({ id: "sem_prova_inventada", hard: true, passed: !fake });
  const vague = VAGUE.filter((re) => re.test(publicText)).length + (FORCED_CONTRAST.test(publicText) ? 1 : 0);
  g.push({ id: "sem_frase_vaga", hard: true, passed: vague <= 1, detail: `${vague} frase(s) vaga(s) de marketing` });
  const sentences = Math.max(1, publicText.split(/[.!?]+\s/).length);
  const dashes = (publicText.match(/—/g) ?? []).length;
  g.push({ id: "travessao_contido", hard: false, passed: dashes <= Math.ceil(sentences / 3), detail: `${dashes} travessão(ões) em ${sentences} frase(s)` });

  // Controles: tirar o contorno de foco sem outro indicador deixa o teclado sem saber onde está (falha inequívoca);
  // sem nenhum estado de passagem do mouse, links e botões não se anunciam (evidência para a crítica).
  const focusKilled = rules.filter((r) => !/:focus-visible/.test(r.selector) && r.decls.some((x) => x.prop === "outline" && /^(none|0)$/.test(x.value)));
  const focusRule = rules.some((r) => /:focus(-visible)?/.test(r.selector) && r.decls.some((x) => /^(outline|box-shadow|border(-color)?|text-decoration)$/.test(x.prop) && !/^(none|0)$/.test(x.value)));
  g.push({ id: "foco_visivel", hard: true, passed: focusKilled.length === 0 || focusRule, detail: focusKilled.length && !focusRule ? `contorno de foco removido em ${focusKilled.map((r) => r.selector).join(", ").slice(0, 120)}` : undefined });
  g.push({ id: "evidencia_estados_de_interacao", hard: false, passed: rules.some((r) => /:hover/.test(r.selector)), detail: "nenhuma regra de :hover para links ou botões" });

  // Composição: mesma estrutura em 3+ seções (evidência; repetição pode ser intencional).
  const shapeOf = (s: El) => (s.children ?? []).filter((c): c is El => !("slot" in c)).map((c) => `${c.tag}.${classesOf(c).join(".")}:${(c.children ?? []).filter((k) => !("slot" in k)).length}`).join("|");
  const shapes = new Map<string, string[]>();
  for (const s of sections) shapes.set(shapeOf(s), [...(shapes.get(shapeOf(s)) ?? []), s.id ?? "?"]);
  const repeated = [...shapes.values()].filter((ids) => ids.length >= 3);
  g.push({ id: "evidencia_composicao_repetida", hard: false, passed: repeated.length === 0, detail: repeated.length ? `mesma estrutura em: ${repeated.map((ids) => ids.join(", ")).join("; ")}` : undefined });

  // Imagens com texto alternativo.
  const imgs = all.filter((x) => x.n.tag === "img");
  g.push({ id: "imagens_com_alt", hard: true, passed: imgs.every((x) => (x.n.attrs?.alt ?? "").trim().length > 0 || x.n.attrs?.["aria-hidden"] === "true") });
  return g;
}
