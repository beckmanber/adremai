import { describe, expect, it } from "vitest";
import { CloudflareSaasHosting, domainHostingFor } from "@/lib/sites/domains";

// Adaptador Cloudflare for SaaS com a API falsa: registros mostrados ao cliente, estados e remoção idempotente.
function fakeApi() {
  const hosts = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const ok = (result: unknown, status = 200) => new Response(JSON.stringify({ success: true, result }), { status });
  const fail = (status: number, message: string) => new Response(JSON.stringify({ success: false, errors: [{ message }] }), { status });
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const method = init?.method ?? "GET";
    calls.push(`${method} ${u.pathname.split("/custom_hostnames")[1] || "/"}${u.search}`);
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    const id = u.pathname.split("/custom_hostnames/")[1];
    if (method === "GET" && !id) return ok([...hosts.values()].filter((h) => h.hostname === u.searchParams.get("hostname")));
    if (method === "POST") {
      const body = JSON.parse(String(init!.body));
      if (body.hostname === "recusado.com") return fail(400, "hostname not allowed");
      const h = { id: `id-${hosts.size + 1}`, hostname: body.hostname, status: "pending",
        ownership_verification: { type: "txt", name: `_cf-custom-hostname.${body.hostname}`, value: "tok-prop" },
        ssl: { status: "pending_validation", validation_records: [{ txt_name: `_acme-challenge.${body.hostname}`, txt_value: "tok-acme" }] } };
      hosts.set(h.id, h);
      return ok(h);
    }
    if (method === "GET") return hosts.has(id) ? ok(hosts.get(id)) : fail(404, "not found");
    if (method === "DELETE") return hosts.delete(id) ? ok({ id }) : fail(404, "not found");
    return fail(405, "x");
  };
  return { hosts, calls, fetch };
}

describe("Cloudflare for SaaS", () => {
  it("registra uma vez, mostra CNAME e TXT relativos à zona e só confirma com os três", async () => {
    const api = fakeApi();
    let cname: string[] = [];
    const cf = new CloudflareSaasHosting({ token: "tok", zoneId: "z", target: "clientes.adremai.site", fetch: api.fetch, resolve: async () => cname });
    const r = await cf.register({ host: "www.rotalog.com.br", zone: "rotalog.com.br" });
    expect(r.records).toEqual([
      expect.objectContaining({ type: "CNAME", name: "www", value: "clientes.adremai.site" }),
      expect.objectContaining({ type: "TXT", name: "_cf-custom-hostname.www", value: "tok-prop" }),
      expect.objectContaining({ type: "TXT", name: "_acme-challenge.www", value: "tok-acme" }),
    ]);
    expect((await cf.register({ host: "www.rotalog.com.br", zone: "rotalog.com.br" })).ref).toBe(r.ref);
    expect(api.calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);

    let s = await cf.status({ host: "www.rotalog.com.br", zone: "rotalog.com.br", ref: r.ref });
    expect(s).toMatchObject({ ownership: false, dns: false, tls: false });
    expect(s.error).toContain("clientes.adremai.site");
    cname = ["clientes.adremai.site."];
    Object.assign(api.hosts.get(r.ref)!, { status: "active", ssl: { status: "active" } });
    s = await cf.status({ host: "www.rotalog.com.br", zone: "rotalog.com.br", ref: r.ref });
    expect(s).toMatchObject({ ownership: true, dns: true, tls: true, error: null });

    await cf.remove({ host: "www.rotalog.com.br", ref: r.ref });
    await cf.remove({ host: "www.rotalog.com.br", ref: r.ref });
    expect(api.hosts.size).toBe(0);
  });

  it("domínio raiz avisa do CNAME na raiz; erro do provedor vira falha", async () => {
    const api = fakeApi();
    const cf = new CloudflareSaasHosting({ token: "tok", zoneId: "z", target: "clientes.adremai.site", fetch: api.fetch, resolve: async () => [] });
    const r = await cf.register({ host: "rotalog.com", zone: "rotalog.com" });
    expect(r.records[0]).toMatchObject({ type: "CNAME", name: "@" });
    expect(r.records[0].purpose).toMatch(/CNAME flattening|ALIAS/);
    await expect(cf.register({ host: "recusado.com", zone: "recusado.com" })).rejects.toThrow("hostname not allowed");
  });

  it("só liga com token, zona e alvo", () => {
    const base = { SITES_DOMAIN_PROVIDER: "cloudflare", CLOUDFLARE_SITES_API_TOKEN: "t", CLOUDFLARE_SITES_ZONE_ID: "z", NODE_ENV: "production" };
    expect(domainHostingFor(base)).toBeNull();
    expect(domainHostingFor({ ...base, SITES_CNAME_TARGET: "Clientes.Adremai.Site." })?.id).toBe("cloudflare");
    expect(domainHostingFor({ ...base, SITES_CNAME_TARGET: "x", CLOUDFLARE_SITES_API_TOKEN: "" })).toBeNull();
  });
});
