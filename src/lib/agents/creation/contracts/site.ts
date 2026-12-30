import { z } from "zod";
import type { Block } from "../../../documents/model";
import { validateDesign, type DesignV1, type MarkupNode } from "../../../design/contract";
import { designGates } from "../../../design/detector";
import { parseHtml } from "../../../design/html";
import { tokensFromBrand } from "../../../design/tokens";
import { stripMissingImages, type GeneratedImage } from "../../../design/images";
import { ALERT_JSON, AlertSchema, allStrings, js, sourcesBlocks, type CreationContract, type CreationInput, t } from "../contract";
import type { Source } from "../sources";
import type { MarcaReadT } from "./marca";
import type { TextosT } from "./textos";

// Diretor de site (fase building, D41): desenha e constrói o site a partir da marca, dos textos e da
// pesquisa aceitos. Numa resposta, em ordem: PLANO (conceito, abertura em palavras, seções com
// wireframe, necessidade de imagem), REVISÃO do plano contra clichês e o guia da marca, e o SITE
// (HTML restrito + CSS só com os tokens). O código converte o HTML numa árvore, valida (forma e
// segurança) e roda o detector de cara de IA. Tokens vêm da marca, pelo código: o agente não
// escolhe cor nem fonte.

const SLUG = z.string().regex(/^[a-z][a-z0-9-]{0,40}$/);
/**
 * Listas que só documentam o plano (clichês evitados, notas, edição): ficam os primeiros itens até o
 * limite, em vez de reprovar um site inteiro por um item a mais (0.2.1, visto no teste real do 0.2.0).
 */
const notes = <T extends z.ZodTypeAny>(item: T, min: number, max: number) => z.preprocess((v) => (Array.isArray(v) ? v.slice(0, max) : v), z.array(item).min(min).max(max));

export const SiteOut = z.object({
  plano: z.object({
    conceito: t(800).min(1),
    abertura: t(1200).min(1),
    secoes: z.array(z.object({ id: SLUG, papel: t(240).min(1), layout: t(800).min(1), wireframe: t(900).min(1) })).min(4).max(9),
    elemento_memoravel: t(400).min(1),
    imagem: z.object({ necessidade: z.enum(["nenhuma", "prova_de_produto", "foto"]), justificativa: t(400).min(1),
      pedidos: z.array(z.object({ id: SLUG, descricao: t(600).min(1), alt: t(200).min(1) })).max(4) }),
    evitar: notes(t(200).min(1), 3, 12),
    notas_da_marca: notes(t(300).min(1), 0, 6),
  }),
  revisao: z.object({ mudancas: notes(z.object({ antes: t(240).min(1), depois: t(240).min(1), por_que: t(240).min(1) }), 1, 8),
    edicao: notes(t(300).min(1), 0, 8) }),
  site: z.object({
    css: z.string().max(48 * 1024),
    cabecalho_html: z.string().max(8_000),
    rodape_html: z.string().max(8_000),
    home_html: z.string().max(100_000),
    prose_class: SLUG,
    form_class: SLUG,
    painel_tema: z.enum(["claro", "escuro"]),
    ilustrativo: z.array(SLUG).max(3),
  }),
  alertas: z.array(AlertSchema).max(3),
  limites: t(500),
});
export type SiteT = z.infer<typeof SiteOut>;

