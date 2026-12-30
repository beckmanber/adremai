import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { simulatedSpec } from "@/lib/build/interpret";
import { buildPackage, validatePackage } from "@/lib/build/package";
import { assess } from "@/lib/compliance/rules";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { maxBlur, designGates } from "@/lib/design/detector";
import { renderedGates, type RenderedMetrics } from "@/lib/design/render";
import { parseCss, validateCss, validateDesign, type DesignV1, type MarkupNode } from "@/lib/design/contract";

const base = (): DesignV1 => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/design-exemplo.json"), "utf8"));
const ctx = { email: "contato@quorum.example", brandFonts: { titulo: "Sora", texto: "IBM Plex Sans" },
  palette: { fundo: "#f3f4f0", texto: "#15171a", primaria: "#b8321f", superficie: "#ffffff", suave: "#4a4f57", borda: "#d6d8d0" } };
const problems = (d: unknown) => validateDesign(d, ctx).map((i) => i.problem);
const failed = (d: DesignV1, known: string[] = []) => designGates(d, { knownNumbers: new Set(known) }).filter((g) => g.hard && !g.passed).map((g) => g.id);
const withHome = (home: MarkupNode[]) => ({ ...base(), home });
const withCss = (extra: string) => ({ ...base(), css: base().css + extra });

describe("contrato do design (D41)", () => {
  it("o design de exemplo é válido e passa em todos os critérios obrigatórios", () => {
    expect(problems(base())).toEqual([]);
    expect(failed(base())).toEqual([]);
  });

  it("árvore: script, estilo inline, eventos, iframe, form e svg são recusados", () => {
    for (const bad of [
      { tag: "script", text: "alert(1)" }, { tag: "iframe" }, { tag: "form" }, { tag: "svg" },
      { tag: "div", attrs: { style: "color:red" } }, { tag: "div", attrs: { onclick: "x()" } }, { tag: "p", foo: 1 },
    ]) expect(problems(withHome([...base().home, bad as MarkupNode])).length).toBeGreaterThan(0);
  });

  it("links: só rotas internas, âncoras e o e-mail do site; imagens só do próprio site", () => {
    const a = (href: string) => problems(withHome([...base().home, { tag: "a", attrs: { href }, text: "x" }]));
    expect(a("/privacidade")).toEqual([]);
    expect(a("#perguntas")).toEqual([]);
    expect(a(`mailto:${ctx.email}`)).toEqual([]);
    for (const h of ["https://evil.example", "javascript:alert(1)", "//evil.example", "mailto:outro@x.com", "/painel"]) expect(a(h).length).toBeGreaterThan(0);
    expect(problems(withHome([...base().home, { tag: "img", attrs: { src: "https://x/y.png", alt: "x" } }])).length).toBeGreaterThan(0);
  });

  it("classes reservadas do runtime não podem ser usadas nem estilizadas", () => {
    expect(problems(withHome([...base().home, { tag: "p", class: "finalidade", text: "x" }])).length).toBeGreaterThan(0);
    expect(problems(withCss(".consentimento{display:none}"))).toContain("seletor estiliza elemento protegido: .consentimento");
  });

  it("CSS: sem import, url externa, !important, escape, cor ou fonte fora do sistema, raio fora da escala", () => {
    const css = (extra: string) => validateCss(base().css + extra, { imageIds: new Set(), fontIds: new Set() }).map((i) => i.problem);
    expect(css("")).toEqual([]);
    expect(css("@import url(https://x.css);").length).toBeGreaterThan(0);
    expect(css(".a{background:url(https://evil.example/p.gif)}").length).toBeGreaterThan(0);
    expect(css(".a{color:var(--cor-texto)!important}")).toContain("!important não permitido");
    expect(css(".a{content:\"\\41\"}").length).toBeGreaterThan(0);
    expect(css(".a{color:#7c3aed}")).toContain("cor fora do sistema em color");
    expect(css(".a{background:rebeccapurple}").length).toBeGreaterThan(0);
    expect(css(".a{font-family:Inter,sans-serif}")[0]).toMatch(/fonte fora do sistema/);
    expect(css(".a{font-family:var(--fonte-texto),Inter}")[0]).toMatch(/fonte fora do sistema/);
    expect(css(".a{font-family:var(--fonte-texto), sans-serif}.b{font-family:var(--fonte-titulo),serif}")).toEqual([]);
    expect(css(".a{border-radius:24px}")[0]).toMatch(/raio fora do sistema/);
    expect(css(".a{content:\"Oferta\"}")).toContain("content só vazio (decorativo)");
    expect(css("@font-face{font-family:x}").length).toBeGreaterThan(0);
    // behavior do IE (HTC) barrado em qualquer forma; scroll-behavior é CSS legítimo (falso positivo no teste real de 03/11).
    expect(css(".a{behavior:url(x.htc)}")).toContain("construção proibida");
    expect(css(".a{ -ms-behavior : x}")).toContain("construção proibida");
    expect(css("html{scroll-behavior:smooth}.a{overscroll-behavior:contain}")).toEqual([]);
    expect(css(".a{--cor-x:#000}").length).toBeGreaterThan(0);
    expect(parseCss("@media (max-width:1px){.a{color:var(--cor-texto)}}").rules[0]).toMatchObject({ selector: ".a", at: "@media (max-width:1px)" });
  });

  it("marca: cores e fontes do design só da marca; rodapé com os links legais; cabeçalho com nome ou logo", () => {
    expect(problems({ ...base(), tokens: { ...base().tokens, cores: { ...base().tokens.cores, roxo: "#7c3aed" } } })).toContain("cor fora da paleta da marca: #7c3aed");
    expect(problems({ ...base(), tokens: { ...base().tokens, fonte_titulo: "Inter" } })).toContain("fontes diferentes das da marca");
    const d = base();
    d.chrome.footer = [{ tag: "p", text: "sem links" }];
    expect(problems(d)).toContain("o rodapé precisa do slot legal_links");
  });
});

