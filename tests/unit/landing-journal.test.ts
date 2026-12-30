import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { construir, inline, lerFrontMatter, markdown, validar, carregarArtigos, carregarConfig } from "../../landing/scripts/journal.mjs";

const RAIZ_REAL = join(__dirname, "..", "..", "landing");
const corpoLongo = (extra = "") => `${extra}\n\n## Primeira parte\n\n${"Texto útil sobre como começar uma empresa com método. ".repeat(40)}\n\n## Segunda parte\n\n${"Mais conteúdo com exemplos práticos e critérios claros. ".repeat(40)}\n\n## Fontes\n\n- [Fonte oficial](https://www.gov.br/exemplo)\n`;
const artigo = (campos: Record<string, string>, corpo = corpoLongo()) =>
  `---\n${Object.entries(campos).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${corpo}`;
const base = {
  titulo: "Como validar uma ideia",
  descricao: "Um método em quatro testes para descobrir se uma ideia merece tempo e dinheiro antes de gastar os dois.",
  categoria: "validar", autor: "redacao", palavra_chave: "validar ideia", intencao: "Informacional",
};

let raiz: string;
function montar(arquivos: Record<string, string>, revisores: unknown[] = [{ slug: "fundador", nome: "Fundador" }]) {
  raiz = mkdtempSync(join(tmpdir(), "journal-"));
  mkdirSync(join(raiz, "journal", "artigos"), { recursive: true });
  cpSync(join(RAIZ_REAL, "dist"), join(raiz, "dist"), { recursive: true, filter: (s: string) => !s.includes(`${join(RAIZ_REAL, "dist", "journal")}`) || s.endsWith("journal.css") });
  const config = JSON.parse(readFileSync(join(RAIZ_REAL, "journal", "config.json"), "utf8"));
  writeFileSync(join(raiz, "journal", "config.json"), JSON.stringify({ ...config, revisores }));
  for (const [nome, texto] of Object.entries(arquivos)) writeFileSync(join(raiz, "journal", "artigos", nome), texto);
  return raiz;
}
afterEach(() => { if (raiz) rmSync(raiz, { recursive: true, force: true }); });

describe("markdown do Journal", () => {
  it("escapa HTML e só aceita links http(s), internos, âncora e mailto", () => {
    const erros: string[] = [];
    expect(inline("<script>alert(1)</script> **forte**", erros)).toBe("&lt;script&gt;alert(1)&lt;/script&gt; <strong>forte</strong>");
    expect(inline("[x](javascript:alert)", erros)).toBe("x");
    expect(erros[0]).toMatch(/não permitido/);
    expect(inline("[a](https://gov.br/x)")).toBe('<a href="https://gov.br/x" rel="noopener">a</a>');
    expect(inline("[a](/journal/b)")).toBe('<a href="/journal/b">a</a>');
    expect(inline('[a](https://x.com/"onmouseover=1)')).not.toContain('"onmouseover');
  });

  it("gera títulos com id, índice, tabela, nota e listas", () => {
    const { html, titulos } = markdown("## Olá, Mundo\n\ntexto\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n:::nota Atenção\nconteúdo\n:::\n\n- um\n- dois\n\n1. a\n2. b");
    expect(titulos).toEqual([{ id: "ola-mundo", texto: "Olá, Mundo" }]);
    expect(html).toContain('<h2 id="ola-mundo">');
    expect(html).toContain("<table>");
    expect(html).toContain('<aside class="nota"><p class="nota-titulo">Atenção</p>');
    expect(html).toContain("<ul><li>um</li><li>dois</li></ul>");
    expect(html).toContain("<ol><li>a</li><li>b</li></ol>");
  });

  it("recusa # no corpo (o título da página é o único h1)", () => {
    const erros: string[] = [];
    markdown("# Outro título", { erros });
    expect(erros[0]).toMatch(/nível 1/);
  });

  it("lê o cabeçalho com listas em JSON", () => {
    const { dados } = lerFrontMatter('---\na: 1\nb: ["x", "y"]\nc: "texto: com dois pontos"\n---\ncorpo');
    expect(dados).toEqual({ a: "1", b: ["x", "y"], c: "texto: com dois pontos" });
  });
});