const JSON_SCHEMA = js.obj({
  plano: js.obj({
    conceito: js.str("A ideia visual do site em 1-2 frases, tirada do mundo deste negócio (não um estilo genérico). Até 800 caracteres."),
    abertura: js.str("A primeira dobra descrita em palavras, como um diretor de arte: alinhamento, escala do título, o que fica ao lado, o que NÃO tem. Até 1200 caracteres."),
    secoes: js.arr(js.obj({ id: js.str("slug da seção (vira id no HTML): minúsculas, números e hífen, começando por letra, até 41 caracteres"), papel: js.str("Para que a seção existe. Até 240 caracteres."),
      layout: js.str("Composição em palavras (colunas, alinhamento, ritmo, fundo). Até 800 caracteres."), wireframe: js.str("Wireframe ASCII curto (até 900 caracteres).") }), "4 a 9 seções, na ordem da página."),
    elemento_memoravel: js.str("O único elemento que a pessoa vai lembrar. O resto é contido. Até 400 caracteres."),
    imagem: js.obj({ necessidade: js.enum(["nenhuma", "prova_de_produto", "foto"]), justificativa: js.str("Por quê. Software: prova do produto em HTML. Até 400 caracteres."),
      pedidos: js.arr(js.obj({ id: js.str("slug da imagem (usado como src=\"asset:ID\")"), descricao: js.str("Descrição para gerar a imagem: cena, luz, enquadramento, na direção da marca. Sem pessoas reais, logos ou marcas de terceiros. Até 600 caracteres."),
        alt: js.str("Texto alternativo. Até 200 caracteres.") }), "Só se a necessidade for foto: até 4. Vazio nos outros casos.") }),
    evitar: js.arr(js.str("Até 200 caracteres."), "3 a 12 clichês que este site evita de propósito (os mais relevantes; não repita a lista inteira)."),
    notas_da_marca: js.arr(js.str("Até 300 caracteres."), "Até 6: só as decisões da marca que mais pesaram no layout e os conflitos encontrados, com a solução. Vazio se não houver."),
  }),
  revisao: js.obj({ mudancas: js.arr(js.obj({ antes: js.str("Até 240 caracteres."), depois: js.str("Até 240 caracteres."), por_que: js.str("Até 240 caracteres.") }),
    "1 a 8 trocas feitas ao revisar o plano contra o guia da marca, as regras \"nunca\" e a lista de clichês."),
    edicao: js.arr(js.str("Até 300 caracteres."), "Até 8: redundâncias cortadas ou fundidas e repetições mantidas de propósito, sem perder informação essencial.") }),
  site: js.obj({
    css: js.str("Folha completa do site. Só var(--cor-*), var(--fonte-titulo), var(--fonte-texto), var(--raio), var(--espaco-N). Responsiva. Até 48 KB."),
    cabecalho_html: js.str("HTML restrito do cabeçalho, com <slot name=\"logo\"></slot> e/ou <slot name=\"nome\"></slot>. Até 8000 caracteres."),
    rodape_html: js.str("HTML restrito do rodapé, com <slot name=\"legal_links\"></slot> obrigatório. Até 8000 caracteres."),
    home_html: js.str("HTML restrito da página inicial: <section> com id para cada seção do plano. Até 100000 caracteres."),
    prose_class: js.str("Classe aplicada às páginas de texto (privacidade, termos, cookies, seus dados)."),
    form_class: js.str("Classe aplicada ao formulário de contato."),
    painel_tema: js.enum(["claro", "escuro"]),
    ilustrativo: js.arr(js.str("id de seção"), "Seções com dados de exemplo (prova do produto). Cada uma mostra o texto exato \"Dados ilustrativos\". Até 3."),
  }),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases (até 500 caracteres): o que este site ainda não mostra (ex.: imagens reais)."),
});

export type DesignBuild = { ok: true; design: DesignV1 } | { ok: false; error: string };

/** Saída do agente → design (árvore validada pelo analisador). Tokens da marca, pelo código. */
export function toDesign(o: SiteT, marca: MarcaReadT, images?: GeneratedImage[]): DesignBuild {
  const parts: Record<string, MarkupNode[]> = {};
  for (const [k, src] of [["header", o.site.cabecalho_html], ["footer", o.site.rodape_html], ["home", o.site.home_html]] as const) {
    const r = parseHtml(src);
    if (!r.ok) return { ok: false, error: `${k}: ${r.error}` };
    parts[k] = r.nodes;
  }
  return { ok: true, design: {
    version: 1, tokens: tokensFromBrand(marca), css: o.site.css,
    chrome: { header: parts.header, footer: parts.footer }, home: parts.home,
    page: { prose_class: o.site.prose_class, form_class: o.site.form_class }, painel: { tema: o.site.painel_tema },
    // Imagens: pedidas no plano; só ficam as que existem de fato (geradas). Sem lista (validação), contam as pedidas.
    assets: (images ?? o.plano.imagem.pedidos.map((p) => ({ id: p.id, mediaType: "image/webp" as const, b64: "", alt: p.alt })))
      .map((g) => ({ id: g.id, kind: "image" as const, file: `${g.id}.b64`, mediaType: g.mediaType, alt: g.alt })),
    ilustrativo: o.site.ilustrativo,
  } };
}

/**
 * Design que vai para o site: o do agente, com as imagens que existem de fato. Imagem pedida e não
 * gerada (simulação, geração indisponível ou recusada) sai do HTML e do CSS.
 */