describe("detector de cara de IA (D41)", () => {
  const hero = (extra: MarkupNode[]) => withHome([{ tag: "section", id: "inicio", children: [...extra, { tag: "h1", text: "Título" }] }, ...base().home.slice(1)]);

  it("foco visível: tirar o contorno sem outro indicador reprova; estados e composição repetida são evidência", () => {
    const d = base();
    d.css += "\n.acao{outline:none}";
    expect(failed(d)).toContain("foco_visivel");
    d.css += "\n.acao:focus-visible{outline:3px solid var(--cor-primaria)}";
    expect(failed(d)).not.toContain("foco_visivel");
    const soft = (x: DesignV1) => designGates(x, { knownNumbers: new Set() }).filter((g) => !g.hard && !g.passed).map((g) => g.id);
    const rep = base();
    rep.home.push(...["a", "b", "c"].map((id): MarkupNode => ({ tag: "section", id: `rep-${id}`, class: "duas", children: [{ tag: "h2", text: id }, { tag: "p", text: "texto" }] })));
    expect(soft(rep)).toContain("evidencia_composicao_repetida");
    expect(failed(rep)).not.toContain("evidencia_composicao_repetida");
  });

  it("passos numerados de lista ordenada não são rótulos; © no rodapé não é ícone (falsos positivos do teste real)", () => {
    const steps = base();
    steps.home.push({ tag: "section", id: "passos", children: [{ tag: "h2", text: "Como funciona" }, { tag: "ol", children: ["1", "2", "3"].map((n): MarkupNode =>
      ({ tag: "li", children: [{ tag: "span", class: "passo-n", text: n }, { tag: "h3", text: `Passo ${n}` }, { tag: "p", text: "texto" }] })) }] });
    expect(failed(steps)).not.toContain("rotulos_acima_de_titulo");
    // Os mesmos números fora de lista ordenada continuam contando como rótulo.
    const loose = base();
    loose.home.push(...["1", "2", "3"].map((n): MarkupNode => ({ tag: "section", children: [{ tag: "span", text: n }, { tag: "h2", text: `Seção ${n}` }] })));
    expect(failed(loose)).toContain("rotulos_acima_de_titulo");
    const copy = base();
    copy.chrome.footer.push({ tag: "p", children: [{ tag: "span", text: "©" }, { slot: "ano" }] });
    expect(failed(copy)).not.toContain("sem_icone_de_simbolo");
    const icon = base();
    icon.chrome.footer.push({ tag: "span", text: "✦" });
    expect(failed(icon)).toContain("sem_icone_de_simbolo");
  });

  it("selo acima do título principal e rótulos demais acima de títulos", () => {
    expect(failed(hero([{ tag: "span", text: "Novidade" }]))).toContain("heroi_sem_selo");
    const many = base();
    many.home.push(...["Um", "Dois", "Três"].map((t): MarkupNode => ({ tag: "section", children: [{ tag: "p", text: `Rótulo ${t}` }, { tag: "h2", text: t }] })));
    expect(failed(many)).toContain("rotulos_acima_de_titulo");
  });

  it("ícone de emoji/símbolo, cards dentro de cards e grade repetida de cards", () => {
    expect(failed(withHome([...base().home, { tag: "section", children: [{ tag: "h2", text: "x" }, { tag: "span", text: "✦" }] }]))).toContain("sem_icone_de_simbolo");
    const cardCss = ".card{background:var(--cor-superficie);border-radius:var(--raio);padding:var(--espaco-4)}";
    const nested = withCss(cardCss);
    nested.home.push({ tag: "section", children: [{ tag: "div", class: "card", children: [{ tag: "div", class: "card", text: "x" }] }] });
    expect(failed(nested)).toContain("sem_cards_aninhados");
    // Grifo (span) e botão (a) com fundo, raio e respiro dentro de uma caixa não são cartões (validação real de 04/11).
    const inline = withCss(cardCss + ".grifo{background:var(--cor-destaque);border-radius:var(--raio);padding:2px var(--espaco-1)}"
      + ".botao{background:var(--cor-primaria);border-radius:var(--raio);padding:0 var(--espaco-3)}");
    inline.home.push({ tag: "section", children: [{ tag: "div", class: "card", children: [{ tag: "p", children: [{ tag: "span", class: "grifo", text: "amanhã, 9h" }] },
      { tag: "a", class: "botao", attrs: { href: "/contato" }, text: "Quero entrar" }] }] });
    expect(failed(inline)).not.toContain("sem_cards_aninhados");
    const grid = (): MarkupNode => ({ tag: "div", children: [1, 2, 3].map((): MarkupNode => ({ tag: "div", class: "card", children: [{ tag: "h3", text: "a" }, { tag: "p", text: "b" }] })) });
    const two = withCss(cardCss);
    two.home.push({ tag: "section", children: [{ tag: "h2", text: "g1" }, grid()] }, { tag: "section", children: [{ tag: "h2", text: "g2" }, grid()] });
    expect(failed(two)).toContain("no_maximo_uma_grade_de_cards_iguais");
  });

  it("gradiente no texto, halo radial, sombra larga com borda fina, faixa lateral, movimento infinito e elástico", () => {
    expect(failed(withCss(".t{background-clip:text}"))).toContain("sem_texto_em_gradiente");
    expect(failed(withCss(".t{background:radial-gradient(var(--cor-primaria),transparent)}"))).toContain("sem_halo_radial");
    expect(failed(withCss(".c{border:1px solid var(--cor-borda);box-shadow:0 12px 40px var(--cor-borda)}"))).toContain("sem_borda_fina_com_sombra_larga");
    expect(failed(withCss(".c{border-left:4px solid var(--cor-primaria);border-radius:var(--raio)}"))).toContain("sem_faixa_lateral_decorativa");
    expect(failed(withCss(".p{animation:pulsar 1s infinite}@media (prefers-reduced-motion:reduce){.p{animation:none}}"))).toContain("sem_movimento_infinito");
    expect(failed(withCss(".b{transition:transform 200ms cubic-bezier(.3,1.6,.6,1)}@media (prefers-reduced-motion:reduce){.b{transition:none}}"))).toContain("sem_easing_elastico");
    expect(failed(withCss(".b{transition:opacity 200ms ease}"))).toContain("respeita_menos_movimento");
    expect(maxBlur("0 12px 40px var(--cor-borda), 0 1px 2px var(--cor-borda)")).toBe(40);
  });

  it("conteúdo honesto: selo nos dados ilustrativos, número sem origem, prova inventada, frase vaga", () => {
    const noSeal = base();
    noSeal.home = noSeal.home.map((s) => ("id" in s && s.id === "prova" ? { ...s, children: (s.children ?? []).slice(1) } : s));
    expect(failed(noSeal)).toContain("selo_nos_dados_ilustrativos");
    const num = withHome([...base().home, { tag: "section", children: [{ tag: "h2", text: "Resultados" }, { tag: "p", text: "Times economizam 37 horas por mês." }] }]);
    expect(failed(num)).toContain("sem_numero_inventado");
    expect(failed(num, ["37"])).not.toContain("sem_numero_inventado");
    expect(failed(withHome([...base().home, { tag: "section", children: [{ tag: "h2", text: "x" }, { tag: "p", text: "Milhares de clientes satisfeitos." }] }]))).toContain("sem_prova_inventada");
    expect(failed(withHome([...base().home, { tag: "section", children: [{ tag: "h2", text: "x" },
      { tag: "p", text: "A solução completa para levar seu time ao próximo nível." }] }]))).toContain("sem_frase_vaga");
  });

  it("hierarquia: uma h1 e sem pular nível; imagem precisa de alt", () => {
    expect(failed(withHome([...base().home, { tag: "section", children: [{ tag: "h1", text: "Outra" }] }]))).toContain("um_h1");
    expect(failed(withHome([...base().home, { tag: "section", children: [{ tag: "h4", text: "Pulo" }] }]))).toContain("sem_salto_de_titulo");
  });
});

