import { describe, expect, it } from "vitest";
import { clientIp, createRouter, isCloudflare, LIMITS, limiter, route } from "../../infra/sites-router/router.mjs";

// Roteador dos sites (ADR 0031/0032): primeira barreira de todos os sites dos clientes.
describe("roteador dos sites: endereços", () => {
  it("mapeia o rótulo para o app do site", () => {
    expect(route("vetagenda.adremai.site")).toMatchObject({ kind: "site", app: "adremai-s-vetagenda" });
    expect(route("VetAgenda.Adremai.Site:443")).toMatchObject({ kind: "site", app: "adremai-s-vetagenda" });
    expect(route("adremai.site")).toEqual({ kind: "raiz" });
    expect(route("www.adremai.site")).toEqual({ kind: "raiz" });
  });
  it("recusa reservados, rótulos inválidos, níveis extras e outros domínios", () => {
    for (const h of ["api.adremai.site", "a.b.adremai.site", "-x.adremai.site", "x_y.adremai.site", "evil.com", "adremai.site.evil.com", "", "x".repeat(60) + ".adremai.site"]) {
      expect(route(h).kind).toBe("nenhum");
    }
  });
});

describe("roteador dos sites: IP do visitante", () => {
  it("reconhece as faixas da Cloudflare (IPv4 e IPv6)", () => {
    expect(isCloudflare("172.70.10.1")).toBe(true);
    expect(isCloudflare("2606:4700:10::ac43:1")).toBe(true);
    expect(isCloudflare("8.8.8.8")).toBe(false);
    expect(isCloudflare("2001:db8::1")).toBe(false);
    expect(isCloudflare("lixo")).toBe(false);
  });
  it("CF-Connecting-IP só vale vindo da Cloudflare; com Cloudflare obrigatória, acesso direto é recusado", () => {
    expect(clientIp({ "fly-client-ip": "172.70.10.1", "cf-connecting-ip": "203.0.113.7" }, true)).toBe("203.0.113.7");
    expect(clientIp({ "fly-client-ip": "198.51.100.2", "cf-connecting-ip": "203.0.113.7" }, true)).toBeNull();
    expect(clientIp({ "fly-client-ip": "198.51.100.2", "cf-connecting-ip": "203.0.113.7" }, false)).toBe("198.51.100.2");
    expect(clientIp({ "fly-client-ip": "172.70.10.1", "cf-connecting-ip": "<script>" }, true)).toBeNull();
  });
});

describe("roteador dos sites: limites e encaminhamento", () => {
  const txt = async () => [["adremai-sites,adremai-s-vetagenda"], ["adremai-s-outra"]];
  async function call(handler: (req: unknown, res: unknown) => Promise<void>, req: { host: string; method?: string; url?: string; ip?: string; headers?: Record<string, string> }) {
    const out: { status?: number; headers?: Record<string, string>; body?: string } = {};
    await handler({ url: req.url ?? "/", method: req.method ?? "GET", headers: { host: req.host, "fly-client-ip": req.ip ?? "198.51.100.9", ...req.headers } },
      { writeHead: (s: number, h: Record<string, string>) => { out.status = s; out.headers = h; }, end: (b?: string) => { out.body = b; } });
    return out;
  }

  it("site existente vira replay com o IP do visitante e sem cabeçalhos de IP do cliente; inexistente 404; raiz 301", async () => {
    const h = createRouter({ lookup: txt, requireCf: false });
    const r = await call(h, { host: "vetagenda.adremai.site", headers: { "x-adremai-client-ip": "1.2.3.4", "x-forwarded-for": "6.6.6.6" } });
    expect(r.headers?.["Content-Type"]).toBe("application/vnd.fly.replay+json");
    const body = JSON.parse(r.body!);
    expect(body.app).toBe("adremai-s-vetagenda");
    expect(body.transform.set_headers).toEqual([{ name: "x-adremai-client-ip", value: "198.51.100.9" }]);
    expect(body.transform.delete_headers).toContain("x-forwarded-for");
    expect((await call(h, { host: "sumiu.adremai.site" })).status).toBe(404);
    expect((await call(h, { host: "adremai.site" })).status).toBe(301);
  });

  it("métodos, URL longa e acesso direto sem Cloudflare são barrados", async () => {
    const h = createRouter({ lookup: txt, requireCf: true });
    expect((await call(h, { host: "vetagenda.adremai.site", method: "DELETE", ip: "172.70.1.1", headers: { "cf-connecting-ip": "203.0.113.1" } })).status).toBe(405);
    expect((await call(h, { host: "vetagenda.adremai.site", url: "/" + "a".repeat(3000), ip: "172.70.1.1", headers: { "cf-connecting-ip": "203.0.113.1" } })).status).toBe(414);
    expect((await call(h, { host: "vetagenda.adremai.site", ip: "198.51.100.9" })).status).toBe(403);
    expect((await call(h, { host: "vetagenda.adremai.site", ip: "172.70.1.1", headers: { "cf-connecting-ip": "203.0.113.1" } })).status).toBe(200);
  });

  it("limite por IP no site, no conjunto e nos envios (429 com Retry-After), sem afetar outro visitante", async () => {
    let t = 0;
    const h = createRouter({ lookup: txt, requireCf: false, now: () => t });
    let last;
    for (let i = 0; i <= LIMITS.perIpSite; i++) last = await call(h, { host: "vetagenda.adremai.site" });
    expect(last!.status).toBe(429);
    expect(last!.headers?.["Retry-After"]).toBe("60");
    expect((await call(h, { host: "vetagenda.adremai.site", ip: "198.51.100.10" })).status).toBe(200);
    for (let i = 0; i <= LIMITS.perIpPost; i++) last = await call(h, { host: "outra.adremai.site", method: "POST", ip: "198.51.100.11" });
    expect(last!.status).toBe(429);
    t += 61_000;
    expect((await call(h, { host: "vetagenda.adremai.site" })).status).toBe(200);
  });

  it("o contador limpa chaves vencidas e não cresce sem limite", () => {
    const l = limiter(1, 1000, 3);
    expect(l("a", 0)).toBe(false);
    expect(l("b", 0)).toBe(false);
    expect(l("c", 0)).toBe(false);
    expect(l("d", 0)).toBe(true);
    expect(l("d", 2000)).toBe(false);
  });
});
