import type pg from "pg";
import { AppError } from "../app/errors";
import type { Actor } from "../auth/session";
import { escapeHtml } from "../email/html";
import { legalEntity } from "../legal/entity";
import { mailerFromEnv, type Mailer } from "../email/send";
import { callFn, withUserRls } from "../server/db";
import { brl, packOf, planOf, PLANS, type Interval, type PackId, type PlanId } from "./catalog";
import { paymentProvider, type BillingEvent, type PaymentProvider } from "./provider";

// Cobrança do Adremai (marco D, ADR 0039). O titular pede; as regras que não podem falhar abertas estão no banco
// (migração 048); o provedor é chamado pelo adaptador e só o que foi conferido nele vira acesso.

export type Deps = { provider?: PaymentProvider | null; mailer?: Mailer; origin?: string };

const providerOf = (d: Deps) => (d.provider === undefined ? paymentProvider() : d.provider);
const originOf = (d: Deps) => d.origin ?? process.env.APP_ORIGIN ?? "http://localhost:3000";

function requireProvider(d: Deps): PaymentProvider {
  const p = providerOf(d);
  if (!p) throw new AppError(503, "cobranca_indisponivel", "A contratação ainda não está aberta. Nada foi cobrado.");
  return p;
}

/** Conta de cobrança = o espaço do qual a pessoa é titular. */
export async function billingTenant(pool: pg.Pool, actor: Actor): Promise<string | null> {
  const { rows } = await pool.query("select tenant_id from public.memberships where user_id = $1 and role = 'owner' order by created_at limit 1", [actor.userId]);
  return rows[0]?.tenant_id ?? null;
}

async function ownerTenant(pool: pg.Pool, actor: Actor): Promise<string> {
  const t = await billingTenant(pool, actor);
  if (!t) throw new AppError(409, "sem_empresa", "Crie sua primeira empresa antes de escolher um plano.");
  return t;
}

export type BillingState = {
  available: boolean;
  simulated: boolean;
  subscription: null | {
    plan: PlanId; interval: Interval; status: "ativa" | "em_atraso"; periodEnd: string; cancelAtPeriodEnd: boolean;
    pending: { plan: PlanId; interval: Interval } | null; syncing: boolean; pastDueSince: string | null;
  };
  credits: { plano: number; avulsos: number; total: number; monthly: number | null };
  packs: { credits: number; left: number; expiresAt: string; source: "pacote" | "concessao" }[];
  history: { at: string; action: string; company: string | null; credits: number; status: string }[];
  orders: { id: string; kind: string; label: string; amountCents: number; status: string; paidAt: string | null; withdrawable: boolean }[];
  companies: { id: string; name: string }[];
  limit: number;
};

const ACTION_LABEL: Record<string, string> = { tweet: "Tweet sobre a empresa", tarefa: "Tarefa", rotina: "Rotina" };