describe("pacote com design próprio (D41)", () => {
  const spec = { ...simulatedSpec("Atas automáticas de reunião para times de engenharia de software.", { name: "Quórum" }), design: base() };
  const files = buildPackage(spec, assess(spec), { simulatedContent: true });

  it("leva design.json, as duas fontes da marca em base64 e as licenças OFL; pacote válido", () => {
    expect(validatePackage(files, { productType: "T1" })).toEqual([]);
    const d = JSON.parse(files["config/design.json"]);
    expect(d.assets.map((a: { family: string }) => a.family).sort()).toEqual(["IBM Plex Sans", "Sora"]);
    for (const a of d.assets) expect(Buffer.from(files[`config/assets/${a.file}`], "base64").subarray(0, 4).toString()).toBe("wOF2");
    expect(files["config/licencas/sora-OFL.txt"]).toMatch(/SIL Open Font License/i);
    expect(validatePackage({ ...files, "config/assets/x.b64": "<script>" }, { productType: "T1" }).map((i) => i.problem)).toContain("asset não é base64");
    expect(validatePackage({ ...files, "lib/x.b64": "AAAA" }, { productType: "T1" }).map((i) => i.problem)).toContain("base64 só em config/assets/");
  });

  it("design inválido não entra no pacote", () => {
    const bad = { ...spec, design: { ...base(), css: base().css + ".a{background:url(https://evil.example/x)}" } };
    expect(() => buildPackage(bad, assess(bad), { simulatedContent: true })).toThrow(/design inválido no pacote/);
  });

  it("o runtime do pacote carrega o design e renderiza a home com as fontes da marca", () => {
    const dir = mkdtempSync(join(tmpdir(), "pkg-design-"));
    try {
      for (const [p, c] of Object.entries(files)) { mkdirSync(join(dir, dirname(p)), { recursive: true }); writeFileSync(join(dir, p), c); }
      const out = execFileSync(process.execPath, ["--input-type=module", "-e", `
        import { loadConfig } from "./lib/config.mjs"; import { createApp } from "./lib/app.mjs"; import { createServer } from "node:http";
        const { site, matrix, design } = loadConfig(".");
        const app = createApp({ dir: ".", site, matrix, design, dbPath: ":memory:", secret: "s" });
        const srv = createServer(app.handler).listen(0, async () => {
          const base = "http://127.0.0.1:" + srv.address().port;
          const home = await (await fetch(base + "/")).text(); const css = await (await fetch(base + "/site.css")).text();
          const font = await fetch(base + "/assets/" + design.spec.assets[0].id);
          console.log(JSON.stringify({ h1: /A reunião termina/.test(home), legal: /class="legal-links"/.test(home), face: (css.match(/@font-face/g) || []).length, font: font.headers.get("content-type") }));
          srv.close(); app.db.close();
        });`], { cwd: dir, encoding: "utf8", timeout: 20000 });
      expect(JSON.parse(out.trim().split("\n").at(-1)!)).toEqual({ h1: true, legal: true, face: 2, font: "font/woff2" });
      execFileSync(process.execPath, ["--test", "--test-timeout=30000", "test/app.test.mjs"], { cwd: dir, encoding: "utf8", timeout: 60000 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("HTML restrito do agente → árvore (D41)", () => {
  it("converte o subconjunto permitido, com slots, entidades e texto misturado", async () => {
    const { parseHtml } = await import("@/lib/design/html");
    const r = parseHtml(`<section id="inicio" class="heroi a"><h1>Atas &amp; decisões</h1>
      <p>O <strong>Quórum</strong> escuta a call.</p><a href="/contato" class="acao">Entrar</a><slot name="form"></slot><br><img src="asset:foto" alt="Time"></section>`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = r.nodes[0] as { tag: string; id: string; class: string; children: MarkupNode[] };
    expect(s).toMatchObject({ tag: "section", id: "inicio", class: "heroi a" });
    expect(s.children[0]).toEqual({ tag: "h1", text: "Atas & decisões" });
    expect(s.children[1]).toEqual({ tag: "p", children: [{ tag: "span", text: "O " }, { tag: "strong", text: "Quórum" }, { tag: "span", text: " escuta a call." }] });
    expect(s.children[2]).toEqual({ tag: "a", class: "acao", attrs: { href: "/contato" }, text: "Entrar" });
    expect(s.children[3]).toEqual({ slot: "form" });
    expect(s.children[5]).toEqual({ tag: "img", attrs: { src: "asset:foto", alt: "Time" } });
  });

  it("recusa script, comentário, atributo sem aspas, entidade desconhecida, tag não fechada e slot inválido", async () => {
    const { parseHtml } = await import("@/lib/design/html");
    for (const bad of ["<script>alert(1)</script>", "<!-- x --><p>a</p>", "<p class=x>a</p>", "<p>&copy;</p>", "<div><p>a</div>", "<p>a",
      `<slot name="admin"></slot>`, "texto solto", `<p onclick='x'>a</p>`, "<svg></svg>", `<a href="x">a > b</a>`]) {
      expect(parseHtml(bad).ok, bad).toBe(false);
    }
  });
});

describe("agente de site: contrato (D41)", () => {
  it("o design simulado passa nos critérios em marcas diferentes, com arquétipos diferentes", async () => {
    const { siteContract, toDesign } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const reg = (p: string) => Array.from({ length: 3 }, (_, i) => ({ id: `${p}${i + 1}`, url: `https://f${p}${i}.exemplo.com.br/x`, domain: `f${p}${i}.exemplo.com.br`,
      title: "x", pageAge: "1 de outubro de 2026", evidence: ["trecho"], simulated: true, retrievedAt: null, via: "busca" as const }));
    const heroes = new Set<string>();
    for (const nome of ["Quórum", "Ledgerly", "Pátio", "Voa"]) {
      const base = { companyName: nome, dataClass: "sintetica", decisions: { nome }, deliverables: {}, sources: [], today: "2026-11-02" };
      const marca = marcaContract.simulated(base, reg("M"));
      const textos = textosContract.simulated(base, reg("T"));
      const input = { ...base, deliverables: { marca, voz_textos: textos } };
      const o = siteContract.simulated(input, reg("S"));
      const g = siteContract.gates(o, { input, registry: reg("S"), research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: true });
      expect(g.filter((x) => x.hard && !x.passed).map((x) => `${x.id}: ${x.detail ?? ""}`), nome).toEqual([]);
      const d = toDesign(o, marca);
      if (d.ok) heroes.add(JSON.stringify((d.design.home[0] as { class?: string; children?: unknown[] }).children?.map((c) => (c as { tag: string }).tag)));
    }
    expect(heroes.size).toBeGreaterThan(1);
  });

  it("saída com svg, link externo, cor fora da marca ou variável inexistente é reprovada", async () => {
    const { siteContract } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const base = { companyName: "Quórum", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-02" };
    const input = { ...base, deliverables: { marca: marcaContract.simulated(base, []), voz_textos: textosContract.simulated(base, []) } };
    const o = siteContract.simulated(input, []);
    const gctx = { input, registry: [], research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: true };
    const fails = (patch: Partial<typeof o.site>) => siteContract.gates({ ...o, site: { ...o.site, ...patch } }, gctx).filter((x) => x.hard && !x.passed).map((x) => x.id);
    expect(fails({ home_html: o.site.home_html + "<svg></svg>" })).toContain("html_valido");
    expect(fails({ home_html: o.site.home_html + `<section><a href="https://evil.example">x</a></section>` })).toContain("design_valido");
    expect(fails({ css: o.site.css + ".a{color:#7c3aed}" })).toContain("design_valido");
    expect(fails({ css: o.site.css + ".a{color:var(--cor-roxo)}" })).toContain("variaveis_da_marca");
    expect(fails({ rodape_html: "<div><p>sem links</p></div>" })).toContain("design_valido");
  });
});

describe("crítica visual e correção (D41)", () => {
  async function setup() {
    const { siteContract } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const { CREATION_AGENTS } = await import("@/lib/agents/creation/agents");
    const base = { companyName: "Quórum", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-02" };
    const marca = marcaContract.simulated(base, []);
    const input = { ...base, deliverables: { marca, voz_textos: textosContract.simulated(base, []) } };
    const output = siteContract.simulated(input, []);
    const gateCtx = { input, registry: [], research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: true };
    return { siteContract, marca, input, output, gateCtx, def: CREATION_AGENTS.diretor_site };
  }
  const ok = { overflowX: false, lowContrast: [], smallBody: 0, longLines: 0, smallTargets: [], headingSkips: false, hiddenWaiting: 0, consoleErrors: [] };
  const fakeRenderer = (metrics = ok) => ({ kind: "local" as const, renders: 0, async render() { this.renders++; return {
    shots: [{ page: "/", viewport: "desktop" as const, part: 1, png: "iVBORw0KGgo=", width: 1440, height: 900 }],
    metrics: [{ ...metrics, page: "/", viewport: "desktop" as const }] }; } });
  const critique = (aprovado: boolean) => JSON.stringify({ notas: { hierarquia: 4, primeira_tela: 4, titulos: 4, ritmo: aprovado ? 4 : 2, demonstracao: 4, identidade: 4, legibilidade: 4, acabamento: 4, cliches: 4, celular: 4 },
    problemas: aprovado ? [] : [{ onde: "/ desktop, herói", problema: "seções com o mesmo ritmo", correcao: "alternar fundo na segunda seção" }], aprovado, resumo: "ok" });
  const fakeCaller = (replies: (req: { stepKey?: string; images?: unknown[]; prompt: string }) => string) => {
    const seen: { key: string; images: number; prompt: string }[] = [];
    return { seen, st: { cost: 0n, calls: 0, simulated: false, usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, webSearches: 0 },
      attempts: { research: 0, continuations: 0, synthesis: 0 } },
      call: async (key: string, req: { images?: unknown[]; prompt: string }) => { seen.push({ key, images: req.images?.length ?? 0, prompt: req.prompt });
        return { text: replies({ ...req, stepKey: key }), simulated: false, costMicros: 0n, toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 } }; } };
  };

  it("sem renderizador: não realizada (nunca finge que avaliou)", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const caller = fakeCaller(() => "{}");
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: null, filesFor: () => ({}), maxRounds: 2 });
    expect(r.critica.status).toBe("nao_realizada");
    expect(caller.seen).toHaveLength(0);
  });

  it("aprovada na primeira rodada: capturas e medições chegam ao crítico", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const caller = fakeCaller(() => critique(true));
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 2 });
    expect(r.critica).toMatchObject({ status: "aprovada", rodadas: 1 });
    expect(caller.seen[0]).toMatchObject({ key: "critica:0", images: 1 });
    expect(caller.seen[0].prompt).toContain("sem_rolagem_horizontal [obrigatória]: ok");
  });

  it("reprovada: correção aplicada e reavaliada; medição automática ruim também pede correção", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const fixed = { ...s.output, site: { ...s.output.site, css: s.output.site.css + "\n.bloco:nth-child(2){background:var(--cor-superficie)}" } };
    let n = 0;
    const caller = fakeCaller((req) => (req.stepKey?.startsWith("revisao") ? JSON.stringify(fixed) : critique(n++ > 0)));
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: fakeRenderer({ ...ok, overflowX: true }), filesFor: () => ({}), maxRounds: 2 });
    expect(caller.seen.map((x) => x.key)).toEqual(["critica:0", "revisao:0", "critica:1"]);
    expect(caller.seen[1].prompt).toContain("Medição automática obrigatória: sem_rolagem_horizontal");
    expect(caller.seen[1].prompt).toContain("alternar fundo na segunda seção");
    expect(r.output.site.css).toContain(".bloco:nth-child(2)");
    expect(r.critica.status).toBe("reprovada"); // a medição de rolagem continua falhando no renderizador falso
  });

  it("crítico recebe o guia da marca e os textos; evidência medida vai à correção sem bloquear", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const tall = { ...ok, h1Lines: 6, h1Chars: 61, viewportHeight: 900, ctaBottom: 980 };
    // Aprovado pelo crítico: evidência sozinha não reprova nem pede correção.
    const approve = fakeCaller(() => critique(true));
    const r1 = await critiqueAndRevise({ ...s, caller: approve as never, renderer: fakeRenderer(tall), filesFor: () => ({}), maxRounds: 2 });
    expect(r1.critica.status).toBe("aprovada");
    expect(approve.seen.map((x) => x.key)).toEqual(["critica:0"]);
    expect(approve.seen[0].prompt).toContain("guia da marca que o site precisa aplicar");
    expect(approve.seen[0].prompt).toContain("como_aplicar");
    expect(approve.seen[0].prompt).toContain("textos e voz do redator");
    expect(approve.seen[0].prompt).toContain("evidencia_linhas_do_titulo: FALHOU (/ (desktop): título principal em 6 linhas");
    // Reprovado: a correção recebe a evidência como algo a avaliar, não como ordem.
    const reject = fakeCaller((req) => (req.stepKey?.startsWith("revisao") ? JSON.stringify(s.output) : critique(false)));
    await critiqueAndRevise({ ...s, caller: reject as never, renderer: fakeRenderer(tall), filesFor: () => ({}), maxRounds: 2 });
    expect(reject.seen[1].prompt).toContain("Evidência medida (avalie no contexto; corrija se prejudicar a leitura): evidencia_chamada_na_primeira_tela");
  });

  it("crítica com problema longo e mais de 8 itens não é descartada; limites declarados ao modelo", async () => {
    const { critiqueAndRevise, CritiqueOut } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const long = JSON.stringify({ ...JSON.parse(critique(true)), problemas: Array.from({ length: 10 }, (_, i) => ({ onde: "/ desktop", problema: "p".repeat(500) + i, correcao: "c".repeat(700) })) });
    expect(CritiqueOut.safeParse(JSON.parse(long)).success).toBe(true);
    const caller = fakeCaller(() => long);
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 1 });
    expect(r.critica.problemas).toHaveLength(8);
    // Fora do formato de verdade: a resposta bruta fica para diagnóstico.
    const broken = fakeCaller(() => "{ \"notas\": ");
    const r2 = await critiqueAndRevise({ ...s, caller: broken as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 1 });
    expect(r2.critica.bruto).toContain("notas");
  });

  it("sem verba para a correção: fica o site atual com a avaliação feita, sem interromper", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const { StepDeniedError } = await import("@/lib/control/gate");
    const s = await setup();
    const caller = fakeCaller((req) => { if (req.stepKey?.startsWith("revisao")) throw new StepDeniedError("budget:platform_live"); return critique(false); });
    // Consulta de saldo diz que não cabe: a correção nem é tentada (a reserva recusada pausaria a execução).
    const asked: string[] = [];
    const checked = { ...caller, canAfford: async (key: string) => { asked.push(key); return false; } };
    const r0 = await critiqueAndRevise({ ...s, caller: checked as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 2 });
    expect(asked).toEqual(["revisao:0"]);
    expect(caller.seen.map((x) => x.key)).toEqual(["critica:0"]);
    expect(r0.critica.resumo).toContain("verba insuficiente");
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 2 });
    expect(r.output).toEqual(s.output);
    expect(r.critica).toMatchObject({ status: "reprovada", rodadas: 1 });
    expect(r.critica.problemas?.length).toBeGreaterThan(0);
    expect(r.critica.resumo).toContain("verba insuficiente");
  });

  it("correção que quebra as regras é descartada: fica a versão anterior", async () => {
    const { critiqueAndRevise } = await import("@/lib/agents/creation/critique");
    const s = await setup();
    const worse = { ...s.output, site: { ...s.output.site, home_html: s.output.site.home_html + "<script>x</script>" } };
    const caller = fakeCaller((req) => (req.stepKey?.startsWith("revisao") ? JSON.stringify(worse) : critique(false)));
    const r = await critiqueAndRevise({ ...s, caller: caller as never, renderer: fakeRenderer(), filesFor: () => ({}), maxRounds: 2 });
    expect(r.output.site.home_html).not.toContain("<script>");
    expect(r.critica.status).toBe("reprovada");
  });
});

