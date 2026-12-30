import { z } from "zod";
import type { Block } from "../../../documents/model";
import { contrast, FONT_NAMES, FONTS, sanitizeSvg, textOn } from "../brand";
import {
  ALERT_JSON, AlertSchema, allStrings, FINDING_JSON, FindingSchema, findingText, js, sourcesBlocks,
  type CreationContract, type CreationInput, t
} from "../contract";
import type { Source } from "../sources";

// Designer de marca (fase branding → entrega "marca"): conceito, paleta com papéis, tipografia de
// fontes livres, símbolo em SVG e regras de uso. Pesquisa a linguagem visual da categoria para se
// diferenciar. O código mede contraste (WCAG) nos temas claro e escuro, confere as fontes, a forma
// e reescreve o SVG validado. 0.3.0 (D40): tema escuro, forma e "como aplicar" para o Guia de design.

const ROLES = ["primaria", "secundaria", "destaque", "fundo", "superficie", "texto", "texto_suave", "borda"] as const;
const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const DARK_ROLES = ["fundo", "texto", "primaria", "neutra", "superficie", "borda"] as const;
const TemaEscuro = z.object({ fundo: HEX, texto: HEX, primaria: HEX, neutra: HEX, superficie: HEX, borda: HEX });
const CANTOS = ["retos", "suaves", "arredondados"] as const;
const Forma = z.object({ cantos: z.enum(CANTOS), raio_px: z.number().int().min(0).max(24), descricao: t(300).min(1) });
// 0.4.0 (D41): guia de estilo para o site. Escala de espaçamento, regras "nunca" e referências pesquisadas.
const Espacamento = z.object({ base: z.union([z.literal(4), z.literal(8)]), passos: z.array(z.number().int().min(2).max(160)).min(6).max(8) });
const Referencia = z.object({ fonte: z.string().regex(/^[A-Z]\d{1,3}$/), o_que_aproveitar: z.object({ tipografia: t(200).min(1), espaco: t(200).min(1), cor: t(200).min(1), heroi: t(200).min(1) }) });
/** Fontes batidas (Impeccable): não servem de título, onde a identidade mais aparece. */
const OVERUSED_TITLE_FONTS = ["Inter"];

export const MarcaOut = z.object({
  resumo: t(1000).min(1),
  conceito: t(600).min(1),
  personalidade: z.array(t(80).min(1)).min(3).max(5),
  como_aplicar: t(600).min(1),
  paleta: z.array(z.object({ nome: t(40).min(1), hex: HEX, papel: z.enum(ROLES), uso: t(200) })).min(5).max(8),
  tema_escuro: TemaEscuro,
  forma: Forma,
  espacamento: Espacamento,
  nunca: z.array(t(120).min(1)).min(2).max(5),
  // Mínimo 1 (0.4.1): sem duas boas referências na pesquisa, o agente não inventa a segunda; alerta não obrigatório abaixo de 2.
  // 0.4.2 (B2, 14/11/2026): mínimo 0. Com a leitura de página falhando, exigir 1 empurrava o modelo a inventar (ou reprovava).
  referencias: z.array(Referencia).max(3),
  tipografia: z.object({ titulos: z.enum(FONT_NAMES as [string, ...string[]]), texto: z.enum(FONT_NAMES as [string, ...string[]]), justificativa: t(400).min(1) }),
  simbolo: z.object({ svg: z.string().max(12_000), descricao: t(400).min(1), significado: t(400).min(1) }),
  aplicacoes: z.array(t(200).min(1)).max(5),
  restricoes: z.array(t(200).min(1)).max(5),
  diferenciacao: z.array(FindingSchema).max(4),
  alertas: z.array(AlertSchema).max(3),
  limites: t(600),
});
export type MarcaT = z.infer<typeof MarcaOut>;

