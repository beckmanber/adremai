import { describe, expect, it } from "vitest";
import { mailerFromEnv, ResendMailer, SimulatedMailer } from "@/lib/email/send";
import { touchActivity, resetActivityCache } from "@/lib/sites/activity";

const mail = { to: "pessoa@exemplo.com", subject: "s", html: "<p>h</p>", text: "t", idempotencyKey: "inatividade-1" };

describe("envio de e-mail da plataforma", () => {
  it("sem chave é simulado; com chave é real", () => {
    expect(mailerFromEnv({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBeInstanceOf(SimulatedMailer);
    expect(mailerFromEnv({ NODE_ENV: "test", RESEND_API_KEY: "re_x" } as NodeJS.ProcessEnv).simulated).toBe(false);
  });

  it("Resend: chave só no cabeçalho, idempotência pelo aviso; erro sem ecoar o destinatário; sem resposta = desconhecido", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const ok = new ResendMailer("re_segredo", "Adremai <ola@mail.adremai.com>", (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }) as unknown as typeof fetch);
    expect(await ok.send(mail)).toEqual({ ok: true, simulated: false, id: "em_1" });
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer re_segredo");
    expect(h["Idempotency-Key"]).toBe("inatividade-1");
    expect(String(calls[0].init.body)).not.toContain("re_segredo");

    const refused = new ResendMailer("k", "f", (async () => new Response(JSON.stringify({ name: "validation_error", message: "pessoa@exemplo.com inválido" }), { status: 422 })) as unknown as typeof fetch);
    const r = await refused.send(mail);
    expect(r).toEqual({ ok: false, simulated: false, unknown: false, error: "resend_422_validation_error" });
    expect(JSON.stringify(r)).not.toContain("pessoa@");

    const down = new ResendMailer("k", "f", (async () => new Response("", { status: 503 })) as unknown as typeof fetch);
    expect(await down.send(mail)).toMatchObject({ ok: false, unknown: true });
    const net = new ResendMailer("k", "f", (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch);
    expect(await net.send(mail)).toMatchObject({ ok: false, unknown: true, error: "falha_de_rede" });
    expect(await ok.send({ ...mail, to: "x <a@b.c>" })).toMatchObject({ ok: false, error: "destinatario_invalido" });
  });
});

describe("último uso", () => {
  it("vai ao banco no máximo a cada 5 minutos por pessoa; falha não derruba a requisição", async () => {
    resetActivityCache();
    let n = 0;
    const pool = () => ({ query: async () => { n++; return { rows: [] }; } }) as unknown as import("pg").Pool;
    await touchActivity(pool, "u1", 0);
    await touchActivity(pool, "u1", 60_000);
    await touchActivity(pool, "u2", 60_000);
    await touchActivity(pool, "u1", 5 * 60_000 + 1);
    expect(n).toBe(3);
    const failing = () => ({ query: async () => { throw new Error("caiu"); } }) as unknown as import("pg").Pool;
    await expect(touchActivity(failing, "u3", 0)).resolves.toBeUndefined();
    await expect(touchActivity(() => { throw new Error("sem CA"); }, "u4", 0)).resolves.toBeUndefined();
  });
});
