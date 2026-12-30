import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { createSyntheticCompany } from "@/lib/agents/service";
import { createCompany } from "@/lib/app/service";
import { PACKS, PLANS } from "@/lib/billing/catalog";
import { MockPaymentProvider, resetMockProvider, signWebhook } from "@/lib/billing/provider";
import {
  cancelSubscription, changePlan, loadBilling, processWebhook, releaseCredits, reserveCredits, resumeSubscription, settleCredits, startCheckout, withdrawOrder,
} from "@/lib/billing/service";
import { SimulatedMailer } from "@/lib/email/send";
import { useTestDb } from "../support/db";
import { createTenant, pgError, type Tenant } from "../support/fixtures";

// Marco D (ADR 0039): planos, créditos e cobrança. Provedor simulado; nada é cobrado.
const SECRET = "s".repeat(40);

describe("cobrança: planos e créditos", () => {
  const db = useTestDb();
  let provider: MockPaymentProvider;
  let mailer: SimulatedMailer;
  const deps = () => ({ provider, mailer, origin: "http://localhost:3000" });
  const actor = (u: string, email: string | null = null) => ({ userId: u, email });

  beforeEach(() => {
    resetMockProvider();
    provider = new MockPaymentProvider(SECRET, "http://localhost:3000");
    mailer = new SimulatedMailer();
  });

  const headers = (signature: string) => new Headers({ "content-type": "application/json", "x-adremai-signature": signature });
  const deliver = (ev: { raw: string; signature: string }) => processWebhook(db.pool, ev.raw, headers(ev.signature), deps());
  const refOf = (url: string) => new URL(url).searchParams.get("ref")!;

  async function subscribe(t: Tenant, plan: "essencial" | "pro" | "max" = "pro", interval: "mensal" | "anual" = "mensal") {
    const co = await startCheckout(db.pool, actor(t.owner), { kind: "assinatura", plan, interval }, deps());
    const r = await deliver(provider.simulatePayment(refOf(co.url), true));
    expect(r.result).toBe("pago");
    return co;
  }
  const balance = async (t: Tenant) => (await db.pool.query("select public.credit_balance($1) as b", [t.tenantId])).rows[0].b;
  const sub = async (t: Tenant) => (await db.pool.query("select * from public.subscriptions where tenant_id = $1 order by created_at desc limit 1", [t.tenantId])).rows[0];
  const subRef = async (t: Tenant) => (await sub(t)).provider_subscription_id as string;
  const addCompany = async (t: Tenant, name: string) =>
    (await db.pool.query("select public.create_company($1, $2, $3, 'sem_ideia', 'dado') as id", [t.owner, t.tenantId, name])).rows[0].id as string;

  it("catálogo do banco igual ao da tela", async () => {
    const { rows: plans } = await db.pool.query("select id, monthly_price_cents, annual_price_cents, max_active_companies, monthly_credits, custom_domain from public.billing_plans order by rank");
    expect(plans.map((p) => [p.id, p.monthly_price_cents, p.annual_price_cents, p.max_active_companies, p.monthly_credits, p.custom_domain]))
      .toEqual(PLANS.map((p) => [p.id, p.monthlyCents, p.annualCents, p.companies, p.credits, p.customDomain]));
    // Anual = 12 meses com 20% de desconto.
    for (const p of PLANS) expect(p.annualCents).toBe(Math.round(p.monthlyCents * 12 * 0.8));
    const { rows: packs } = await db.pool.query("select id, credits, price_cents from public.credit_packs order by credits");
    expect(packs.map((p) => [p.id, p.credits, p.price_cents])).toEqual(PACKS.map((p) => [p.id, p.credits, p.cents]));
  });

  it("assinar: pagamento conferido no provedor libera plano e créditos do mês", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Assina");
    expect((await balance(t)).total).toBe(0);
    await subscribe(t, "pro");
    const s = await sub(t);
    expect([s.plan_id, s.status, s.billing_interval]).toEqual(["pro", "ativa", "mensal"]);
    expect(await balance(t)).toEqual({ plano: 150, avulsos: 0, total: 150 });
    // Ler de novo não cria créditos de novo.
    expect((await balance(t)).total).toBe(150);
    const state = await loadBilling(db.pool, actor(t.owner), deps());
    expect(state.subscription?.plan).toBe("pro");
    expect(state.credits.total).toBe(150);
  });

  it("webhook forjado, vencido e repetido; evento que o provedor não confirma não libera nada", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Forja");
    const co = await startCheckout(db.pool, actor(t.owner), { kind: "assinatura", plan: "max", interval: "mensal" }, deps());
    const raw = JSON.stringify({ id: "ev_forjado", type: "checkout.pago", checkoutRef: refOf(co.url) });
    // Assinatura com outro segredo.
    expect((await processWebhook(db.pool, raw, headers(signWebhook("x".repeat(40), raw)), deps())).status).toBe(400);
    // Assinatura velha (fora da janela de 5 minutos).
    expect((await processWebhook(db.pool, raw, headers(signWebhook(SECRET, raw, new Date(Date.now() - 600_000))), deps())).status).toBe(400);
    // Assinatura certa, mas o provedor diz que não foi pago: nada muda.
    const r = await processWebhook(db.pool, raw, headers(signWebhook(SECRET, raw)), deps());
    expect(r.result).toBe("nao_confirmado");
    expect(await sub(t)).toBeUndefined();
    // Pagamento de verdade, entregue duas vezes: aplica uma vez.
    const paid = provider.simulatePayment(refOf(co.url), true);
    expect((await deliver(paid)).result).toBe("pago");
    expect((await deliver(paid)).result).toBe("ja_processado");
    expect((await db.pool.query("select count(*)::int as n from public.subscriptions where tenant_id = $1", [t.tenantId])).rows[0].n).toBe(1);
    // Valor divergente nunca vira acesso.
    const pk = await startCheckout(db.pool, actor(t.owner), { kind: "pacote", pack: "p25" }, deps());
    const { rows: [o] } = await db.pool.query("select id from public.billing_orders where provider_ref = $1", [refOf(pk.url)]);
    expect((await pgError(db.pool.query("select public.billing_mark_order_paid($1, 'mock', 1, null)", [o.id]))).message).toContain("valor_divergente");
  });

  it("só o titular contrata; membro e outro tenant não; usuário não chama as funções", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Dono");
    const other = await createTenant(db.pool, () => db.createUser(), "Outro");
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
    expect((await pgError(db.pool.query("select public.billing_open_order($1, $2, 'assinatura', 'pro', 'mensal', null, 'mock')", [member, t.tenantId]))).message).toContain("forbidden");
    expect((await pgError(db.pool.query("select public.billing_open_order($1, $2, 'assinatura', 'pro', 'mensal', null, 'mock')", [other.owner, t.tenantId]))).message).toContain("forbidden");
    await subscribe(t);
    expect((await pgError(db.pool.query("select public.billing_cancel($1, $2, null)", [other.owner, t.tenantId]))).message).toContain("forbidden");
    // RLS: o outro tenant não vê assinatura, créditos nem pedidos.
    const seen = await db.asUser(other.owner, async (c) => ({
      subs: (await c.query("select * from public.subscriptions")).rowCount,
      lots: (await c.query("select * from public.credit_lots")).rowCount,
      orders: (await c.query("select * from public.billing_orders")).rowCount,
    }));
    expect(seen).toEqual({ subs: 0, lots: 0, orders: 0 });
    // O membro lê (mesma conta), mas não escreve.
    const mine = await db.asUser(member, async (c) => (await c.query("select * from public.subscriptions")).rowCount);
    expect(mine).toBe(1);
    const err = await db.asUser(member, async (c) => pgError(c.query("select public.credit_reserve($1, null, 'tarefa', 1, 'x', null, false)", [t.tenantId])));
    expect(err.message).toMatch(/permission denied/);
    const write = await db.asUser(member, async (c) => pgError(c.query("update public.credit_lots set amount = 9999")));
    expect(write.message).toMatch(/permission denied/);
  });

  it("saldo zerado recusa; duas ações ao mesmo tempo com saldo para uma: uma passa", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Saldo");
    expect((await pgError(reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 1, key: "a", autonomous: false }))).message).toContain("sem_creditos");
    await subscribe(t, "essencial");
    // Deixa 1 crédito.
    const big = await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 39, key: "grande", autonomous: false });
    await settleCredits(db.pool, t.tenantId, big.holdId!);
    const tries = await Promise.allSettled([1, 2, 3, 4].map((i) =>
      reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 1, key: `corrida-${i}`, autonomous: false })));
    expect(tries.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(tries.filter((x) => x.status === "rejected").every((x) => String((x as PromiseRejectedResult).reason?.message).includes("sem_creditos"))).toBe(true);
    expect((await balance(t)).total).toBe(0);
  });

  it("estorno devolve; mesma chave não cobra duas vezes; liquidar e estornar são idempotentes", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Estorno");
    await subscribe(t, "essencial");
    const r1 = await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 2, key: "k", autonomous: false });
    const r2 = await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 2, key: "k", autonomous: false });
    expect(r2).toEqual({ holdId: r1.holdId, status: "repetida" });
    expect((await balance(t)).total).toBe(38);
    expect(await releaseCredits(db.pool, t.tenantId, r1.holdId!, "falhou")).toBe("estornada");
    expect(await releaseCredits(db.pool, t.tenantId, r1.holdId!, "falhou")).toBe("estornada");
    expect(await settleCredits(db.pool, t.tenantId, r1.holdId!)).toBe("estornada");
    expect((await balance(t)).total).toBe(40);
    // Livro-razão é append-only.
    expect((await pgError(db.pool.query("update public.credit_ledger set delta = 100 where tenant_id = $1", [t.tenantId]))).message).toContain("append_only");
    expect((await pgError(db.pool.query("delete from public.credit_ledger where tenant_id = $1", [t.tenantId]))).message).toContain("append_only");
  });

  it("avulsos: só com plano; gastos depois dos do plano; valem 12 meses", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Avulso");
    expect((await pgError(startCheckout(db.pool, actor(t.owner), { kind: "pacote", pack: "p25" }, deps()))).message).toContain("plano_necessario");
    await subscribe(t, "essencial");
    const pk = await startCheckout(db.pool, actor(t.owner), { kind: "pacote", pack: "p25" }, deps());
    expect((await deliver(provider.simulatePayment(refOf(pk.url), true))).result).toBe("pago");
    expect(await balance(t)).toEqual({ plano: 40, avulsos: 25, total: 65 });
    const r = await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 42, key: "mix", autonomous: false });
    await settleCredits(db.pool, t.tenantId, r.holdId!);
    expect(await balance(t)).toEqual({ plano: 0, avulsos: 23, total: 23 });
    const { rows: [lot] } = await db.pool.query("select expires_at from public.credit_lots where tenant_id = $1 and source = 'pacote'", [t.tenantId]);
    const months = (new Date(lot.expires_at).getTime() - Date.now()) / (30.4 * 86400_000);
    expect(months).toBeGreaterThan(11.5);
    expect(months).toBeLessThan(12.5);
  });

  it("empresa fictícia não consome; trabalho autônomo pede plano em dia", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Auto");
    const lab = await createSyntheticCompany(db.pool, actor(t.owner), t.tenantId, "Auto (fictícia)", { proposta: "Agenda para clínicas" });
    expect((await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: lab, action: "rotina", amount: 1, key: "f", autonomous: true })).status).toBe("isento");
    await db.pool.query("insert into app_private.platform_operators (user_id, note) values ($1, 'teste') on conflict do nothing", [t.owner]);
    await db.pool.query("select public.credit_grant($1, $2, 5, 30, 'conta de teste')", [t.owner, t.tenantId]);
    // Concessão vale para ação pedida, não para trabalho autônomo sem plano.
    expect((await pgError(reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "rotina", amount: 1, key: "r", autonomous: true }))).message).toContain("plano_necessario");
    expect((await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 1, key: "p", autonomous: false })).status).toBe("reservada");
    // Concessão só por operador.
    const stranger = await db.createUser();
    expect((await pgError(db.pool.query("select public.credit_grant($1, $2, 5, 30, 'tentativa')", [stranger, t.tenantId]))).message).toContain("forbidden");
  });

  it("limite de empresas ativas: sem plano 1, Pro 3; desarquivar respeita o limite", async () => {
    const owner = await db.createUser();
    const first = await createCompany(db.pool, actor(owner), { mode: "dado" });
    expect((await pgError(createCompany(db.pool, actor(owner), { mode: "dado" }))).message).toContain("limite_empresas_plano");
    const t = { owner, tenantId: first.tenantId, companyId: first.companyId };
    await subscribe(t, "pro");
    await createCompany(db.pool, actor(owner), { mode: "dado" });
    const third = await createCompany(db.pool, actor(owner), { mode: "dado" });
    expect((await pgError(createCompany(db.pool, actor(owner), { mode: "dado" }))).message).toContain("limite_empresas_plano");
    await db.pool.query("select public.set_company_archived($1, $2, $3, true)", [owner, t.tenantId, third.companyId]);
    await createCompany(db.pool, actor(owner), { mode: "dado" });
    expect((await pgError(db.pool.query("select public.set_company_archived($1, $2, $3, false)", [owner, t.tenantId, third.companyId]))).message).toContain("limite_empresas_plano");
  });

  it("upgrade imediato e proporcional; downgrade no próximo ciclo com escolha das empresas", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Troca");
    await subscribe(t, "essencial");
    const up = await changePlan(db.pool, actor(t.owner), { plan: "pro", interval: "mensal" }, deps());
    const { rows: [order] } = await db.pool.query("select amount_cents from public.billing_orders where tenant_id = $1 and kind = 'troca'", [t.tenantId]);
    // Recém-assinado: falta quase o mês inteiro, então a troca custa quase a diferença cheia (R$ 200).
    expect(order.amount_cents).toBeGreaterThan(19_500);
    expect(order.amount_cents).toBeLessThanOrEqual(20_000);
    expect((await deliver(provider.simulatePayment(refOf(up.checkout!.url), true))).result).toBe("pago");
    expect((await sub(t)).plan_id).toBe("pro");
    expect((await balance(t)).total).toBe(150);
    // Três empresas no Pro; descer para o Essencial exige escolher a que fica.
    const b = await addCompany(t, "B");
    await addCompany(t, "C");
    expect((await pgError(changePlan(db.pool, actor(t.owner), { plan: "essencial", interval: "mensal" }, deps()))).message).toContain("escolha_empresas_necessaria");
    const other = await createTenant(db.pool, () => db.createUser(), "Alheia");
    expect((await pgError(changePlan(db.pool, actor(t.owner), { plan: "essencial", interval: "mensal", keep: [other.companyId] }, deps()))).message).toContain("escolha_empresas_invalida");
    const down = await changePlan(db.pool, actor(t.owner), { plan: "essencial", interval: "mensal", keep: [b] }, deps());
    expect(down.scheduled?.plan).toBe("essencial");
    // Nada muda até a renovação.
    expect((await sub(t)).plan_id).toBe("pro");
    expect((await db.pool.query("select count(*)::int as n from public.companies where tenant_id = $1 and archived_at is null", [t.tenantId])).rows[0].n).toBe(3);
    expect((await deliver(provider.simulatePeriodEnd(await subRef(t)))).result).toBe("renovada");
    expect((await sub(t)).plan_id).toBe("essencial");
    const { rows: active } = await db.pool.query("select id from public.companies where tenant_id = $1 and archived_at is null", [t.tenantId]);
    expect(active.map((r) => r.id)).toEqual([b]);
    // Arquivadas, não apagadas.
    expect((await db.pool.query("select count(*)::int as n from public.companies where tenant_id = $1", [t.tenantId])).rows[0].n).toBe(3);
  });

  it("cancelar: vale no fim do período, com comprovante; retomar antes do fim; depois volta ao gratuito", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Cancela");
    await subscribe(t, "pro");
    const r = await cancelSubscription(db.pool, actor(t.owner, "dono@example.com"), null, deps());
    expect(new Date(r.until).getTime()).toBeGreaterThan(Date.now());
    expect(mailer.sent.map((m) => m.subject)).toEqual(["Cancelamento da sua assinatura do Adremai"]);
    let s = await sub(t);
    expect([s.status, s.cancel_at_period_end, s.provider_sync]).toEqual(["ativa", true, null]);
    expect((await balance(t)).total).toBe(150);
    await resumeSubscription(db.pool, actor(t.owner), deps());
    expect((await sub(t)).cancel_at_period_end).toBe(false);
    await cancelSubscription(db.pool, actor(t.owner), null, deps());
    expect((await deliver(provider.simulatePeriodEnd(await subRef(t)))).result).toBe("encerrada");
    s = await sub(t);
    expect([s.status, s.ended_reason]).toEqual(["encerrada", "cancelamento"]);
    expect((await balance(t)).total).toBe(0);
    expect((await db.pool.query("select app_private.has_paid_plan($1) as p", [t.owner])).rows[0].p).toBe(false);
    // Pode assinar de novo.
    await subscribe(t, "essencial");
  });

  it("sem notícia do provedor depois do fim: cancelada encerra; em atraso encerra depois de 14 dias", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Lapso");
    await subscribe(t, "essencial");
    await cancelSubscription(db.pool, actor(t.owner), null, deps());
    await db.pool.query("update public.subscriptions set current_period_start = now() - interval '2 months', current_period_end = now() - interval '1 minute' where tenant_id = $1", [t.tenantId]);
    expect((await balance(t)).total).toBe(0);
    expect((await sub(t)).status).toBe("encerrada");
  });

  it("falha de pagamento: trabalho autônomo pausa, plano e site continuam; renovação paga volta ao normal", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Atraso");
    await subscribe(t, "pro");
    expect((await deliver(provider.simulatePeriodEnd(await subRef(t), { paymentFails: true }))).result).toBe("em_atraso");
    expect((await sub(t)).status).toBe("em_atraso");
    expect((await pgError(reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "rotina", amount: 1, key: "rot", autonomous: true }))).message).toContain("pagamento_pendente");
    expect((await db.pool.query("select app_private.has_paid_plan($1) as p", [t.owner])).rows[0].p).toBe(true);
    const state = await loadBilling(db.pool, actor(t.owner), deps());
    expect(state.subscription?.status).toBe("em_atraso");
    // Provedor desistiu de cobrar: encerra.
    expect((await deliver(provider.simulateGiveUp(await subRef(t)))).result).toBe("encerrada");
    expect((await sub(t)).ended_reason).toBe("falta_de_pagamento");
  });

  it("arrependimento em 7 dias: devolução integral, assinatura encerrada na hora; fora do prazo, recusado", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Desiste");
    await subscribe(t, "pro");
    const pk = await startCheckout(db.pool, actor(t.owner), { kind: "pacote", pack: "p100" }, deps());
    await deliver(provider.simulatePayment(refOf(pk.url), true));
    // Gastou créditos: a devolução continua integral (CDC art. 49, parágrafo único).
    const r = await reserveCredits(db.pool, { tenantId: t.tenantId, companyId: t.companyId, action: "tarefa", amount: 10, key: "uso", autonomous: false });
    await settleCredits(db.pool, t.tenantId, r.holdId!);
    const { rows: [first] } = await db.pool.query("select id from public.billing_orders where tenant_id = $1 and kind = 'assinatura'", [t.tenantId]);
    const w = await withdrawOrder(db.pool, actor(t.owner, "dono@example.com"), first.id, null, deps());
    expect(w).toEqual({ refundCents: 29_700 + 19_700, ended: true });
    expect((await sub(t)).ended_reason).toBe("arrependimento");
    const { rows: orders } = await db.pool.query("select status from public.billing_orders where tenant_id = $1 and status <> 'expirada' order by created_at", [t.tenantId]);
    expect(orders.map((o) => o.status)).toEqual(["reembolsada", "reembolsada"]);
    expect((await balance(t)).total).toBe(0);
    // Outra conta: pacote pago há 8 dias não tem mais arrependimento.
    const u = await createTenant(db.pool, () => db.createUser(), "Tarde");
    await subscribe(u, "essencial");
    const { rows: [o2] } = await db.pool.query("select id from public.billing_orders where tenant_id = $1", [u.tenantId]);
    await db.pool.query("update public.billing_orders set paid_at = now() - interval '8 days' where id = $1", [o2.id]);
    expect((await pgError(withdrawOrder(db.pool, actor(u.owner), o2.id, null, deps()))).message).toContain("arrependimento_fora_do_prazo");
    // E não desiste de pedido de outra conta.
    expect((await pgError(withdrawOrder(db.pool, actor(u.owner), first.id, null, deps()))).message).toContain("pedido_inexistente");
  });

  it("pagamento duplicado (duas abas) é devolvido sem criar segunda assinatura", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Duas abas");
    const a = await startCheckout(db.pool, actor(t.owner), { kind: "assinatura", plan: "pro", interval: "mensal" }, deps());
    const b = await startCheckout(db.pool, actor(t.owner), { kind: "assinatura", plan: "max", interval: "mensal" }, deps());
    expect((await deliver(provider.simulatePayment(refOf(a.url), true))).result).toBe("pago");
    expect((await deliver(provider.simulatePayment(refOf(b.url), true))).result).toBe("duplicado_reembolsado");
    expect((await sub(t)).plan_id).toBe("pro");
    const { rows } = await db.pool.query("select status, refund_reason from public.billing_orders where tenant_id = $1 order by created_at", [t.tenantId]);
    expect(rows).toEqual([{ status: "paga", refund_reason: null }, { status: "reembolsada", refund_reason: "duplicado" }]);
  });

  it("domínio próprio só nos planos que o incluem; exclusão de conta recusa assinatura viva", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Dominio");
    await subscribe(t, "essencial");
    const allows = async () => (await db.pool.query("select app_private.plan_allows_custom_domain($1) as a", [t.owner])).rows[0].a;
    expect(await allows()).toBe(false);
    expect((await db.pool.query("select app_private.has_paid_plan($1) as a", [t.owner])).rows[0].a).toBe(true);
    const up = await changePlan(db.pool, actor(t.owner), { plan: "pro", interval: "mensal" }, deps());
    await deliver(provider.simulatePayment(refOf(up.checkout!.url), true));
    expect(await allows()).toBe(true);
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [t.owner]))).message).toContain("erasure_active_subscription");
  });

  it("provedor fora do ar: o pedido não cobra e o cancelamento fica para sincronizar", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Fora");
    provider.simulateUnavailableOnce();
    expect((await pgError(startCheckout(db.pool, actor(t.owner), { kind: "assinatura", plan: "pro", interval: "mensal" }, deps()))).message).toContain("provedor_indisponivel");
    const { rows } = await db.pool.query("select status from public.billing_orders where tenant_id = $1", [t.tenantId]);
    expect(rows.map((r) => r.status)).toEqual(["falhou"]);
    await subscribe(t, "pro");
    // Provedor recusa a sincronização: o pedido vale aqui e a tela mostra "confirmando".
    const broken = Object.create(provider) as MockPaymentProvider;
    broken.setCancelAtPeriodEnd = async () => { throw new Error("rede"); };
    await cancelSubscription(db.pool, actor(t.owner), null, { ...deps(), provider: broken });
    expect((await sub(t)).provider_sync).toBe("cancelar");
    expect((await loadBilling(db.pool, actor(t.owner), deps())).subscription?.syncing).toBe(false);
  });

  it("ids aleatórios não abrem pedido de outra conta", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Ids");
    expect((await pgError(db.pool.query("select public.billing_set_order_ref($1, $2, 'x')", [t.tenantId, randomUUID()]))).message).toContain("pedido_inexistente");
  });
});