/** Leitura de entregas gravadas: anteriores à 0.3.0 sem tema escuro, forma e "como aplicar"; à 0.4.0, sem espaçamento, regras e referências. */
export const MarcaRead = MarcaOut.extend({ como_aplicar: MarcaOut.shape.como_aplicar.optional(), tema_escuro: TemaEscuro.optional(), forma: Forma.optional(),
  espacamento: Espacamento.optional(), nunca: MarcaOut.shape.nunca.optional(), referencias: MarcaOut.shape.referencias.optional() });
export type MarcaReadT = z.infer<typeof MarcaRead>;

const JSON_SCHEMA = js.obj({
  resumo: js.str("Até 3 frases."),
  conceito: js.str("A ideia central da identidade, ligada à tese e ao público."),
  como_aplicar: js.str("Um parágrafo para quem vai aplicar a marca: o tom das cores, o contraste, a tipografia e as formas, em linguagem concreta."),
  personalidade: js.arr(js.str(""), "3 a 5 traços."),
  paleta: js.arr(js.obj({ nome: js.str(""), hex: js.str("#rrggbb"), papel: js.enum(ROLES), uso: js.str("") }),
    "5 a 8 cores, com ao menos primaria, destaque, fundo e texto (borda é opcional). Texto sobre fundo com contraste de 4,5:1 ou mais."),
  tema_escuro: js.obj({ fundo: js.str("#rrggbb"), texto: js.str("#rrggbb"), primaria: js.str("#rrggbb"), neutra: js.str("#rrggbb"), superficie: js.str("#rrggbb"), borda: js.str("#rrggbb") }),
  espacamento: js.obj({ base: js.int("4 ou 8.", [4, 8]), passos: js.arr(js.int("px"), "6 a 8 valores crescentes, múltiplos da base (ex.: 4, 8, 12, 16, 24, 32, 48, 64).") }),
  nunca: js.arr(js.str("Regra curta, específica desta marca."), "2 a 5 regras do que nunca fazer no site (ex.: \"sem gradiente\", \"sem ícone em quadradinho acima de título\")."),
  referencias: js.arr(js.obj({ fonte: js.str("Id do registro de fontes da página de referência."),
    o_que_aproveitar: js.obj({ tipografia: js.str(""), espaco: js.str(""), cor: js.str(""), heroi: js.str("Como a primeira dobra é composta.") }) }),
    "Até 3 sites de referência pesquisados (Land-book, Godly, Mobbin, Dribbble ou da categoria), de preferência 2 ou 3: o que aproveitar, nunca para copiar. Só os que você realmente encontrou; se a pesquisa não achou nenhum, deixe vazio e registre em limites."),
  forma: js.obj({ cantos: js.enum(CANTOS), raio_px: js.int("Raio dos cantos em px: 0 para retos, 2 a 8 para suaves, 9 a 24 para arredondados."), descricao: js.str("Como as formas devem ser usadas.") }),
  tipografia: js.obj({ titulos: js.enum(FONT_NAMES), texto: js.enum(FONT_NAMES), justificativa: js.str("") }),
  simbolo: js.obj({
    svg: js.str("SVG do símbolo, sem texto: só svg, g, path, circle, ellipse, rect, line, polyline, polygon, defs, linearGradient, radialGradient, stop e title; viewBox obrigatório; cores em #rrggbb; sem style, script, href, image, text ou fontes; até 12 mil caracteres."),
    descricao: js.str("Como o símbolo é desenhado."), significado: js.str("O que representa."),
  }),
  aplicacoes: js.arr(js.str(""), "Até 5 usos recomendados."),
  restricoes: js.arr(js.str(""), "Até 5 usos proibidos."),
  diferenciacao: js.arr(FINDING_JSON, "Até 4: como a categoria se apresenta (pesquisa) e como esta marca se distingue."),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases."),
});

/** Raio compatível com o tipo de canto declarado. */
const formaCoerente = (f: { cantos: (typeof CANTOS)[number]; raio_px: number }) =>
  f.cantos === "retos" ? f.raio_px === 0 : f.cantos === "suaves" ? f.raio_px >= 2 && f.raio_px <= 8 : f.raio_px >= 9 && f.raio_px <= 24;

const pick = (o: MarcaT, role: (typeof ROLES)[number]) => o.paleta.find((c) => c.papel === role)?.hex;

