import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Interval, PlanId } from "./catalog";

// Adaptador do provedor de pagamento (ADR 0039). O provedor ainda não foi escolhido (recomendação: Stripe, cartão e
// Pix); até lá só existe a simulação, que nunca cobra nada e é recusada em produção. Nenhum cartão passa pelo
// Adremai: o checkout é do provedor. O servidor nunca confia no conteúdo do webhook: confere a assinatura e depois
// pergunta ao provedor o estado real (reconciliação) antes de liberar acesso.

export type CheckoutInput = {
  orderId: string;
  kind: "assinatura" | "pacote" | "troca";
  amountCents: number;
  description: string;
  /** Assinatura nova: o provedor cria a cobrança recorrente. */
  recurring?: { plan: PlanId; interval: Interval };
  /** Troca: cobrança avulsa ligada à assinatura existente. */
  subscriptionRef?: string | null;
  returnUrl: string;
};

export type CheckoutState = { status: "pago" | "aberto" | "falhou"; amountCents: number; orderId: string; subscriptionRef: string | null };
export type SubscriptionState = { status: "ativa" | "em_atraso" | "encerrada"; periodStart: Date; periodEnd: Date; endedReason: "cancelamento" | "falta_de_pagamento" | null };

/** Eventos normalizados (cada adaptador traduz os do seu provedor). */
export type BillingEvent =
  | { id: string; type: "checkout.pago" | "checkout.falhou"; checkoutRef: string }
  | { id: string; type: "assinatura.renovada" | "assinatura.cobranca_falhou" | "assinatura.encerrada"; subscriptionRef: string }
  | { id: string; type: "reembolso.concluido"; checkoutRef: string };

export interface PaymentProvider {
  readonly id: string;
  readonly simulated: boolean;
  createCheckout(input: CheckoutInput): Promise<{ ref: string; url: string }>;
  getCheckout(ref: string): Promise<CheckoutState | null>;
  getSubscription(ref: string): Promise<SubscriptionState | null>;
  setCancelAtPeriodEnd(ref: string, cancel: boolean): Promise<void>;
  cancelNow(ref: string): Promise<void>;
  /** Troca que vale na próxima renovação (null = desfaz o agendamento). */
  scheduleChange(ref: string, change: { plan: PlanId; interval: Interval } | null): Promise<void>;
  refund(checkoutRef: string, amountCents: number): Promise<"reembolsado" | "pendente">;
  /** Corpo cru + cabeçalhos → evento, ou null se a assinatura não confere. */
  verifyWebhook(raw: string, headers: Headers, now?: Date): BillingEvent | null;
}

export class ProviderUnavailableError extends Error {
  constructor() {
    super("provedor_indisponivel");
  }
}

// --- Assinatura de webhook (HMAC-SHA256 sobre "timestamp.corpo", janela de 5 minutos) --------------------------------

const TOLERANCE_S = 300;

export function signWebhook(secret: string, raw: string, at = new Date()): string {
  const t = Math.floor(at.getTime() / 1000);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
}

export function verifySignature(secret: string, raw: string, header: string | null, now = new Date()): boolean {
  if (!secret || secret.length < 32 || !header || header.length > 500) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isInteger(t) || !v1 || !/^[0-9a-f]{64}$/.test(v1)) return false;
  if (Math.abs(now.getTime() / 1000 - t) > TOLERANCE_S) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"), "hex");
  const got = Buffer.from(v1, "hex");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

const EVENT_TYPES = new Set(["checkout.pago", "checkout.falhou", "assinatura.renovada", "assinatura.cobranca_falhou", "assinatura.encerrada", "reembolso.concluido"]);

export function parseEvent(raw: string): BillingEvent | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const e = v as Record<string, unknown>;
  if (typeof e.id !== "string" || !/^[A-Za-z0-9_.:-]{1,200}$/.test(e.id) || typeof e.type !== "string" || !EVENT_TYPES.has(e.type)) return null;
  const ref = (k: string) => (typeof e[k] === "string" && /^[A-Za-z0-9_.:-]{1,200}$/.test(e[k] as string) ? (e[k] as string) : null);
  if (e.type.startsWith("assinatura.")) {
    const s = ref("subscriptionRef");
    return s ? ({ id: e.id, type: e.type, subscriptionRef: s } as BillingEvent) : null;
  }
  const c = ref("checkoutRef");
  return c ? ({ id: e.id, type: e.type, checkoutRef: c } as BillingEvent) : null;
}

