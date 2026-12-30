import { describe, expect, it } from "vitest";
import { caminhoParaMetrica, classificarCanal, comCabecalhosDeBusca, contaComoVisita, ehRobo, permanente, registrar } from "../../landing/src/seo.js";

const navegador = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const html = (status = 200) => new Response("<p>oi</p>", { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

describe("redirecionamentos", () => {
  it("307 do ASSETS vira 301 com o mesmo destino em GET e HEAD", () => {
    const r = permanente(new Response(null, { status: 307, headers: { Location: "/inscricao" } }), "GET");
    expect(r.status).toBe(301);
    expect(r.headers.get("Location")).toBe("/inscricao");
    expect(permanente(new Response(null, { status: 307, headers: { Location: "/" } }), "HEAD").status).toBe(301);
  });
  it("não mexe em POST, em 200 nem em 307 sem destino", () => {
    expect(permanente(new Response(null, { status: 307, headers: { Location: "/" } }), "POST").status).toBe(307);
    expect(permanente(html(), "GET").status).toBe(200);
    expect(permanente(new Response(null, { status: 307 }), "GET").status).toBe(307);
  });
});

describe("noindex por cabeçalho", () => {
  it("só nas páginas utilitárias", () => {
    expect(comCabecalhosDeBusca(html(), "/lista-confirmada").headers.get("X-Robots-Tag")).toBe("noindex");
    expect(comCabecalhosDeBusca(html(), "/link-invalido.html").headers.get("X-Robots-Tag")).toBe("noindex");
    expect(comCabecalhosDeBusca(html(), "/").headers.get("X-Robots-Tag")).toBeNull();
    expect(comCabecalhosDeBusca(html(), "/journal/abc").headers.get("X-Robots-Tag")).toBeNull();
  });
});

describe("canais", () => {
  const u = (s = "https://adremai.com/") => new URL(s);
  it.each([
    ["https://www.google.com/", "busca_google"],
    ["https://www.google.com.br/search?q=x", "busca_google"],
    ["https://gemini.google.com/app", "ia"],
    ["https://www.bing.com/", "busca_outros"],
    ["https://duckduckgo.com/", "busca_outros"],
    ["https://chatgpt.com/", "ia"],
    ["https://www.perplexity.ai/", "ia"],
    ["https://claude.ai/", "ia"],
    ["https://t.co/abc", "social"],
    ["https://l.instagram.com/", "social"],
    ["https://www.linkedin.com/", "social"],
    ["https://adremai.com/journal/", "interno"],
    ["https://exemplo.com.br/", "outro"],
    ["não é url", "outro"],
    ["", "direto"],
    [null, "direto"],
  ])("%s → %s", (ref, canal) => expect(classificarCanal(ref, u())).toBe(canal));
  it("utm_source vence o referer", () => expect(classificarCanal("https://www.google.com/", u("https://adremai.com/?utm_source=x"))).toBe("campanha"));
  it("domínio parecido não engana", () => {
    expect(classificarCanal("https://google.com.evil.io/", u())).toBe("outro");
    expect(classificarCanal("https://notchatgpt.com.br/", u())).toBe("outro");
  });
});

describe("o que conta como visita", () => {
  const req = (headers: Record<string, string> = {}, method = "GET") => new Request("https://adremai.com/", { method, headers: { "User-Agent": navegador, ...headers } });
  it("página HTML aberta por pessoa", () => expect(contaComoVisita(req({ "Sec-Fetch-Dest": "document" }), html())).toBe(true));
  it("robôs, pré-carregamento, recursos e erros ficam de fora", () => {
    expect(contaComoVisita(req({ "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }), html())).toBe(false);
    expect(contaComoVisita(req({ "Sec-Purpose": "prefetch" }), html())).toBe(false);
    expect(contaComoVisita(req({ "Sec-Fetch-Dest": "image" }), html())).toBe(false);
    expect(contaComoVisita(req(), html(404))).toBe(false);
    expect(contaComoVisita(req({}, "HEAD"), html())).toBe(false);
    expect(contaComoVisita(req(), new Response("x", { headers: { "Content-Type": "text/css" } }))).toBe(false);
    expect(ehRobo("")).toBe(true);
  });
});

describe("registro agregado", () => {
  it("normaliza caminho e nunca grava canal fora da lista", async () => {
    expect(caminhoParaMetrica("/journal/abc.html")).toBe("/journal/abc");
    expect(caminhoParaMetrica("/journal/index")).toBe("/journal/");
    expect(caminhoParaMetrica("/<script>")).toBe("/outro");
    expect(caminhoParaMetrica(`/${"a".repeat(200)}`)).toBe("/outro");
    const chamadas: unknown[][] = [];
    const env = { METRICAS: "1", LISTA: { prepare: () => ({ bind: (...a: unknown[]) => { chamadas.push(a); return { run: async () => ({}) }; } }) } };
    await registrar(env, "visita", "/sobre", "inventado");
    expect(chamadas[0].slice(1)).toEqual(["visita", "/sobre", "outro"]);
  });
  it("desligado sem METRICAS=1", async () => {
    let chamou = false;
    await registrar({ LISTA: { prepare: () => { chamou = true; } } }, "visita", "/", "direto");
    expect(chamou).toBe(false);
  });
});

describe("retenção das métricas", () => {
  it("só apaga com METRICAS=1 e usa o limite de 13 meses", async () => {
    const { apagarMetricasAntigas } = await import("../../landing/src/seo.js");
    const chamadas: unknown[][] = [];
    const LISTA = { prepare: (sql: string) => ({ bind: (...a: unknown[]) => ({ run: async () => { chamadas.push([sql, ...a]); return { meta: { changes: 2 } }; } }) }) };
    expect(await apagarMetricasAntigas({ LISTA })).toBe(0);
    expect(chamadas).toHaveLength(0);
    const n = await apagarMetricasAntigas({ METRICAS: "1", LISTA }, Date.parse("2027-12-31T12:00:00Z"));
    expect(n).toBe(2);
    expect(chamadas[0][0]).toContain("DELETE FROM metricas_diarias WHERE dia < ?1");
    expect(chamadas[0][1]).toBe("2026-11-30");
  });
});

describe("HTML sem transformação na borda", () => {
  it("marca no-transform só em HTML e mantém noindex nas utilitárias", async () => {
    const { comCabecalhosDeBusca } = await import("../../landing/src/seo.js");
    const html = comCabecalhosDeBusca(new Response("<p>", { headers: { "Content-Type": "text/html; charset=utf-8" } }), "/journal/");
    expect(html.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate, no-transform");
    expect(html.headers.get("X-Robots-Tag")).toBeNull();
    const util = comCabecalhosDeBusca(new Response("<p>", { headers: { "Content-Type": "text/html" } }), "/lista-confirmada");
    expect(util.headers.get("X-Robots-Tag")).toBe("noindex");
    const css = comCabecalhosDeBusca(new Response("a{}", { headers: { "Content-Type": "text/css", "Cache-Control": "public, max-age=60" } }), "/style.css");
    expect(css.headers.get("Cache-Control")).toBe("public, max-age=60");
  });
});