export function finalDesign(o: SiteT, marca: MarcaReadT, generated: GeneratedImage[]): DesignBuild {
  const built = toDesign(o, marca);
  if (!built.ok) return built;
  const stripped = stripMissingImages(built.design, new Set(generated.map((g) => g.id)));
  return { ok: true, design: { ...stripped, assets: generated.map((g) => ({ id: g.id, kind: "image" as const, file: `${g.id}.b64`, mediaType: g.mediaType, alt: g.alt })) } };
}

const knownNumbers = (i: CreationInput) => new Set([...JSON.stringify([i.decisions, i.deliverables]).matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0].replace(/\D/g, "")));

/** Variáveis usadas no CSS precisam existir nos tokens. */
function unknownVars(css: string, d: DesignV1): string[] {
  const ok = new Set([...Object.keys(d.tokens.cores).map((k) => `--cor-${k}`), "--fonte-titulo", "--fonte-texto", "--raio", ...d.tokens.espacamento.map((_, i) => `--espaco-${i + 1}`)]);
  return [...new Set([...css.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1]).filter((v) => !ok.has(v)))];
}

// Correção pontual (economia, 27/11/2026): reprovado num critério determinístico (cartão dentro de
// cartão, variável inexistente, regra de CSS), o site raramente precisa ser refeito inteiro. O modelo
// devolve só edições exatas; o código aplica, e o resultado passa pelos MESMOS schema e critérios.
// Qualquer edição que não se aplica exatamente uma vez descarta a correção inteira (o executor então
// refaz o site como antes). Sem afrouxar nada: o código nunca aceita o que a construção completa reprovaria.
const REPAIR_FIELDS = ["css", "cabecalho_html", "rodape_html", "home_html"] as const;
const REPAIR_MAX_EDITS = 20;
export const SiteRepair = z.object({
  edicoes: z.array(z.object({ campo: z.enum(REPAIR_FIELDS), trecho_atual: z.string().min(1).max(4_000), novo_trecho: z.string().max(8_000) })).max(REPAIR_MAX_EDITS),
  resumo: z.string().max(600),
});
const REPAIR_JSON = js.obj({
  edicoes: js.arr(js.obj({
    campo: js.enum(REPAIR_FIELDS),
    trecho_atual: js.str("Trecho copiado literalmente do campo na resposta anterior, que aparece uma única vez nele. Até 4000 caracteres."),
    novo_trecho: js.str("O que entra no lugar. Até 8000 caracteres."),
  }), `Até ${REPAIR_MAX_EDITS} edições mínimas, na ordem em que devem ser aplicadas. Vazio se a correção exigir refazer o site.`),
  resumo: js.str("Uma frase: o que foi corrigido. Até 600 caracteres."),
});
const REPAIR_INSTRUCTION = `Correção pontual: a resposta anterior (JSON abaixo, dado) foi reprovada só nos critérios listados. Não refaça o site. Devolva apenas as edições mínimas que corrigem esses critérios: cada edição troca um trecho exato de um campo (copiado literalmente da resposta anterior, e que apareça uma única vez naquele campo) por um novo trecho. Mantenha o plano, a identidade, os textos e todas as regras técnicas; não introduza outro problema. Se a correção exigir refazer a página, devolva a lista de edições vazia.`;

/** Aplica as edições exatas; null se alguma não se aplica (trecho ausente ou repetido) ou se não houver edição. */
export function applySiteRepair(o: SiteT, raw: unknown): SiteT | null {
  const p = SiteRepair.safeParse(raw);
  if (!p.success || p.data.edicoes.length === 0) return null;
  const site = { ...o.site };
  for (const e of p.data.edicoes) {
    const cur = site[e.campo];
    const at = cur.indexOf(e.trecho_atual);
    if (at < 0 || cur.indexOf(e.trecho_atual, at + 1) >= 0) return null;
    site[e.campo] = cur.slice(0, at) + e.novo_trecho + cur.slice(at + e.trecho_atual.length);
  }
  return { ...o, site };
}

const marcaOf = (i: CreationInput) => i.deliverables.marca as MarcaReadT | undefined;

