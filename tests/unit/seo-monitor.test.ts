import { describe, expect, it } from "vitest";
import { auditar, janelas, lerPagina, quedas, relatorio, resumir, urlsDoSitemap } from "../../scripts/seo/monitor.mjs";

const O = "https://adremai.com";
const pagina = (url: string, extra = "") => `<!doctype html><html><head><title>Título de ${url}</title><meta name="description" content="Descrição longa o bastante para passar no limite mínimo de setenta caracteres da página ${url}."><link rel="canonical" href="${url}"><meta property="og:image" content="${O}/og.png">${extra}</head><body><h1>x</h1><a href="/">início</a></body></html>`;

// Site falso: cada entrada é [status, corpo, location?, headers?].
function site(rotas: Record<string, [number, string?, string?, Record<string, string>?]>) {
  return async (url: string) => {
    const r = rotas[url] ?? (url.includes("esta-pagina-nao-existe") ? [404, "não"] : [404, ""]);
    const headers = new Headers({ "content-type": "text/html", ...(r[2] ? { location: r[2] } : {}), ...(r[3] || {}) });
    return new Response(r[1] ?? "", { status: r[0], headers });
  };
}
const basico = {
  [`${O}/robots.txt`]: [200, "User-agent: *\nAllow: /\nSitemap: https://adremai.com/sitemap.xml"],
  [`${O}/sitemap.xml`]: [200, `<urlset><url><loc>${O}/</loc></url><url><loc>${O}/sobre</loc></url></urlset>`],
  [`${O}/`]: [200, pagina(`${O}/`)],
  [`${O}/sobre`]: [200, pagina(`${O}/sobre`)],
  "http://adremai.com/": [301, "", `${O}/`],
  "https://www.adremai.com/": [301, "", `${O}/`],
  [`${O}/index.html`]: [301, "", `${O}/`],
  [`${O}/inscricao.html`]: [301, "", `${O}/inscricao`],
} as Record<string, [number, string?, string?, Record<string, string>?]>;

describe("monitor de SEO", () => {
  it("site saudável: nenhum problema", async () => {
    const r = await auditar({ fetch: site(basico) as typeof fetch, pausa: 0 });
    expect(r.problemas).toEqual([]);
    expect(r.urls).toBe(2);
  });

  it("acusa noindex, canonical errado, URL do sitemap que redireciona, 307 e soft 404", async () => {
    const rotas = { ...basico,
      [`${O}/sobre`]: [200, pagina(`${O}/outra`, '<meta name="robots" content="noindex">')],
      [`${O}/sitemap.xml`]: [200, `<urlset><url><loc>${O}/</loc></url><url><loc>${O}/sobre</loc></url><url><loc>${O}/velha</loc></url></urlset>`],
      [`${O}/velha`]: [301, "", `${O}/`],
      [`${O}/index.html`]: [307, "", `${O}/`],
    } as typeof basico;
    const f = site(rotas);
    const comSoft404 = (async (u: string) => (u.includes("esta-pagina-nao-existe") ? new Response("home", { status: 200, headers: { "content-type": "text/html" } }) : f(u))) as typeof fetch;
    const r = await auditar({ fetch: comSoft404, pausa: 0 });
    const txt = r.problemas.map((p: { nivel: string; onde: string; oque: string }) => `${p.nivel} ${p.onde} ${p.oque}`).join("\n");
    expect(txt).toMatch(/critico \/sobre canonical/);
    expect(txt).toMatch(/critico \/sobre no sitemap, mas com noindex/);
    expect(txt).toMatch(/critico \/velha no sitemap, mas responde 301/);
    expect(txt).toMatch(/aviso https:\/\/adremai.com\/index.html redireciona com 307/);
    expect(txt).toMatch(/critico \/404 .*soft 404/);
  });

  it("lê os metadados da página", () => {
    const p = lerPagina(pagina(`${O}/x`, '<script type="application/ld+json">{"a":1}</script>'));
    expect(p.canonical).toBe(`${O}/x`);
    expect(p.h1).toBe(1);
    expect(p.jsonLd).toEqual(['{"a":1}']);
    expect(urlsDoSitemap("<loc> https://a/ </loc><loc>https://b</loc>")).toEqual(["https://a/", "https://b"]);
  });

  it("janelas do Search Console fecham 3 dias antes de hoje e não se sobrepõem", () => {
    expect(janelas(7, new Date("2026-12-14T12:00:00Z"))).toEqual({ atual: ["2026-12-05", "2026-12-11"], anterior: ["2026-11-28", "2026-12-04"] });
  });

  it("queda só com base mínima e mais de 30%", () => {
    const g = (a: number, b: number) => ({ total: { impressoes: a, cliques: 0 }, totalAnterior: { impressoes: b, cliques: 0 } });
    expect(quedas(g(60, 100))).toEqual(["impressões caíram 40% (100 → 60)"]);
    expect(quedas(g(10, 50))).toEqual([]);
    expect(resumir([{ clicks: 1, impressions: 10, position: 2 }, { clicks: 0, impressions: 30, position: 6 }])).toEqual({ cliques: 1, impressoes: 40, ctr: 0.025, posicao: 5 });
  });

  it("relatório sem Search Console diz o que falta e não vaza nada", () => {
    const t = relatorio({ periodo: "semanal", auditoria: { quando: "2026-12-14T00:00:00Z", urls: 1, problemas: [], redirecionamentos: [] }, gsc: { indisponivel: "GSC_CREDENCIAIS não configurada" }, psi: [] });
    expect(t).toMatch(/GSC_CREDENCIAIS não configurada/);
    expect(t).not.toMatch(/private_key|BEGIN/);
  });
});