/** Estado da cobrança para a tela (leitura sob RLS do titular). */
export async function loadBilling(pool: pg.Pool, actor: Actor, deps: Deps = {}): Promise<BillingState> {
  const provider = providerOf(deps);
  const tenantId = await billingTenant(pool, actor);
  const empty: BillingState = { available: !!provider, simulated: !!provider?.simulated, subscription: null,
    credits: { plano: 0, avulsos: 0, total: 0, monthly: null }, packs: [], history: [], orders: [], companies: [], limit: 1 };
  if (!tenantId) return empty;
  // Créditos do mês e assinatura vencida são acertados na leitura (sem rotina agendada).
  const balance = await callFn<{ plano: number; avulsos: number; total: number }>(pool, "credit_balance", [tenantId]);
  await retryProviderSync(pool, tenantId, deps).catch(() => {});
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows: [s] } = await c.query(`select plan_id, billing_interval, status, current_period_end, cancel_at_period_end, pending_plan_id, pending_interval,
      provider_sync, past_due_since from public.subscriptions where tenant_id = $1 and status <> 'encerrada'`, [tenantId]);
    const { rows: lots } = await c.query(`select source, amount, used, expires_at from public.credit_lots where tenant_id = $1 and source <> 'plano'
      and starts_at <= now() and expires_at > now() and used < amount order by expires_at`, [tenantId]);
    const { rows: hist } = await c.query(`select h.created_at, h.action, h.amount, h.status,
        (select coalesce((select d.value from public.decision_records d where d.company_id = co.id and d.topic = 'nome' and d.status = 'vigente' limit 1), co.working_name)
           from public.companies co where co.id = h.company_id) as company
      from public.credit_holds h where h.tenant_id = $1 order by h.created_at desc limit 40`, [tenantId]);
    const { rows: orders } = await c.query(`select id, kind, plan_id, billing_interval, prev_interval, pack_id, amount_cents, status, paid_at from public.billing_orders
      where tenant_id = $1 and status <> 'aberta' and status <> 'expirada' order by created_at desc limit 12`, [tenantId]);
    const { rows: companies } = await c.query(`select c.id, coalesce((select d.value from public.decision_records d where d.company_id = c.id and d.topic = 'nome'
        and d.status = 'vigente' limit 1), c.working_name) as name
      from public.companies c where c.tenant_id = $1 and c.archived_at is null and c.data_class = 'real' order by c.created_at`, [tenantId]);
    const plan = s ? planOf(s.plan_id) : null;
    const week = Date.now() - 7 * 86400_000;
    return {
      ...empty,
      subscription: s && plan ? {
        plan: plan.id, interval: s.billing_interval, status: s.status, periodEnd: new Date(s.current_period_end).toISOString(),
        cancelAtPeriodEnd: s.cancel_at_period_end,
        pending: s.pending_plan_id ? { plan: s.pending_plan_id, interval: s.pending_interval } : null,
        syncing: s.provider_sync !== null, pastDueSince: s.past_due_since ? new Date(s.past_due_since).toISOString() : null,
      } : null,
      credits: { ...balance, monthly: plan?.credits ?? null },
      packs: lots.map((l) => ({ credits: l.amount, left: l.amount - l.used, expiresAt: new Date(l.expires_at).toISOString(), source: l.source })),
      history: hist.map((h) => ({ at: new Date(h.created_at).toISOString(), action: ACTION_LABEL[h.action] ?? h.action, company: h.company, credits: h.amount, status: h.status })),
      orders: orders.map((o) => ({ id: o.id, kind: o.kind, amountCents: o.amount_cents, status: o.status,
        label: o.kind === "pacote" ? `Pacote de ${packOf(o.pack_id)?.credits ?? "?"} créditos`
          : `${o.kind === "troca" ? "Troca para o " : "Plano "}${planOf(o.plan_id)?.name ?? o.plan_id} ${o.billing_interval === "anual" ? "anual" : "mensal"}`,
        paidAt: o.paid_at ? new Date(o.paid_at).toISOString() : null,
        // Troca de mensal para anual não tem desistência própria pelo painel (o banco recusa); fala com o suporte.
        withdrawable: o.status === "paga" && !!o.paid_at && new Date(o.paid_at).getTime() > week && !(o.kind === "troca" && o.prev_interval !== o.billing_interval) })),
      companies,
      limit: plan?.companies ?? 1,
    };
  });
}

// --- Contratar, comprar, trocar --------------------------------------------------------------------------------------

export type CheckoutRequest = { kind: "assinatura"; plan: PlanId; interval: Interval } | { kind: "pacote"; pack: PackId } | { kind: "troca"; plan: PlanId; interval: Interval };

