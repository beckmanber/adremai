import { describe, expect, it } from "vitest";
import { allowPanelFraming, hostOnlyCookie } from "../../scripts/preview-proxy.mjs";
import { normalizeHost, relativeName, reservedSuffixes, sitesBaseDomain, domainHostingFor } from "@/lib/sites/domains";

// Prévia incorporada no painel e regras de host dos domínios próprios.
describe("prévia incorporada", () => {
  it("troca frame-ancestors do site gerado pela origem do painel, e só ela", () => {
    expect(allowPanelFraming("default-src 'self'; frame-ancestors 'none'; base-uri 'none'", "https://app.adremai.com/x"))
      .toBe("default-src 'self'; frame-ancestors https://app.adremai.com; base-uri 'none'");
    expect(allowPanelFraming(null, "http://localhost:3000")).toBe("frame-ancestors http://localhost:3000");
    expect(allowPanelFraming("default-src 'none'", "http://localhost:3000")).toBe("default-src 'none'; frame-ancestors http://localhost:3000");
  });
  it("cookie do app gerado fica preso ao host da prévia", () => {
    expect(hostOnlyCookie("sid=1; Domain=.adremai.com; Path=/; HttpOnly")).toBe("sid=1; Path=/; HttpOnly");
    expect(hostOnlyCookie("a=b; path=/;domain=adremai.com")).toBe("a=b; path=/");
  });
});

describe("hosts de domínio próprio", () => {
  it("normaliza e recusa o que não é domínio", () => {
    expect(normalizeHost(" WWW.Exemplo.COM.br. ")).toBe("www.exemplo.com.br");
    expect(normalizeHost("açaí.com.br")).toBe("xn--aa-4iaz.com.br");
    for (const bad of ["", "localhost", "1.2.3.4", "http://x.com", "x.com/a", "a b.com", "*.x.com", "user@x.com", "x..com", "-x.com"]) {
      expect(() => normalizeHost(bad)).toThrow();
    }
  });
  it("nome relativo à zona, domínio-base por ambiente e hospedagem de teste só fora de produção", () => {
    expect(relativeName("loja.a.com", "a.com")).toBe("loja");
    expect(relativeName("a.com", "a.com")).toBe("@");
    expect(relativeName("x.loja.a.com", "a.com")).toBe("x.loja");
    expect(sitesBaseDomain({ SITES_BASE_DOMAIN: "Adremai.Site" })).toBe("adremai.site");
    expect(sitesBaseDomain({ SITES_BASE_DOMAIN: "https://x" })).toBeNull();
    expect(reservedSuffixes({ PREVIEW_ORIGIN: "https://previa.adremai.com" })).toEqual(expect.arrayContaining(["adremai.site", "adremai.com", "previa.adremai.com"]));
    expect(domainHostingFor({ SITES_DOMAIN_PROVIDER: "teste", NODE_ENV: "production" })).toBeNull();
    expect(domainHostingFor({ SITES_DOMAIN_PROVIDER: "teste", NODE_ENV: "development" })?.mode).toBe("teste");
    expect(domainHostingFor({})).toBeNull();
  });
});