export const marcaContract: CreationContract<MarcaT> = {
  kind: "marca",
  prefix: "M",
  schema: MarcaOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 3,
  requirements: [
    "Paleta com os papéis primaria, destaque, fundo e texto (pelo menos).",
    "Contraste (WCAG): texto sobre fundo de 4,5:1 ou mais; texto branco ou escuro sobre a primária de 4,5:1 ou mais; no tema escuro, texto sobre fundo de 4,5:1 ou mais e primária sobre fundo de 3:1 ou mais. Confira as contas antes de responder.",
    "Forma: cantos \"retos\" com raio 0; \"suaves\" com raio de 2 a 8 px; \"arredondados\" com raio de 9 a 24 px.",
    "Espaçamento: cada passo é múltiplo da base e maior que o anterior.",
    "Títulos nunca em Inter; as duas fontes vêm da lista permitida no formato.",
    "Referências só com id de fonte do registro (pode ficar vazia se nenhuma página boa foi lida).",
    "Símbolo em SVG válido: viewBox, só os elementos listados no formato, todo atributo com valor entre aspas, toda tag fechada, sem comentários, DOCTYPE nem \"&\", cores #rrggbb.",
  ],
  minDomains: 2,
  brief: () => `Pesquise como as marcas desta categoria e dos concorrentes encontrados se apresentam hoje (cores dominantes, estilo dos símbolos, tom visual) e tendências recentes de identidade visual para startups deste setor. O objetivo é criar uma identidade original e distinta: anote o que é clichê na categoria para evitar. Não copie nenhuma marca.`,
  findings: (o) => o.diferenciacao,
  texts: (o) => allStrings({ ...o, simbolo: { ...o.simbolo, svg: "" } }),
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const gates = [];
    const roles = new Set(o.paleta.map((c) => c.papel));
    const missing = (["primaria", "destaque", "fundo", "texto"] as const).filter((r) => !roles.has(r));
    gates.push({ id: "paleta_completa", hard: true, passed: missing.length === 0, detail: missing.length ? `faltam: ${missing.join(", ")}` : undefined });
    const fg = pick(o, "texto");
    const bg = pick(o, "fundo");
    const ratio = fg && bg ? contrast(fg, bg) : null;
    gates.push({ id: "contraste_texto", hard: true, passed: ratio !== null && ratio >= 4.5, detail: `texto sobre fundo ${ratio ?? "?"}:1; mínimo 4,5:1 (WCAG AA)` });
    const primary = pick(o, "primaria");
    const onPrimary = primary ? textOn(primary).ratio : 0;
    gates.push({ id: "contraste_botao", hard: true, passed: onPrimary >= 4.5, detail: `melhor texto sobre a primária ${onPrimary}:1; mínimo 4,5:1` });
    const svg = sanitizeSvg(o.simbolo.svg);
    gates.push({ id: "simbolo_svg_seguro", hard: true, passed: svg.ok, detail: svg.ok ? `${svg.nodes} elemento(s)` : svg.error });
    gates.push({ id: "fontes_permitidas", hard: true, passed: Boolean(FONTS[o.tipografia.titulos] && FONTS[o.tipografia.texto]) });
    const d = o.tema_escuro;
    const darkText = contrast(d.texto, d.fundo);
    gates.push({ id: "contraste_escuro_texto", hard: true, passed: darkText !== null && darkText >= 4.5, detail: `tema escuro: texto sobre fundo ${darkText ?? "?"}:1; mínimo 4,5:1` });
    const darkPrimary = contrast(d.primaria, d.fundo);
    gates.push({ id: "contraste_escuro_primaria", hard: true, passed: darkPrimary !== null && darkPrimary >= 3, detail: `tema escuro: primária sobre fundo ${darkPrimary ?? "?"}:1; mínimo 3:1` });
    gates.push({ id: "forma_coerente", hard: true, passed: formaCoerente(o.forma), detail: `${o.forma.cantos}, raio ${o.forma.raio_px}px` });
    gates.push({ id: "titulo_sem_fonte_batida", hard: true, passed: !OVERUSED_TITLE_FONTS.includes(o.tipografia.titulos), detail: `títulos em ${o.tipografia.titulos}` });
    const p = o.espacamento.passos;
    gates.push({ id: "espacamento_coerente", hard: true, passed: p.every((x, i) => x % o.espacamento.base === 0 && (i === 0 || x > p[i - 1])),
      detail: `base ${o.espacamento.base}: ${p.join(", ")}` });
    const ids = new Set(g.registry.map((s) => s.id));
    const bad = o.referencias.filter((r) => !ids.has(r.fonte)).map((r) => r.fonte);
    gates.push({ id: "referencias_suficientes", hard: false, passed: o.referencias.length >= 2, detail: `${o.referencias.length} referência(s); o ideal são 2 ou 3` });
    gates.push({ id: "referencias_pesquisadas", hard: true, passed: bad.length === 0, detail: bad.length ? `fontes inexistentes: ${bad.join(", ")}` : `${o.referencias.length} referência(s)` });
    return gates;
  },
  simulated: (input, registry) => simulatedMarca(input, registry),
  title: () => "Identidade visual",
  summary: (o) => o.resumo,
  document: (o, registry) => marcaBlocks(o, registry),
};