describe("credenciais em arquivo", () => {
  it("lê de fora do repositório e recusa dentro dele", async () => {
    const { lerCredenciais } = await import("../../scripts/seo/monitor.mjs");
    const fs = await import("node:fs"); const os = await import("node:os"); const path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gsc-"));
    const arq = path.join(dir, "gsc.json");
    fs.writeFileSync(arq, JSON.stringify({ client_email: "x@y.iam.gserviceaccount.com", private_key: "k" }));
    expect(lerCredenciais(undefined, arq).client_email).toBe("x@y.iam.gserviceaccount.com");
    expect(() => lerCredenciais(undefined, path.resolve("package.json"))).toThrow(/dentro do repositório/);
    expect(lerCredenciais(undefined, undefined)).toBeNull();
  });
});

describe("recomendações", () => {
  it("ordena técnico primeiro e cobre CTR, oportunidade, pauta e indexação", async () => {
    const { recomendar } = await import("../../scripts/seo/monitor.mjs");
    const gsc = {
      total: { cliques: 10, impressoes: 500 }, totalAnterior: { cliques: 10, impressoes: 500 },
      topPaginas: [{ pagina: "/journal/a", cliques: 1, impressoes: 400, posicao: 3 }],
      oportunidades: [{ consulta: "validar ideia", impressoes: 80, posicao: 9 }],
      novas: [{ consulta: "cofundador ia", impressoes: 30 }],
    };
    const r = recomendar({
      auditoria: { problemas: [{ nivel: "critico", onde: "/x", oque: "404 no sitemap" }] }, gsc, psi: [],
      artigos: [{ caminho: "/journal/b", publicadoEm: "2026-11-01" }], hoje: new Date("2026-12-14"),
    });
    expect(r[0].acao).toMatch(/Corrigir/);
    const acoes = r.map((x) => x.acao);
    expect(acoes).toContain("Reescrever título e descrição");
    expect(acoes).toContain("Fortalecer a página que já aparece");
    expect(acoes).toContain("Avaliar pauta nova");
    expect(r.find((x) => x.acao === "Verificar indexação")?.onde).toBe("/journal/b");
  });
  it("sem dados do GSC só traz o técnico", async () => {
    const { recomendar } = await import("../../scripts/seo/monitor.mjs");
    expect(recomendar({ auditoria: { problemas: [] }, gsc: { indisponivel: "x" }, psi: [] })).toEqual([]);
  });
});

