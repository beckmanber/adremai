import { describe, expect, it } from "vitest";
import { clientAddress } from "@/lib/privacy/access-log";

// R17: IP só de cabeçalho que a hospedagem sobrescreve; nada de IP escolhido pelo cliente.
describe("clientAddress", () => {
  const h = (o: Record<string, string>) => new Headers(o);

  it("na Vercel usa x-real-ip (sobrescrito por ela) e ignora porta sem cabeçalho configurado", () => {
    expect(clientAddress(h({ "x-real-ip": "203.0.113.5", "x-forwarded-port": "443" }), { VERCEL: "1" })).toEqual({ ip: "203.0.113.5", port: null });
    expect(clientAddress(h({ "x-vercel-forwarded-for": "2001:db8::7, 10.0.0.1" }), { VERCEL: "1" })).toEqual({ ip: "2001:db8::7", port: null });
  });

  it("fora de hospedagem conhecida e sem cabeçalho confiável configurado, não registra (cabeçalho do cliente não vale)", () => {
    expect(clientAddress(h({ "x-forwarded-for": "198.51.100.9", "x-real-ip": "198.51.100.9" }), {})).toBeNull();
  });

  it("cabeçalho confiável e porta de origem configurados por proxy próprio", () => {
    const env = { ACCESS_LOG_TRUSTED_IP_HEADER: "CF-Connecting-IP", ACCESS_LOG_PORT_HEADER: "x-client-port" };
    expect(clientAddress(h({ "cf-connecting-ip": "192.0.2.4", "x-client-port": "51515" }), env)).toEqual({ ip: "192.0.2.4", port: 51515 });
    expect(clientAddress(h({ "cf-connecting-ip": "192.0.2.4", "x-client-port": "99999" }), env)).toEqual({ ip: "192.0.2.4", port: null });
    expect(clientAddress(h({ "cf-connecting-ip": "192.0.2.4", "x-client-port": "1a" }), env)).toEqual({ ip: "192.0.2.4", port: null });
  });

  it("valor que não é IP é descartado", () => {
    expect(clientAddress(h({ "x-real-ip": "<script>" }), { VERCEL: "1" })).toBeNull();
    expect(clientAddress(h({ "x-real-ip": "" }), { VERCEL: "1" })).toBeNull();
    expect(clientAddress(h({}), { VERCEL: "1" })).toBeNull();
  });
});

describe("recordAccess", () => {
  it("falha ao montar a conexão ou ao gravar não derruba a requisição", async () => {
    const { recordAccess } = await import("@/lib/privacy/access-log");
    const addr = { ip: "192.0.2.1", port: null };
    await expect(recordAccess(() => { throw new Error("DATABASE_CA_CERT ausente"); }, "u", addr)).resolves.toBeUndefined();
    const failing = { query: async () => { throw new Error("conexão caiu"); } } as unknown as import("pg").Pool;
    await expect(recordAccess(() => failing, "u", addr)).resolves.toBeUndefined();
  });
});