export const siteContract: CreationContract<SiteT> = {
  kind: "design",
  prefix: "S",
  schema: SiteOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 2,
  minDomains: 2,
  brief: () => `Pesquise 2 ou 3 sites muito bem desenhados para inspirar este (sites de startups da mesma categoria ou de categorias vizinhas, e galerias como Land-book, Godly, Mobbin ou Dribbble). Para cada um, anote: como é a primeira dobra (alinhamento, escala do título, o que fica ao lado), o ritmo das seções, como mostram o produto e o que dá personalidade. Anote também os clichês que esses sites evitam. O objetivo é aprender princípios, nunca copiar layout, texto ou marca.`,
  findings: () => [],
  texts: (o) => [...allStrings({ plano: o.plano, revisao: o.revisao, alertas: o.alertas, limites: o.limites }),
    ...[o.site.cabecalho_html, o.site.rodape_html, o.site.home_html].map((h) => h.replace(/<[^>]*>/g, " "))],
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const m = marcaOf(g.input);
    if (!m) return [{ id: "marca_disponivel", hard: true, passed: false, detail: "sem a identidade aceita" }];
    const built = toDesign(o, m);
    if (!built.ok) return [{ id: "html_valido", hard: true, passed: false, detail: built.error }];
    const d = built.design;
    const issues = validateDesign(d, { email: null, brandFonts: { titulo: d.tokens.fonte_titulo, texto: d.tokens.fonte_texto }, palette: d.tokens.cores });
    const unknown = unknownVars(d.css, d);
    return [
      { id: "html_valido", hard: true, passed: true },
      { id: "design_valido", hard: true, passed: issues.length === 0, detail: issues.slice(0, 4).map((i) => `${i.path}: ${i.problem}`).join("; ") || undefined },
      { id: "variaveis_da_marca", hard: true, passed: unknown.length === 0, detail: unknown.length ? `variáveis inexistentes: ${unknown.join(", ")}` : undefined },
      { id: "secoes_do_plano", hard: false, passed: o.plano.secoes.every((s) => d.home.some((n) => !("slot" in n) && n.id === s.id)),
        detail: "toda seção do plano aparece na página com o mesmo id" },
      ...designGates(d, { knownNumbers: knownNumbers(g.input) }),
    ];
  },
  repair: { instruction: REPAIR_INSTRUCTION, jsonSchema: REPAIR_JSON, apply: applySiteRepair },
  simulated: (input, registry) => simulatedSite(input, registry),
  title: () => "Design do site",
  summary: (o) => o.plano.conceito,
  document: (o, registry) => siteBlocks(o, registry),
};

function siteBlocks(o: SiteT, registry: Source[]): Block[] {
  const NEED: Record<string, string> = { nenhuma: "Sem imagens", prova_de_produto: "Prova do produto desenhada no próprio site", foto: "Fotos geradas para o site" };
  return [
    { t: "h", text: "Conceito" }, { t: "p", text: o.plano.conceito },
    { t: "h", text: "Primeira dobra" }, { t: "p", text: o.plano.abertura },
    { t: "h", text: "Seções" }, { t: "list", items: o.plano.secoes.map((s) => `${s.papel}: ${s.layout}`) },
    { t: "h", text: "O que fica na memória" }, { t: "p", text: o.plano.elemento_memoravel },
    { t: "h", text: "Imagens" }, { t: "p", text: `${NEED[o.plano.imagem.necessidade]}. ${o.plano.imagem.justificativa}` },
    { t: "h", text: "O que este site evita" }, { t: "list", items: o.plano.evitar },
    ...(o.plano.notas_da_marca.length ? [{ t: "h", text: "Decisões da marca no site" } as Block, { t: "list", items: o.plano.notas_da_marca } as Block] : []),
    { t: "h", text: "O que mudou na revisão" }, { t: "list", items: o.revisao.mudancas.map((x) => `${x.antes} → ${x.depois} (${x.por_que})`) },
    ...(o.revisao.edicao.length ? [{ t: "h", text: "Edição dos textos" } as Block, { t: "list", items: o.revisao.edicao } as Block] : []),
    ...(o.alertas.length ? [{ t: "h", text: "Alertas" } as Block, { t: "list", items: o.alertas.map((a) => a.descricao) } as Block] : []),
    ...(o.limites ? [{ t: "h", text: "Limites" } as Block, { t: "p", text: o.limites } as Block] : []),
    ...sourcesBlocks(registry, "S"),
  ];
}

// --- Simulação: design válido e variado, montado dos textos (sem IA) -----------------------------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const plain = (s: string) => esc(s.replace(/\[Simulação\]\s*/g, "").trim() || "A definir");

