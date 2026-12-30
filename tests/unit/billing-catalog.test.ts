import { describe, expect, it } from "vitest";
import { FEATURE_AVAILABLE, monthlyEquivalent, PACKS, planFeatures, PLANS, priceOf } from "@/lib/billing/catalog";
import { paymentProvider, parseEvent, signWebhook, verifySignature } from "@/lib/billing/provider";

const SECRET = "s".repeat(40);

describe("catálogo de planos (ADR 0039)", () => {
  it("preços, créditos e limites batem com a decisão do fundador", () => {
    expect(PLANS.map((p) => [p.id, p.monthlyCents, p.annualCents, p.companies, p.credits])).toEqual([
      ["essencial", 9700, 93120, 1, 40], ["pro", 29700, 285120, 3, 150], ["max", 89700, 861120, 10, 500],
    ]);
    for (const p of PLANS) expect(priceOf(p, "anual")).toBe(Math.round(p.monthlyCents * 12 * 0.8));
    expect(monthlyEquivalent(PLANS[1])).toBe(23760);
    expect(PACKS.map((k) => [k.credits, k.cents])).toEqual([[25, 5900], [100, 19700], [300, 49700]]);
    expect(PLANS.filter((p) => p.highlight).map((p) => p.id)).toEqual(["pro"]);
  });

  it("os cards só mostram o que funciona (D35): nada de e-mail, domínio próprio, prioridade, Meta Ads ou mídia", () => {
    expect(FEATURE_AVAILABLE).toMatchObject({ emailEmpresa: false, dominioProprio: false, prioridade: false });
    const all = PLANS.flatMap(planFeatures).join(" | ");
    expect(all).not.toMatch(/e-mail|domínio próprio|prioridade|meta|anúncio|mídia|token|ia\b/i);
  });
});

describe("assinatura do webhook", () => {
  const raw = JSON.stringify({ id: "evt_1", type: "checkout.pago", checkoutRef: "mock_co_" + "a".repeat(32) });

  it("aceita a assinatura certa e recusa falsificada, adulterada, vencida e ausente", () => {
    const now = new Date();
    const sig = signWebhook(SECRET, raw, now);
    expect(verifySignature(SECRET, raw, sig, now)).toBe(true);
    expect(verifySignature("x".repeat(40), raw, sig, now)).toBe(false);
    expect(verifySignature(SECRET, raw.replace("evt_1", "evt_2"), sig, now)).toBe(false);
    expect(verifySignature(SECRET, raw, sig, new Date(now.getTime() + 10 * 60_000))).toBe(false);
    expect(verifySignature(SECRET, raw, null, now)).toBe(false);
    expect(verifySignature(SECRET, raw, "t=1,v1=zz", now)).toBe(false);
  });

  it("evento estranho é descartado", () => {
    expect(parseEvent("não é json")).toBeNull();
    expect(parseEvent(JSON.stringify({ id: "a b", type: "checkout.pago", checkoutRef: "x" }))).toBeNull();
    expect(parseEvent(JSON.stringify({ id: "e", type: "outra.coisa", checkoutRef: "x" }))).toBeNull();
    expect(parseEvent(raw)).toMatchObject({ id: "evt_1", type: "checkout.pago" });
  });

  it("a simulação nunca existe em produção e não há provedor real sem escolha", () => {
    expect(paymentProvider({ NODE_ENV: "production" })).toBeNull();
    expect(paymentProvider({ NODE_ENV: "production", BILLING_PROVIDER: "mock" })).toBeNull();
    expect(paymentProvider({ BILLING_PROVIDER: "stripe" })).toBeNull();
    expect(paymentProvider({ NODE_ENV: "development" })?.simulated).toBe(true);
  });
});