// --- Simulação (desenvolvimento e testes) ----------------------------------------------------------------------------

type MockCheckout = CheckoutState & { kind: CheckoutInput["kind"]; recurring?: CheckoutInput["recurring"]; refunded: boolean };
type MockSub = SubscriptionState & { cancelAtPeriodEnd: boolean; scheduled: { plan: PlanId; interval: Interval } | null; plan: PlanId; interval: Interval };
type MockStore = { checkouts: Map<string, MockCheckout>; subs: Map<string, MockSub>; failNext: boolean };

// Estado no processo (globalThis sobrevive ao recarregamento do `next dev`). Só simulação: some ao reiniciar.
const g = globalThis as unknown as { __adremaiMockPay?: MockStore };
const store = (): MockStore => (g.__adremaiMockPay ??= { checkouts: new Map(), subs: new Map(), failNext: false });

const addInterval = (d: Date, i: Interval) => {
  const x = new Date(d);
  if (i === "anual") x.setUTCFullYear(x.getUTCFullYear() + 1);
  else x.setUTCMonth(x.getUTCMonth() + 1);
  return x;
};

export class MockPaymentProvider implements PaymentProvider {
  readonly id = "mock";
  readonly simulated = true;
  constructor(private readonly secret: string, private readonly origin: string) {}

  async createCheckout(input: CheckoutInput) {
    if (store().failNext) { store().failNext = false; throw new ProviderUnavailableError(); }
    const ref = `mock_co_${randomUUID().replaceAll("-", "")}`;
    store().checkouts.set(ref, { status: "aberto", amountCents: input.amountCents, orderId: input.orderId, subscriptionRef: input.subscriptionRef ?? null,
      kind: input.kind, recurring: input.recurring, refunded: false });
    return { ref, url: `${this.origin}/planos/pagamento-teste?ref=${encodeURIComponent(ref)}` };
  }
  async getCheckout(ref: string) {
    const c = store().checkouts.get(ref);
    return c ? { status: c.status, amountCents: c.amountCents, orderId: c.orderId, subscriptionRef: c.subscriptionRef } : null;
  }
  async getSubscription(ref: string) {
    const s = store().subs.get(ref);
    return s ? { status: s.status, periodStart: s.periodStart, periodEnd: s.periodEnd, endedReason: s.endedReason } : null;
  }
  async setCancelAtPeriodEnd(ref: string, cancel: boolean) {
    const s = this.sub(ref);
    s.cancelAtPeriodEnd = cancel;
    if (cancel) s.scheduled = null;
  }
  async cancelNow(ref: string) {
    const s = this.sub(ref);
    s.status = "encerrada";
    s.endedReason = "cancelamento";
  }
  async scheduleChange(ref: string, change: { plan: PlanId; interval: Interval } | null) {
    this.sub(ref).scheduled = change;
  }
  async refund(checkoutRef: string) {
    const c = store().checkouts.get(checkoutRef);
    if (!c || c.status !== "pago") throw new Error("reembolso_sem_pagamento");
    c.refunded = true;
    return "reembolsado" as const;
  }
  verifyWebhook(raw: string, headers: Headers, now = new Date()) {
    return verifySignature(this.secret, raw, headers.get("x-adremai-signature"), now) ? parseEvent(raw) : null;
  }

  private sub(ref: string) {
    const s = store().subs.get(ref);
    if (!s) throw new Error("assinatura_inexistente_no_provedor");
    return s;
  }

  // --- Só da simulação: o que o provedor real faria sozinho, devolvido como evento assinado ---