describe("regras de conteúdo e pautas", () => {
  const pagina = (caminho: string, palavras: string[], texto: string, links: string[] = [], titulo = "T", modificado = "2026-12-14") => ({
    url: `https://adremai.com${caminho}`, artigo: { titulo, palavras, publicado: "2026-12-14", modificado, texto, linksTexto: links },
  });

  it("sugere link interno só para o dono do termo e nunca se já existe", async () => {
    const { recomendar } = await import("../../scripts/seo/monitor.mjs");
    const paginas = [
      pagina("/journal/marca", ["identidade visual startup", "manual da marca"], ""),
      pagina("/journal/bastidores", ["adremai", "manual da marca extra"], "o manual da marca fica no painel"),
      pagina("/journal/outro", ["outro tema longo"], "um manual da marca simples", ["/journal/marca"]),
    ];
    const r = recomendar({ auditoria: { problemas: [], paginas }, gsc: { indisponivel: "x" }, psi: [], hoje: new Date("2026-12-14") });
    const links = r.filter((x) => x.tipo === "link_interno");
    expect(links).toHaveLength(1);
    expect(links[0].chave).toBe("link:/journal/bastidores->/journal/marca");
  });

  it("aponta ano vencido no título e texto parado há mais de 6 meses", async () => {
    const { recomendar } = await import("../../scripts/seo/monitor.mjs");
    const paginas = [pagina("/journal/custo", ["custo"], "", [], "Quanto custa em 2027", "2027-01-05")];
    const r = recomendar({ auditoria: { problemas: [], paginas }, psi: [], hoje: new Date("2028-02-01") });
    expect(r.map((x) => x.chave)).toEqual(expect.arrayContaining(["ano:/journal/custo:2027", "revisao:/journal/custo:2027-01"]));
  });

  it("não recomenda com amostra pequena e explica a queda por página com base suficiente", async () => {
    const { recomendar } = await import("../../scripts/seo/monitor.mjs");
    const gsc = {
      janela: ["2027-01-01", "2027-01-07"], total: { cliques: 1, impressoes: 90 }, totalAnterior: { cliques: 1, impressoes: 90 },
      topPaginas: [{ pagina: "/a", cliques: 0, impressoes: 60, posicao: 2 }, { pagina: "/b", cliques: 5, impressoes: 100, posicao: 8 }],
      paginasAnterior: [{ pagina: "/b", cliques: 9, impressoes: 200, posicao: 7 }],
      oportunidades: [{ consulta: "pouco", impressoes: 12, posicao: 8 }], novas: [{ consulta: "rara", impressoes: 10 }],
    };
    const r = recomendar({ auditoria: { problemas: [] }, gsc, psi: [] });
    const tipos = r.map((x) => x.tipo);
    expect(tipos).not.toContain("titulo");
    expect(tipos).not.toContain("crescimento");
    expect(tipos).not.toContain("pauta");
    expect(tipos).toContain("queda_pagina");
  });

  it("transforma consulta nova com volume em pauta com justificativa dos dados", async () => {
    const { pautasDasConsultas } = await import("../../scripts/seo/monitor.mjs");
    const p = pautasDasConsultas({ janela: ["2027-01-01", "2027-01-07"], novas: [{ consulta: "Sócio técnico com IA", impressoes: 40 }, { consulta: "x", impressoes: 3 }] });
    expect(p).toHaveLength(1);
    expect(p[0].slug).toBe("socio-tecnico-com-ia");
    expect(p[0].justificativa).toContain("40 impressões");
    expect(pautasDasConsultas({ indisponivel: "x" })).toEqual([]);
  });

  it("compara com a linha de base sem tirar conclusão de amostra pequena", async () => {
    const { compararComLinhaBase } = await import("@/lib/ops/seo");
    expect(compararComLinhaBase(null, null).conclusao).toBe("sem_linha_base");
    expect(compararComLinhaBase({ cliques: 1, impressoes: 30 }, { pagina: "/", cliques: 9, impressoes: 40, posicao: 3 }).conclusao).toBe("amostra_insuficiente");
    expect(compararComLinhaBase({ cliques: 10, impressoes: 400 }, { pagina: "/", cliques: 11, impressoes: 400, posicao: 3 }).conclusao).toBe("sem_mudanca_clara");
    expect(compararComLinhaBase({ cliques: 30, impressoes: 400 }, { pagina: "/", cliques: 10, impressoes: 400, posicao: 3 }).conclusao).toBe("piorou");
  });
});

describe("sincronização do Journal", () => {
  it("troca e remove campos do front matter sem tocar no corpo", async () => {
    const { definirFrontMatter, hashDe } = await import("../../scripts/seo/sincronizar-journal.mjs");
    const fonte = "---\nestado: rascunho\ntitulo: A\nprevisto_para: 2027-01-05\n---\n\nCorpo: estado: x\n";
    const novo = definirFrontMatter(fonte, { estado: "publicado", publicado_em: "2027-01-05", previsto_para: null });
    expect(novo).toBe("---\nestado: publicado\ntitulo: A\npublicado_em: 2027-01-05\n---\n\nCorpo: estado: x\n");
    expect(hashDe("a")).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("sitemap no Search Console", () => {
  it("monta a URL da API com propriedade e sitemap codificados", async () => {
    const { urlSitemap } = await import("../../scripts/seo/sitemap.mjs");
    expect(urlSitemap("sc-domain:adremai.com", "https://adremai.com/sitemap.xml"))
      .toBe("https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aadremai.com/sitemaps/https%3A%2F%2Fadremai.com%2Fsitemap.xml");
  });
  it("recusa sem credencial", async () => {
    const { sitemap } = await import("../../scripts/seo/sitemap.mjs");
    await expect(sitemap({ cred: null })).rejects.toThrow(/credenciais/);
  });
});