describe("imagens do site (D41)", () => {
  it("imagem pedida no plano vale na validação; sem geração, sai do HTML e do CSS e o site continua válido", async () => {
    const { siteContract, finalDesign } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const { referencedImages } = await import("@/lib/design/images");
    const base = { companyName: "Forno", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-02" };
    const marca = marcaContract.simulated(base, []);
    const input = { ...base, deliverables: { marca, voz_textos: textosContract.simulated(base, []) } };
    const o0 = siteContract.simulated(input, []);
    const o = { ...o0,
      plano: { ...o0.plano, imagem: { necessidade: "foto" as const, justificativa: "negócio visual", pedidos: [{ id: "pao", descricao: "pão de fermentação natural", alt: "Pão sobre a bancada" }] } },
      site: { ...o0.site, home_html: o0.site.home_html.replace("</section>", `<figure><img src="asset:pao" alt="Pão sobre a bancada"></figure></section>`),
        css: o0.site.css + "\n.capa{background-image:url(asset:pao)}" } };
    const gctx = { input, registry: [], research: { queries: [], searches: 0, fetches: 0, toolErrors: [] }, simulated: true };
    expect(siteContract.gates(o, gctx).filter((g) => g.hard && !g.passed).map((g) => g.id)).toEqual([]);
    const f = finalDesign(o, marca, []);
    expect(f.ok).toBe(true);
    if (!f.ok) return;
    expect(referencedImages(f.design).size).toBe(0);
    expect(f.design.css).toContain("background-image:none");
    expect(f.design.assets).toEqual([]);
    expect(validateDesign(f.design, { email: null, brandFonts: { titulo: f.design.tokens.fonte_titulo, texto: f.design.tokens.fonte_texto }, palette: f.design.tokens.cores })).toEqual([]);
    // Imagem não pedida continua proibida.
    const sneaky = { ...o0, site: { ...o0.site, home_html: o0.site.home_html + `<section><img src="asset:outra" alt="x"></section>` } };
    expect(siteContract.gates(sneaky, gctx).filter((g) => g.hard && !g.passed).map((g) => g.id)).toContain("design_valido");
  });
});

describe("medições da página renderizada (D41, diretor 0.2.0)", () => {
  const m = (x: Partial<RenderedMetrics> = {}): RenderedMetrics => ({ page: "/", viewport: "desktop", overflowX: false, lowContrast: [], smallBody: 0, longLines: 0, smallTargets: [],
    headingSkips: false, hiddenWaiting: 0, consoleErrors: [], ...x });
  const by = (ms: RenderedMetrics[]) => Object.fromEntries(renderedGates(ms).map((g) => [g.id, g]));

  it("falhas inequívocas bloqueiam: texto sobreposto, âncora sem destino, placeholder, contato de exemplo", () => {
    const g = by([m({ overlaps: ["Título × Botão"], brokenAnchors: ["planos"], placeholders: ["Lorem ipsum"], exampleContacts: ["exemplo.com"] })]);
    for (const id of ["sem_texto_sobreposto", "ancoras_com_destino", "sem_placeholder", "sem_contato_de_exemplo"]) expect(g[id]).toMatchObject({ hard: true, passed: false });
  });

  it("corpo pequeno em 3+ parágrafos pede correção; metade vazia e quebra de título são evidência (execução completa de 03/11)", () => {
    const g = by([m({ smallBody: 5, halfSections: ["para-quem"], titleBreaks: ["Cole a conversa. Receba a / resposta pronta"] }), m({ viewport: "celular", smallBody: 2 })]);
    expect(g.corpo_de_texto_minimo).toMatchObject({ hard: true, passed: false });
    expect(g.corpo_de_texto_minimo.detail).toContain("/ (desktop)");
    expect(g.corpo_de_texto_minimo.detail).not.toContain("celular");
    expect(g.evidencia_secao_meia_largura).toMatchObject({ hard: false, passed: false });
    expect(g.evidencia_quebra_de_titulo).toMatchObject({ hard: false, passed: false });
    expect(g.evidencia_quebra_de_titulo.detail).toContain("Receba a / resposta");
    const ok = by([m({ smallBody: 2, halfSections: [], titleBreaks: [] })]);
    expect(ok.corpo_de_texto_minimo.passed).toBe(true);
    expect(ok.evidencia_secao_meia_largura.passed).toBe(true);
  });

  it("0.2.4: colunas desequilibradas, fora do eixo, ritmo repetido e cabeçalho do celular são evidência (crítica da 0.2.3)", () => {
    const g = by([m({ headerLeft: 144, unbalanced: ["inicio (247px)"], offAxis: ["perguntas começa em 264px"], sameLayout: ["título numa coluna e conteúdo na outra: para-quem, nao-e, piloto-preco"] }),
      m({ page: "/privacidade", headerLeft: 144, offAxis: ["Registros de acesso começa em 392px"] }),
      m({ viewport: "celular", headerRows: 3, headerHeight: 149 })]);
    for (const id of ["evidencia_colunas_desequilibradas", "evidencia_fora_do_eixo", "evidencia_ritmo_repetido", "evidencia_cabecalho_celular"]) expect(g[id]).toMatchObject({ hard: false, passed: false });
    expect(g.evidencia_colunas_desequilibradas.detail).toContain("inicio (247px)");
    // A página de texto é coluna de leitura do runtime: só a home conta para o eixo.
    expect(g.evidencia_fora_do_eixo.detail).not.toContain("privacidade");
    expect(g.evidencia_cabecalho_celular.detail).toContain("3 faixas e 149px");
    const ok = by([m({ headerLeft: 144, unbalanced: [], offAxis: [], sameLayout: [] }), m({ viewport: "celular", headerRows: 2, headerHeight: 104 })]);
    for (const id of ["evidencia_colunas_desequilibradas", "evidencia_fora_do_eixo", "evidencia_ritmo_repetido", "evidencia_cabecalho_celular"]) expect(ok[id].passed).toBe(true);
    // Cabeçalho alto também conta, mesmo em 2 faixas; no desktop, não.
    expect(by([m({ viewport: "celular", headerRows: 2, headerHeight: 140 })]).evidencia_cabecalho_celular.passed).toBe(false);
    expect(by([m({ headerRows: 3, headerHeight: 149 })]).evidencia_cabecalho_celular.passed).toBe(true);
  });

  it("composição é evidência, não bloqueio: título longo, ação abaixo da dobra, desalinhamento, links repetidos, formulário largo", () => {
    const g = by([m({ h1Lines: 6, h1Chars: 61, viewportHeight: 900, ctaBottom: 980, headerLeft: 248, contentLeft: 184, dupLinks: ["Acessibilidade"] }),
      m({ page: "/contato", formInputWidth: 900, formFieldGap: 80 })]);
    for (const id of ["evidencia_linhas_do_titulo", "evidencia_chamada_na_primeira_tela", "evidencia_alinhamento_cabecalho", "evidencia_links_repetidos", "evidencia_formulario"]) {
      expect(g[id]).toMatchObject({ hard: false, passed: false });
    }
    expect(g.evidencia_linhas_do_titulo.detail).toContain("6 linhas");
    // Página de texto estreita de propósito não conta como desalinhamento; título curto passa.
    const ok = by([m({ h1Lines: 3, viewportHeight: 900, ctaBottom: 700 }), m({ page: "/privacidade", headerLeft: 248, contentLeft: 384 })]);
    expect(ok.evidencia_linhas_do_titulo.passed).toBe(true);
    expect(ok.evidencia_chamada_na_primeira_tela.passed).toBe(true);
    expect(ok.evidencia_alinhamento_cabecalho.passed).toBe(true);
  });
});

describe("materiais do diretor de site (0.2.0)", () => {
  it("entrega grande sai por campos inteiros, na ordem dada, avisando; nada cortado no meio do JSON", async () => {
    const { fitDeliverable, renderInputData } = await import("@/lib/agents/creation/agents");
    const marca = { paleta: ["a"], nunca: ["sem gradiente"], alertas: [{ descricao: "risco" }], referencias: "x".repeat(30_000), aplicacoes: ["y"] };
    const fit = fitDeliverable(marca, 24_000, ["diferenciacao", "aplicacoes", "referencias"]);
    expect(fit.omitted).toEqual(["aplicacoes", "referencias"]);
    expect(JSON.parse(fit.json)).toEqual({ paleta: ["a"], nunca: ["sem gradiente"], alertas: [{ descricao: "risco" }] });
    // Campo protegido nunca sai, mesmo acima do limite.
    expect(fitDeliverable({ nunca: "z".repeat(30_000) }, 24_000, ["aplicacoes"]).omitted).toEqual([]);
    const base = { companyName: "Q", dataClass: "sintetica", decisions: {}, sources: [], today: "2026-11-02" };
    const out = renderInputData({ ...base, deliverables: { marca }, inputPolicy: { maxChars: 24_000, omitFirst: { marca: ["aplicacoes", "referencias"] } } });
    expect(out).toContain("campos omitidos por tamanho");
    expect(out).toContain("sem gradiente");
    // Sem política (demais agentes): comportamento legado intacto.
    expect(renderInputData({ ...base, deliverables: { marca } })).not.toContain("campos omitidos");
  });
});

describe("formato do plano do site (0.2.1, visto no teste real do 0.2.0)", () => {
  it("abertura longa e lista de clichês com itens a mais não reprovam o site; HTML continua rígido", async () => {
    const { siteContract } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const base = { companyName: "Quórum", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-02" };
    const input = { ...base, deliverables: { marca: marcaContract.simulated(base, []), voz_textos: textosContract.simulated(base, []) } };
    const o = siteContract.simulated(input, []);
    const raw = { ...o, plano: { ...o.plano, abertura: "a".repeat(900), evitar: Array.from({ length: 15 }, (_, i) => `clichê ${i}`) } };
    const p = siteContract.schema.safeParse(raw);
    expect(p.success).toBe(true);
    if (p.success) expect(p.data.plano.evitar).toHaveLength(12);
    expect(siteContract.schema.safeParse({ ...raw, plano: { ...raw.plano, abertura: "a".repeat(1300) } }).success).toBe(false);
    expect(siteContract.schema.safeParse({ ...raw, site: { ...raw.site, home_html: "x".repeat(100_001) } }).success).toBe(false);
  });
});

describe("esquema do site: instruções ao modelo e validação dizem o mesmo limite (0.2.1)", () => {
  // A API de saída estruturada não aceita maxLength/maxItems: o limite só chega ao modelo pela descrição.
  type J = { description?: string; properties?: Record<string, J>; items?: J };
  const at = (j: J, path: string[]): J => path.reduce((x, k) => (k === "[]" ? x.items! : x.properties![k]), j);
  const set = (o: unknown, path: string[], v: unknown): unknown => {
    const c = structuredClone(o) as Record<string, unknown>;
    let x: Record<string, unknown> = c;
    path.slice(0, -1).forEach((k) => { x = (k === "[]" ? (x as unknown as unknown[])[0] : x[k]) as Record<string, unknown>; });
    const last = path.at(-1)!;
    if (last === "[]") (x as unknown as unknown[])[0] = v; else x[last] = v;
    return c;
  };
  const STRINGS: [string, number][] = [
    ["plano.conceito", 800], ["plano.abertura", 1200], ["plano.secoes.[].papel", 240], ["plano.secoes.[].layout", 800], ["plano.secoes.[].wireframe", 900],
    ["plano.elemento_memoravel", 400], ["plano.imagem.justificativa", 400], ["plano.evitar.[]", 200],
    ["revisao.mudancas.[].antes", 240], ["revisao.mudancas.[].depois", 240], ["revisao.mudancas.[].por_que", 240],
    ["site.cabecalho_html", 8000], ["site.rodape_html", 8000], ["site.home_html", 100000], ["limites", 500],
  ];
  it.each(STRINGS)("%s: até %i caracteres", async (field, max) => {
    const { siteContract } = await import("@/lib/agents/creation/contracts/site");
    const { marcaContract } = await import("@/lib/agents/creation/contracts/marca");
    const { textosContract } = await import("@/lib/agents/creation/contracts/textos");
    const base = { companyName: "Quórum", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-11-02" };
    const o = siteContract.simulated({ ...base, deliverables: { marca: marcaContract.simulated(base, []), voz_textos: textosContract.simulated(base, []) } }, []);
    const path = field.split(".");
    expect(at(siteContract.jsonSchema as J, path).description).toContain(String(max));
    expect(siteContract.schema.safeParse(set(o, path, "a".repeat(max))).success).toBe(true);
    expect(siteContract.schema.safeParse(set(o, path, "a".repeat(max + 1))).success).toBe(false);
  });

  it("listas: limites na descrição; seções e ilustrativo reprovam acima, notas do plano ficam com os primeiros itens", async () => {
    const { siteContract } = await import("@/lib/agents/creation/contracts/site");
    const j = siteContract.jsonSchema as J;
    expect(at(j, ["plano", "secoes"]).description).toContain("4 a 9");
    expect(at(j, ["plano", "evitar"]).description).toContain("3 a 12");
    expect(at(j, ["plano", "notas_da_marca"]).description).toContain("Até 6");
    expect(at(j, ["revisao", "mudancas"]).description).toContain("1 a 8");
    expect(at(j, ["revisao", "edicao"]).description).toContain("Até 8");
    expect(at(j, ["site", "ilustrativo"]).description).toContain("Até 3");
    expect(at(j, ["site", "css"]).description).toContain("48 KB");
  });
});