/** Abre o pedido no banco e o checkout no provedor; devolve para onde mandar a pessoa. */
export async function startCheckout(pool: pg.Pool, actor: Actor, req: CheckoutRequest, deps: Deps = {}): Promise<{ url: string; orderId: string }> {
  const provider = requireProvider(deps);
  // Venda real exige o fornecedor identificado (Decreto 7.962/2013, art. 2º; R15). A simulação não cobra nada.
  if (!provider.simulated && !legalEntity().salesReady) {
    throw new AppError(503, "cobranca_indisponivel", "A contratação ainda não está aberta. Nada foi cobrado.");
  }
  const tenantId = await ownerTenant(pool, actor);
  const o = await callFn<{ order_id: string; amount_cents: number }>(pool, "billing_open_order", [actor.userId, tenantId, req.kind,
    req.kind === "pacote" ? null : req.plan, req.kind === "pacote" ? null : req.interval, req.kind === "pacote" ? req.pack : null, provider.id]);
  const { rows: [sub] } = await pool.query("select provider_subscription_id from public.subscriptions where tenant_id = $1 and status <> 'encerrada'", [tenantId]);
  const description = req.kind === "pacote" ? `${packOf(req.pack)?.credits} créditos do Adremai`
    : `Adremai ${planOf(req.plan)?.name} ${req.interval === "anual" ? "anual" : "mensal"}${req.kind === "troca" ? " (troca, valor proporcional)" : ""}`;
  let co: { ref: string; url: string };
  try {
    co = await provider.createCheckout({ orderId: o.order_id, kind: req.kind, amountCents: o.amount_cents, description,
      recurring: req.kind === "assinatura" ? { plan: req.plan, interval: req.interval } : undefined,
      subscriptionRef: sub?.provider_subscription_id ?? null, returnUrl: `${originOf(deps)}/planos?pedido=${o.order_id}` });
  } catch {
    await callFn(pool, "billing_mark_order_failed", [o.order_id, provider.id]);
    throw new AppError(503, "provedor_indisponivel", "Não conseguimos abrir o pagamento agora. Nada foi cobrado; tente de novo em instantes.");
  }
  await callFn(pool, "billing_set_order_ref", [tenantId, o.order_id, co.ref]);
  return { url: co.url, orderId: o.order_id };
}

/** Trocar de plano: maior → checkout do valor proporcional (imediato); menor → agenda para o próximo ciclo. */
export async function changePlan(pool: pg.Pool, actor: Actor, input: { plan: PlanId; interval: Interval; keep?: string[] }, deps: Deps = {}) {
  const tenantId = await ownerTenant(pool, actor);
  const { rows: [s] } = await pool.query("select plan_id, billing_interval from public.subscriptions where tenant_id = $1 and status = 'ativa'", [tenantId]);
  if (!s) return { checkout: await startCheckout(pool, actor, { kind: "assinatura", plan: input.plan, interval: input.interval }, deps) };
  const cur = planOf(s.plan_id)!;
  const next = planOf(input.plan);
  if (!next) throw new AppError(400, "plano_invalido", "Plano inválido.");
  const upgrade = (next.rank > cur.rank && input.interval === s.billing_interval) || (next.rank >= cur.rank && s.billing_interval === "mensal" && input.interval === "anual");
  if (upgrade) return { checkout: await startCheckout(pool, actor, { kind: "troca", plan: input.plan, interval: input.interval }, deps) };
  const provider = requireProvider(deps);
  const r = await callFn<{ vale_em: string; provider_subscription_id: string | null }>(pool, "billing_schedule_change",
    [actor.userId, tenantId, input.plan, input.interval, input.keep ?? null]);
  await syncProvider(pool, tenantId, "trocar", () => r.provider_subscription_id ? provider.scheduleChange(r.provider_subscription_id, { plan: input.plan, interval: input.interval }) : Promise.resolve());
  return { scheduled: { plan: input.plan, interval: input.interval, at: r.vale_em } };
}