function marcaBlocks(o: MarcaT, registry: Source[]): Block[] {
  const b: Block[] = [
    { t: "h", text: "Resumo" }, { t: "p", text: o.resumo },
    { t: "h", text: "Como aplicar a marca" }, { t: "p", text: o.como_aplicar },
    { t: "h", text: "Conceito" }, { t: "p", text: o.conceito },
    { t: "h", text: "Personalidade" }, { t: "list", items: o.personalidade },
    { t: "h", text: "Paleta" }, { t: "list", items: o.paleta.map((c) => `${c.nome} ${c.hex.toUpperCase()} (${c.papel.replace("_", " ")}): ${c.uso}`) },
    { t: "h", text: "Tema escuro" }, { t: "list", items: DARK_ROLES.map((k) => `${k.replace("_", " ")}: ${o.tema_escuro[k].toUpperCase()}`) },
    { t: "h", text: "Forma" }, { t: "p", text: `Cantos ${o.forma.cantos}, raio de ${o.forma.raio_px}px. ${o.forma.descricao}` },
    { t: "h", text: "Espaçamento" }, { t: "p", text: `Base de ${o.espacamento.base}px: ${o.espacamento.passos.join(", ")}.` },
    { t: "h", text: "Nunca" }, { t: "list", items: o.nunca },
    { t: "h", text: "Referências" }, { t: "list", items: o.referencias.map((r) => `${r.fonte}: tipografia ${r.o_que_aproveitar.tipografia}; espaço ${r.o_que_aproveitar.espaco}; cor ${r.o_que_aproveitar.cor}; herói ${r.o_que_aproveitar.heroi}`) },
    { t: "h", text: "Tipografia" }, { t: "fields", items: [
      { label: "Títulos", value: o.tipografia.titulos }, { label: "Texto", value: o.tipografia.texto }, { label: "Por quê", value: o.tipografia.justificativa },
    ] },
    { t: "h", text: "Símbolo" }, { t: "p", text: `${o.simbolo.descricao} ${o.simbolo.significado}` },
    { t: "note", tone: "info", text: "Os arquivos (símbolo em SVG, cores em CSS e o guia em JSON) ficam disponíveis para baixar nesta entrega." },
  ];
  if (o.aplicacoes.length) b.push({ t: "h", text: "Como usar" }, { t: "list", items: o.aplicacoes });
  if (o.restricoes.length) b.push({ t: "h", text: "O que evitar" }, { t: "list", items: o.restricoes });
  if (o.diferenciacao.length) b.push({ t: "h", text: "Como se diferencia da categoria" }, { t: "list", items: o.diferenciacao.map(findingText) });
  if (o.alertas.length) b.push({ t: "h", text: "Alertas" }, { t: "list", items: o.alertas.map((a) => a.descricao) });
  if (o.limites) b.push({ t: "h", text: "Limites" }, { t: "p", text: o.limites });
  b.push(...sourcesBlocks(registry, "M"));
  return b;
}