const BASE_CSS = `.site{background:var(--cor-fundo);color:var(--cor-texto);font-family:var(--fonte-texto);font-size:17px;line-height:1.6}
.site h1,.site h2,.site h3{font-family:var(--fonte-titulo);line-height:1.08;letter-spacing:-0.015em;margin:0}
.topo{display:flex;flex-wrap:wrap;gap:var(--espaco-4);align-items:center;justify-content:space-between;max-width:72rem;margin:0 auto;padding:var(--espaco-5)}
.topo nav{display:flex;flex-wrap:wrap;gap:var(--espaco-5)}
.topo a{color:var(--cor-texto);text-decoration:none}
.marca{display:flex;align-items:center;gap:var(--espaco-3);font-family:var(--fonte-titulo);font-weight:600}
.acao{display:inline-block;background:var(--cor-primaria);color:var(--cor-superficie);padding:var(--espaco-4) var(--espaco-5);border-radius:var(--raio);text-decoration:none;font-weight:600}
.lista{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(3,1fr);gap:var(--espaco-6);border-top:1px solid var(--cor-suave)}
.lista li{padding-top:var(--espaco-5)}
.lista h3{font-size:1.2rem;margin-bottom:var(--espaco-3)}
.bloco{max-width:72rem;margin:0 auto;padding:var(--espaco-8) var(--espaco-5)}
.bloco h2{font-size:clamp(1.8rem,4vw,3rem);margin-bottom:var(--espaco-6);max-width:20ch}
.perguntas details{border-top:1px solid var(--cor-suave);padding:var(--espaco-4) 0}
.perguntas summary{cursor:pointer;font-weight:600}
.rodape{max-width:72rem;margin:0 auto;padding:var(--espaco-6) var(--espaco-5);display:flex;flex-wrap:wrap;gap:var(--espaco-5);justify-content:space-between;color:var(--cor-suave)}
.texto{max-width:44rem;margin:0 auto;padding:var(--espaco-7) var(--espaco-5)}
.texto h1{font-size:2.2rem;margin-bottom:var(--espaco-5)}
.texto h2{font-size:1.35rem;margin:var(--espaco-6) 0 var(--espaco-3)}
.formulario input,.formulario textarea,.formulario select{border:1px solid var(--cor-suave);border-radius:var(--raio);background:var(--cor-superficie);color:var(--cor-texto)}
.formulario button{background:var(--cor-primaria);color:var(--cor-superficie);border:0;border-radius:var(--raio)}`;

/** Três arquétipos de primeira dobra; a escolha depende do nome (marcas diferentes, sites diferentes). */
const ARCHETYPES = [
  { css: `.heroi{max-width:72rem;margin:0 auto;padding:var(--espaco-8) var(--espaco-5);display:grid;grid-template-columns:3fr 2fr;gap:var(--espaco-7);align-items:end}
.heroi h1{font-size:clamp(2.6rem,7vw,5.4rem)}
.heroi p{color:var(--cor-suave);font-size:1.15rem;margin:0 0 var(--espaco-5)}
@media (max-width:760px){.heroi{grid-template-columns:1fr}.lista{grid-template-columns:1fr}}`, wrap: (h1: string, sub: string, cta: string) =>
    `<section id="inicio" class="heroi"><h1>${h1}</h1><div><p>${sub}</p><a class="acao" href="/contato">${cta}</a></div></section>` },
  { css: `.heroi{background:var(--cor-texto);color:var(--cor-fundo)}
.heroi .dentro{max-width:72rem;margin:0 auto;padding:var(--espaco-8) var(--espaco-5)}
.heroi h1{font-size:clamp(2.8rem,8vw,6.2rem);max-width:14ch;margin-bottom:var(--espaco-6)}
.heroi p{font-size:1.2rem;max-width:40ch;margin:0 0 var(--espaco-6)}
@media (max-width:760px){.lista{grid-template-columns:1fr}}`, wrap: (h1: string, sub: string, cta: string) =>
    `<section id="inicio" class="heroi"><div class="dentro"><h1>${h1}</h1><p>${sub}</p><a class="acao" href="/contato">${cta}</a></div></section>` },
  { css: `.heroi{max-width:72rem;margin:0 auto;padding:var(--espaco-8) var(--espaco-5) var(--espaco-6);border-bottom:1px solid var(--cor-suave)}
.heroi h1{font-size:clamp(2.4rem,6vw,4.6rem);max-width:18ch;margin-bottom:var(--espaco-5)}
.heroi .linha{display:flex;flex-wrap:wrap;gap:var(--espaco-6);align-items:center;justify-content:space-between}
.heroi p{color:var(--cor-suave);font-size:1.1rem;max-width:46ch;margin:0}
@media (max-width:760px){.lista{grid-template-columns:1fr}}`, wrap: (h1: string, sub: string, cta: string) =>
    `<section id="inicio" class="heroi"><h1>${h1}</h1><div class="linha"><p>${sub}</p><a class="acao" href="/contato">${cta}</a></div></section>` },
];