export async function clearPendingChange(pool: pg.Pool, actor: Actor, deps: Deps = {}) {
  const provider = requireProvider(deps);
  const tenantId = await ownerTenant(pool, actor);
  const r = await callFn<{ provider_subscription_id: string | null }>(pool, "billing_clear_pending_change", [actor.userId, tenantId]);
  await syncProvider(pool, tenantId, "trocar", () => r.provider_subscription_id ? provider.scheduleChange(r.provider_subscription_id, null) : Promise.resolve());
  return { cleared: true };
}

// --- Cancelar, retomar, desistir -------------------------------------------------------------------------------------

/** Cancelamento: vale na hora (não renova) e o acesso segue até o fim do período. Comprovante por e-mail. */
export async function cancelSubscription(pool: pg.Pool, actor: Actor, keep: string[] | null, deps: Deps = {}) {
  const provider = requireProvider(deps);
  const tenantId = await ownerTenant(pool, actor);
  const r = await callFn<{ vale_em: string; provider_subscription_id: string | null }>(pool, "billing_cancel", [actor.userId, tenantId, keep]);
  await syncProvider(pool, tenantId, "cancelar", () => r.provider_subscription_id ? provider.setCancelAtPeriodEnd(r.provider_subscription_id, true) : Promise.resolve());
  const until = new Date(r.vale_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  await receipt(actor, deps, `cancelamento:${tenantId}:${r.vale_em}`, "Cancelamento da sua assinatura do Adremai",
    `Recebemos o seu pedido de cancelamento. A assinatura não será renovada e nada mais será cobrado. O acesso do plano vale até ${until}; depois disso, sua conta volta às regras do plano gratuito e os documentos continuam legíveis.`);
  return { until: r.vale_em };
}

export async function resumeSubscription(pool: pg.Pool, actor: Actor, deps: Deps = {}) {
  const provider = requireProvider(deps);
  const tenantId = await ownerTenant(pool, actor);
  const r = await callFn<{ provider_subscription_id: string | null }>(pool, "billing_resume", [actor.userId, tenantId]);
  await syncProvider(pool, tenantId, "retomar", () => r.provider_subscription_id ? provider.setCancelAtPeriodEnd(r.provider_subscription_id, false) : Promise.resolve());
  return { resumed: true };
}

/** Direito de arrependimento: até 7 dias depois do pagamento, devolução integral pelo mesmo painel. */
export async function withdrawOrder(pool: pg.Pool, actor: Actor, orderId: string, keep: string[] | null, deps: Deps = {}) {
  const provider = requireProvider(deps);
  const tenantId = await ownerTenant(pool, actor);
  const r = await callFn<{ reembolsos: { order_id: string; provider_ref: string | null; amount_cents: number }[]; provider_subscription_id: string | null; encerrou: boolean }>(
    pool, "billing_withdraw", [actor.userId, tenantId, orderId, keep]);
  if (r.encerrou && r.provider_subscription_id) await syncProvider(pool, tenantId, "cancelar", () => provider.cancelNow(r.provider_subscription_id!));
  if (!r.encerrou && r.provider_subscription_id) await syncProvider(pool, tenantId, "trocar", () => Promise.resolve());
  let total = 0;
  for (const x of r.reembolsos) {
    total += x.amount_cents;
    if (!x.provider_ref) continue;
    // Reembolso que o provedor não confirmou fica "pedido" e aparece para a operação; nunca mostramos devolvido sem confirmação.
    const st = await provider.refund(x.provider_ref, x.amount_cents).catch(() => "pendente" as const);
    if (st === "reembolsado") await callFn(pool, "billing_mark_refunded", [x.order_id, provider.id]);
  }
  await receipt(actor, deps, `arrependimento:${orderId}`, "Desistência da compra no Adremai",
    `Recebemos o seu pedido de desistência. A devolução de ${brl(total)} foi pedida ao meio de pagamento usado na compra; o prazo para aparecer depende dele.${r.encerrou ? " A assinatura foi encerrada agora e sua conta voltou ao plano gratuito." : ""}`);
  return { refundCents: total, ended: r.encerrou };
}

/** Exclusão de conta (R16): cancela já no provedor e encerra antes do pedido de exclusão (o banco recusa com assinatura viva). */
export async function endForErasure(pool: pg.Pool, actor: Actor, deps: Deps = {}) {
  const { rows } = await pool.query(`select s.tenant_id, s.provider_subscription_id from public.subscriptions s
    join public.memberships m on m.tenant_id = s.tenant_id and m.user_id = $1 and m.role = 'owner' where s.status <> 'encerrada'`, [actor.userId]);
  if (!rows.length) return;
  const provider = requireProvider(deps);
  for (const r of rows) {
    if (r.provider_subscription_id) await provider.cancelNow(r.provider_subscription_id);
    await callFn(pool, "billing_end_for_erasure", [actor.userId, r.tenant_id]);
  }
}

async function receipt(actor: Actor, deps: Deps, key: string, subject: string, text: string) {
  if (!actor.email) return;
  const mailer = deps.mailer ?? mailerFromEnv();
  await mailer.send({ to: actor.email, subject, idempotencyKey: key.slice(0, 200), text,
    html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#121310">${escapeHtml(text)}</p>` }).catch(() => null);
}

// --- Sincronização com o provedor (o pedido vale no banco na hora; o provedor é confirmado depois) --------------------

async function syncProvider(pool: pg.Pool, tenantId: string, kind: "cancelar" | "retomar" | "trocar", call: () => Promise<void>) {
  try {
    await call();
    await callFn(pool, "billing_provider_synced", [tenantId, kind]);
  } catch {
    // Fica pendente (a tela mostra "confirmando com o meio de pagamento") e é repetido na próxima leitura.
  }
}

async function retryProviderSync(pool: pg.Pool, tenantId: string, deps: Deps) {
  const provider = providerOf(deps);
  if (!provider) return;
  const { rows: [s] } = await pool.query(`select provider_sync, provider_subscription_id, cancel_at_period_end, pending_plan_id, pending_interval, status
    from public.subscriptions where tenant_id = $1 and provider_sync is not null order by created_at desc limit 1`, [tenantId]);
  if (!s || !s.provider_subscription_id) return;
  const ref = s.provider_subscription_id as string;
  if (s.provider_sync === "cancelar") await syncProvider(pool, tenantId, "cancelar", () => (s.status === "encerrada" ? provider.cancelNow(ref) : provider.setCancelAtPeriodEnd(ref, true)));
  if (s.provider_sync === "retomar") await syncProvider(pool, tenantId, "retomar", () => provider.setCancelAtPeriodEnd(ref, false));
  if (s.provider_sync === "trocar") await syncProvider(pool, tenantId, "trocar", () => provider.scheduleChange(ref, s.pending_plan_id ? { plan: s.pending_plan_id, interval: s.pending_interval } : null));
}

// --- Webhook ---------------------------------------------------------------------------------------------------------

export type WebhookResult = { status: number; result: string };

/**
 * Evento do provedor: assinatura conferida → registrado uma vez → estado REAL pedido ao provedor → aplicado no banco.
 * O conteúdo do evento nunca concede acesso por si só (valor, plano e status vêm da reconciliação).
 */
export async function processWebhook(pool: pg.Pool, raw: string, headers: Headers, deps: Deps = {}): Promise<WebhookResult> {
  const provider = providerOf(deps);
  if (!provider) return { status: 503, result: "provedor_indisponivel" };
  const ev = provider.verifyWebhook(raw, headers);
  if (!ev) return { status: 400, result: "assinatura_invalida" };
  const fresh = await callFn<boolean>(pool, "billing_event_begin", [provider.id, ev.id, ev.type]);
  if (!fresh) return { status: 200, result: "ja_processado" };
  const result = await applyEvent(pool, provider, ev);
  await callFn(pool, "billing_event_done", [provider.id, ev.id, result]);
  return { status: 200, result };
}

async function applyEvent(pool: pg.Pool, provider: PaymentProvider, ev: BillingEvent): Promise<string> {
  if ("checkoutRef" in ev) {
    const { rows: [o] } = await pool.query("select id, status from public.billing_orders where provider = $1 and provider_ref = $2", [provider.id, ev.checkoutRef]);
    if (!o) return "pedido_desconhecido";
    const c = await provider.getCheckout(ev.checkoutRef);
    if (!c || c.orderId !== o.id) return "nao_confirmado";
    if (ev.type === "reembolso.concluido") {
      await callFn(pool, "billing_mark_refunded", [o.id, provider.id]);
      return "reembolso_registrado";
    }
    if (ev.type === "checkout.falhou") {
      if (c.status !== "falhou") return "nao_confirmado";
      await callFn(pool, "billing_mark_order_failed", [o.id, provider.id]);
      return "pedido_falhou";
    }
    if (c.status !== "pago") return "nao_confirmado";
    const r = await callFn<{ status: string }>(pool, "billing_mark_order_paid", [o.id, provider.id, c.amountCents, c.subscriptionRef]);
    if (r.status === "duplicado") {
      // Pagou algo que não tem mais efeito (ex.: duas abas): devolve na hora.
      if (c.subscriptionRef) await provider.cancelNow(c.subscriptionRef).catch(() => {});
      const st = await provider.refund(ev.checkoutRef, c.amountCents).catch(() => "pendente" as const);
      if (st === "reembolsado") await callFn(pool, "billing_mark_refunded", [o.id, provider.id]);
      return "duplicado_reembolsado";
    }
    return r.status === "repetido" ? "ja_aplicado" : "pago";
  }
  const s = await provider.getSubscription(ev.subscriptionRef);
  if (!s) return "nao_confirmado";
  if (ev.type === "assinatura.renovada") {
    if (s.status !== "ativa") return "nao_confirmado";
    await callFn(pool, "billing_record_renewal", [provider.id, ev.subscriptionRef, s.periodStart, s.periodEnd]);
    return "renovada";
  }
  if (ev.type === "assinatura.cobranca_falhou") {
    if (s.status !== "em_atraso") return "nao_confirmado";
    await callFn(pool, "billing_record_payment_failed", [provider.id, ev.subscriptionRef]);
    return "em_atraso";
  }
  if (s.status !== "encerrada") return "nao_confirmado";
  await callFn(pool, "billing_record_subscription_ended", [provider.id, ev.subscriptionRef, s.endedReason ?? "cancelamento"]);
  return "encerrada";
}

// --- Créditos (para executores: tarefas, tweets, rotinas) ------------------------------------------------------------

export type Reservation = { holdId: string | null; status: "reservada" | "repetida" | "isento" };

export async function reserveCredits(pool: pg.Pool | pg.PoolClient, r: { tenantId: string; companyId: string | null; action: "tweet" | "tarefa" | "rotina";
  amount: number; key: string; ref?: string | null; autonomous: boolean }): Promise<Reservation> {
  const out = await callFn<{ status: Reservation["status"]; hold_id: string | null }>(pool, "credit_reserve",
    [r.tenantId, r.companyId, r.action, r.amount, r.key, r.ref ?? null, r.autonomous]);
  return { holdId: out.hold_id, status: out.status };
}

export const settleCredits = (pool: pg.Pool | pg.PoolClient, tenantId: string, holdId: string) => callFn<string>(pool, "credit_settle", [tenantId, holdId]);
export const releaseCredits = (pool: pg.Pool | pg.PoolClient, tenantId: string, holdId: string, reason: string) =>
  callFn<string>(pool, "credit_release", [tenantId, holdId, reason]);

/** Saldo para conferir antes de pedir (a garantia continua sendo a reserva no banco). */
export const creditBalance = (pool: pg.Pool, tenantId: string) => callFn<{ plano: number; avulsos: number; total: number }>(pool, "credit_balance", [tenantId]);

export const PLAN_IDS = PLANS.map((p) => p.id);