describe("validação editorial", () => {
  it("todos os artigos reais passam nas regras (avisos de rascunho incluídos)", () => {
    const config = carregarConfig(RAIZ_REAL);
    const { erros, avisos } = validar(carregarArtigos(RAIZ_REAL, config), config);
    expect(erros).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it("publicar exige revisor cadastrado, data e fontes", () => {
    montar({ "a.md": artigo({ ...base, estado: "publicado" }, corpoLongo().replace("## Fontes", "## Outra")) }, []);
    const r = construir({ raiz });
    expect(r.ok).toBe(false);
    expect(r.erros.join("\n")).toMatch(/publicado_em/);
    expect(r.erros.join("\n")).toMatch(/revisado_por/);
    expect(r.erros.join("\n")).toMatch(/Fontes/);
  });

  it("barra 'a Adremai' e menção à marcax", () => {
    montar({ "a.md": artigo({ ...base, estado: "publicado", publicado_em: "2027-01-05", revisado_por: "fundador" }, corpoLongo("Segundo a Adremai e a marcax.")) });
    const r = construir({ raiz });
    expect(r.ok).toBe(false);
    expect(r.erros.join("\n")).toMatch(/o Adremai/);
    expect(r.erros.join("\n")).toMatch(/marcax/);
  });
});

describe("construção", () => {
  it("sem publicados: nada do Journal em dist, sitemap só com páginas estáticas", () => {
    montar({ "a.md": artigo({ ...base, estado: "rascunho" }) });
    const r = construir({ raiz });
    expect(r.erros).toEqual([]);
    expect(r.ok).toBe(true);
    expect(existsSync(join(raiz, "dist", "journal"))).toBe(false);
    const sitemap = readFileSync(join(raiz, "dist", "sitemap.xml"), "utf8");
    expect(sitemap).not.toContain("/journal");
    expect(readFileSync(join(raiz, "dist", "index.html"), "utf8")).not.toContain('href="/journal/"');
  });

  it("publicado: página, RSS, sitemap, JSON-LD e link no rodapé; rascunho fica de fora", () => {
    montar({
      "publicado.md": artigo({ ...base, estado: "publicado", publicado_em: "2027-01-05", atualizado_em: "2027-01-10", revisado_por: "fundador" }),
      "rascunho.md": artigo({ ...base, titulo: "Outro", descricao: `${base.descricao} Segunda versão.`, estado: "rascunho" }),
    });
    const r = construir({ raiz });
    expect(r.erros).toEqual([]);
    expect(r.ok).toBe(true);
    const html = readFileSync(join(raiz, "dist", "journal", "publicado.html"), "utf8");
    expect(html).toContain('<link rel="canonical" href="https://adremai.com/journal/publicado">');
    expect(html).toContain('"@type":"BlogPosting"');
    expect(html).toContain('"datePublished":"2027-01-05T12:00:00-03:00"');
    expect(html).toContain('"dateModified":"2027-01-10T12:00:00-03:00"');
    expect(html).toContain('"@type":"BreadcrumbList"');
    expect(html).toContain("Revisado por Fundador");
    expect(html).not.toContain("noindex");
    expect(existsSync(join(raiz, "dist", "journal", "rascunho.html"))).toBe(false);
    const sitemap = readFileSync(join(raiz, "dist", "sitemap.xml"), "utf8");
    expect(sitemap).toContain("<loc>https://adremai.com/journal/publicado</loc><lastmod>2027-01-10</lastmod>");
    expect(sitemap).not.toContain("rascunho");
    // categoria com menos de 3 artigos: existe, mas fica fora do sitemap e com noindex
    expect(sitemap).not.toContain("/journal/categoria/");
    expect(readFileSync(join(raiz, "dist", "journal", "categoria", "validar.html"), "utf8")).toContain("noindex, follow");
    const feed = readFileSync(join(raiz, "dist", "journal", "feed.xml"), "utf8");
    expect(feed).toContain("<link>https://adremai.com/journal/publicado</link>");
    expect(feed).not.toContain("Outro");
    expect(readFileSync(join(raiz, "dist", "index.html"), "utf8")).toContain('<a href="/journal/">Journal</a>');
  });

  it("link interno para artigo não publicado impede a publicação", () => {
    montar({
      "a.md": artigo({ ...base, estado: "publicado", publicado_em: "2027-01-05", revisado_por: "fundador" }, corpoLongo("Veja [b](/journal/b).")),
      "b.md": artigo({ ...base, titulo: "B", descricao: `${base.descricao} Versão B.`, estado: "rascunho" }),
    });
    const r = construir({ raiz });
    expect(r.ok).toBe(false);
    expect(r.erros.join("\n")).toMatch(/ainda não publicado/);
  });

  it("a prévia leva os rascunhos com faixa e noindex, fora de dist", () => {
    montar({ "a.md": artigo({ ...base, estado: "rascunho" }) });
    const r = construir({ raiz, previa: true });
    expect(r.erros).toEqual([]);
    expect(r.ok).toBe(true);
    const html = readFileSync(join(raiz, ".previa", "journal", "a.html"), "utf8");
    expect(html).toContain("noindex, nofollow");
    expect(html).toContain("Rascunho · não publicado");
    expect(existsSync(join(raiz, ".previa", "journal.css"))).toBe(true);
    expect(existsSync(join(raiz, "dist", "journal"))).toBe(false);
  });
});