function simulatedSite(input: CreationInput, registry: Source[]): SiteT {
  const tag = "[Simulação]";
  const x = input.deliverables.voz_textos as Partial<TextosT> | undefined;
  const site = x?.site;
  const name = input.decisions.nome ?? input.companyName;
  const k = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % ARCHETYPES.length;
  const arch = ARCHETYPES[k];
  const beneficios = (site?.beneficios ?? []).slice(0, 3);
  const secoes = (site?.secoes ?? []).slice(0, 2);
  const faq = (site?.faq ?? []).slice(0, 3);
  const home = [
    arch.wrap(plain(site?.hero.titulo ?? name), plain(site?.hero.subtitulo ?? ""), plain(site?.hero.cta ?? "Fale com a gente")),
    `<section id="beneficios" class="bloco"><h2>${plain(secoes[0]?.titulo ?? "O que muda")}</h2><ul class="lista">${beneficios.map((b) =>
      `<li><h3>${plain(b.nome)}</h3><p>${plain(b.descricao)}</p></li>`).join("")}</ul></section>`,
    ...secoes.slice(1).map((s, i) => `<section id="secao-${i + 2}" class="bloco"><h2>${plain(s.titulo)}</h2><p>${plain(s.corpo)}</p></section>`),
    `<section id="perguntas" class="bloco perguntas"><h2>Perguntas</h2>${faq.map((f) => `<details><summary>${plain(f.pergunta)}</summary><p>${plain(f.resposta)}</p></details>`).join("")}</section>`,
    `<section id="contato" class="bloco"><h2>${plain(site?.formulario.titulo ?? "Fale com a gente")}</h2><a class="acao" href="/contato">${plain(site?.hero.cta ?? "Fale com a gente")}</a></section>`,
  ].join("\n");
  const ids = ["inicio", "beneficios", ...secoes.slice(1).map((_, i) => `secao-${i + 2}`), "perguntas", "contato"];
  return {
    plano: {
      conceito: `${tag} Composição tipográfica com a cor primária só na ação principal.`,
      abertura: `${tag} Arquétipo ${k + 1}: título grande, subtítulo e uma ação, sem selo nem ilustração.`,
      secoes: ids.map((id) => ({ id, papel: `${tag} ${id}`, layout: `${tag} Texto alinhado à esquerda com divisórias finas.`, wireframe: "[ título ]\n[ texto ]" })),
      elemento_memoravel: `${tag} O título da primeira dobra.`,
      imagem: { necessidade: "nenhuma", justificativa: `${tag} Simulação sem imagens.`, pedidos: [] },
      evitar: ["selo acima do título", "cards idênticos com ícone", "gradiente roxo"],
      notas_da_marca: [],
    },
    revisao: { mudancas: [{ antes: `${tag} Grade de cards com ícones`, depois: `${tag} Lista com divisória fina`, por_que: `${tag} Evita o padrão de site feito por IA.` }], edicao: [] },
    site: {
      css: `${BASE_CSS}\n${arch.css}`,
      cabecalho_html: `<div class="topo"><a class="marca" href="/"><slot name="logo"></slot><slot name="nome"></slot></a><nav aria-label="Principal"><a href="#perguntas">Perguntas</a><a href="/contato">Contato</a></nav></div>`,
      rodape_html: `<div class="rodape"><p><slot name="nome"></slot></p><slot name="legal_links"></slot><p><slot name="contato_email"></slot></p></div>`,
      home_html: home,
      prose_class: "texto", form_class: "formulario", painel_tema: "claro", ilustrativo: [],
    },
    alertas: [],
    limites: `${tag} Design de demonstração, montado por código a partir dos textos; ${registry.length} fonte(s) simulada(s).`,
  };
}