  /** "Pagar" um checkout (aprovado ou recusado). */
  simulatePayment(ref: string, approve: boolean): { raw: string; signature: string } {
    const c = store().checkouts.get(ref);
    if (!c) throw new Error("checkout_inexistente");
    if (c.status === "aberto") {
      c.status = approve ? "pago" : "falhou";
      if (approve && c.kind === "assinatura" && c.recurring) {
        const subRef = `mock_sub_${randomUUID().replaceAll("-", "")}`;
        const now = new Date();
        store().subs.set(subRef, { status: "ativa", periodStart: now, periodEnd: addInterval(now, c.recurring.interval), endedReason: null,
          cancelAtPeriodEnd: false, scheduled: null, plan: c.recurring.plan, interval: c.recurring.interval });
        c.subscriptionRef = subRef;
      }
    }
    return this.event({ id: `mock_ev_${randomUUID()}`, type: c.status === "pago" ? "checkout.pago" : "checkout.falhou", checkoutRef: ref });
  }

  /** Fim do período: renova (aplicando a troca agendada), cobra com falha ou encerra se cancelada. */
  simulatePeriodEnd(subRef: string, opts: { paymentFails?: boolean } = {}): { raw: string; signature: string } {
    const s = this.sub(subRef);
    if (s.cancelAtPeriodEnd) {
      s.status = "encerrada";
      s.endedReason = "cancelamento";
      return this.event({ id: `mock_ev_${randomUUID()}`, type: "assinatura.encerrada", subscriptionRef: subRef });
    }
    if (opts.paymentFails) {
      s.status = "em_atraso";
      return this.event({ id: `mock_ev_${randomUUID()}`, type: "assinatura.cobranca_falhou", subscriptionRef: subRef });
    }
    if (s.scheduled) { s.plan = s.scheduled.plan; s.interval = s.scheduled.interval; s.scheduled = null; }
    s.status = "ativa";
    s.periodStart = s.periodEnd;
    s.periodEnd = addInterval(s.periodStart, s.interval);
    return this.event({ id: `mock_ev_${randomUUID()}`, type: "assinatura.renovada", subscriptionRef: subRef });
  }

  /** Provedor desistiu de cobrar depois das novas tentativas. */
  simulateGiveUp(subRef: string): { raw: string; signature: string } {
    const s = this.sub(subRef);
    s.status = "encerrada";
    s.endedReason = "falta_de_pagamento";
    return this.event({ id: `mock_ev_${randomUUID()}`, type: "assinatura.encerrada", subscriptionRef: subRef });
  }

  simulateUnavailableOnce() {
    store().failNext = true;
  }

  private event(e: BillingEvent) {
    const raw = JSON.stringify(e);
    return { raw, signature: signWebhook(this.secret, raw) };
  }
}

/** Limpa a simulação (testes). */
export function resetMockProvider() {
  g.__adremaiMockPay = { checkouts: new Map(), subs: new Map(), failNext: false };
}

// --- Escolha do provedor ---------------------------------------------------------------------------------------------

/**
 * Provedor configurado no servidor. Sem provedor real escolhido, só a simulação existe, e ela é recusada em produção
 * (NODE_ENV=production) para nunca parecer cobrança de verdade. Sem segredo de webhook (32+), nada funciona.
 */
export function paymentProvider(env: Record<string, string | undefined> = process.env): PaymentProvider | null {
  const id = env.BILLING_PROVIDER ?? "mock";
  if (id === "mock") {
    if (env.NODE_ENV === "production") return null;
    // Simulação sem segredo configurado: um segredo aleatório por processo (nada sai daqui; o webhook simulado é local).
    const gs = globalThis as unknown as { __adremaiMockSecret?: string };
    const secret = env.BILLING_WEBHOOK_SECRET && env.BILLING_WEBHOOK_SECRET.length >= 32
      ? env.BILLING_WEBHOOK_SECRET : (gs.__adremaiMockSecret ??= randomUUID() + randomUUID());
    return new MockPaymentProvider(secret, env.APP_ORIGIN ?? "http://localhost:3000");
  }
  // Provedor real: adaptador a escrever quando o fundador escolher (exige BILLING_WEBHOOK_SECRET com 32+ caracteres).
  return null;
}