// Tema escuro de demonstração para cada paleta: fundo, texto, primária, neutra, superfície, borda.
const DARK = [
  ["#0f1724", "#e8eef5", "#f2a541", "#1c2636", "#162030", "#2a3648"],
  ["#17231e", "#edf4ef", "#9bc8af", "#293a31", "#202e27", "#35473d"],
  ["#16121f", "#f1edf9", "#5fd3b6", "#2a2438", "#1f1a2b", "#3a3349"],
];
const PALETTES = [
  ["#1f3a5f", "#e8eef5", "#f2a541", "#fbfbf8", "#ffffff", "#14181f", "#4a5563"],
  ["#2d5a3d", "#e6efe8", "#d9643a", "#fafaf7", "#ffffff", "#161b17", "#4b5650"],
  ["#4b2e83", "#ece7f6", "#16a085", "#fbfaff", "#ffffff", "#17141f", "#544d63"],
];
function simulatedMarca(input: CreationInput, registry: Source[]): MarcaT {
  const tag = "[Simulação]";
  const idx = [...input.companyName].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTES.length;
  const p = PALETTES[idx];
  const d = DARK[idx];
  const ids = registry.filter((s) => s.id.startsWith("M")).map((s) => s.id);
  return {
    resumo: `${tag} Identidade de demonstração, sem pesquisa nem design real.`,
    conceito: `${tag} Conceito a definir.`,
    como_aplicar: `${tag} Fundo claro, texto escuro e a cor primária só em botões e destaques.`,
    personalidade: ["clara", "confiável", "direta"],
    paleta: [
      { nome: "Primária", hex: p[0], papel: "primaria", uso: "Botões e destaques" },
      { nome: "Secundária", hex: p[1], papel: "secundaria", uso: "Fundos de seção" },
      { nome: "Destaque", hex: p[2], papel: "destaque", uso: "Detalhes" },
      { nome: "Fundo", hex: p[3], papel: "fundo", uso: "Fundo da página" },
      { nome: "Superfície", hex: p[4], papel: "superficie", uso: "Cartões" },
      { nome: "Texto", hex: p[5], papel: "texto", uso: "Texto principal" },
      { nome: "Texto suave", hex: p[6], papel: "texto_suave", uso: "Legendas" },
    ],
    tema_escuro: { fundo: d[0], texto: d[1], primaria: d[2], neutra: d[3], superficie: d[4], borda: d[5] },
    forma: { cantos: "suaves", raio_px: 6, descricao: `${tag} Cantos levemente arredondados.` },
    espacamento: { base: 4, passos: [4, 8, 12, 16, 24, 32, 48, 64] },
    nunca: [`${tag} Sem gradiente.`, `${tag} Sem ícone em quadradinho acima de título.`],
    referencias: (ids.length >= 2 ? ids.slice(0, 2) : ["M1", "M2"]).map((fonte) => ({ fonte,
      o_que_aproveitar: { tipografia: `${tag} Título grande.`, espaco: `${tag} Respiro generoso.`, cor: `${tag} Uma cor de destaque.`, heroi: `${tag} Título à esquerda.` } })),
    tipografia: { titulos: "Space Grotesk", texto: "Inter", justificativa: `${tag} Escolha de demonstração.` },
    simbolo: { svg: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="24" fill="${p[0]}"/><rect x="26" y="18" width="12" height="28" rx="6" fill="${p[2]}"/></svg>`,
      descricao: `${tag} Círculo com barra.`, significado: `${tag} Sem significado real.` },
    aplicacoes: [], restricoes: [],
    diferenciacao: ids[0] ? [{ afirmacao: `${tag} Categoria não pesquisada.`, tipo: "fato_pesquisado", fontes: [ids[0]] }] : [],
    alertas: [], limites: `${tag} Nada aqui foi desenhado de verdade.`,
  };
}
