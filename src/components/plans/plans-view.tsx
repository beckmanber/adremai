"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  brl, brlShort, creditsLabel, monthlyEquivalent, PACKS, planFeatures, planOf, PLANS, priceOf, type Interval, type Plan,
} from "@/lib/billing/catalog";
import type { BillingState } from "@/lib/billing/service";

// Página de planos (ADR 0039, identidade v2): Fraunces nos títulos, Instrument Sans no texto, IBM Plex Mono nos rótulos;
// Noite, Papel e Amanhecer (um destaque por tela: o botão do plano recomendado). Nada de tokens, IA ou custo.

type Err = { code: string; message: string } | null;
type Pending =
  | { kind: "assinar"; plan: Plan; interval: Interval }
  | { kind: "trocar"; plan: Plan; interval: Interval; upgrade: boolean }
  | { kind: "pacote"; pack: (typeof PACKS)[number] }
  | { kind: "cancelar" }
  | { kind: "desistir"; order: BillingState["orders"][number] };

async function call(body: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; code: string; message: string }> {
  try {
    const res = await fetch("/api/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data };
    return { ok: false, code: data.error ?? "erro", message: res.status === 401 ? "Sua sessão expirou. Entre de novo." : data.message ?? "Não foi possível concluir." };
  } catch {
    return { ok: false, code: "rede", message: "Sem conexão. Verifique a internet e tente de novo." };
  }
}

const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

export function PlansView({ initial, returnedOrder, supplier, supplierContact }: {
  initial: BillingState; returnedOrder: string | null; supplier: string; supplierContact: string;
}) {
  const [state, setState] = useState(initial);
  const sub = state.subscription;
  const [interval, setBillingInterval] = useState<Interval>(sub?.interval ?? "mensal");
  const [pending, setPending] = useState<Pending | null>(null);
  const [keep, setKeep] = useState<{ limit: number; chosen: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Err>(null);
  const [notice, setNotice] = useState<string | null>(returnedOrder ? "Confirmando o pagamento…" : null);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/billing", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (r) setState(r as BillingState);
    return r as BillingState | null;
  }, []);

  // Volta do pagamento: o acesso só aparece com o pagamento confirmado pelo meio de pagamento.
  useEffect(() => {
    if (!returnedOrder) return;
    let tries = 0;
    let live = true;
    const tick = async () => {
      const s = await refresh();
      const o = s?.orders.find((x) => x.id === returnedOrder);
      if (!live) return;
      if (o?.status === "paga") { setNotice("Pagamento confirmado. Seu cofundador já pode continuar."); return; }
      if (o?.status === "falhou") { setNotice("O pagamento não foi aprovado. Nada foi cobrado."); return; }
      if (++tries < 8) setTimeout(tick, 1500);
      else setNotice("Ainda estamos confirmando o pagamento com o meio de pagamento. Esta página atualiza quando ele confirmar.");
    };
    void tick();
    return () => { live = false; };
  }, [returnedOrder, refresh]);

  async function run(body: Record<string, unknown>, after?: (d: Record<string, unknown>) => void) {
    setBusy(true);
    setError(null);
    const r = await call(body);
    setBusy(false);
    if (!r.ok) {
      if (r.code === "escolha_empresas_necessaria") {
        const target = typeof body.plan === "string" ? planOf(body.plan)?.companies ?? 1 : 1;
        setKeep({ limit: target, chosen: state.companies.slice(0, target).map((c) => c.id) });
        return;
      }
      setError({ code: r.code, message: r.message });
      return;
    }
    if (typeof r.data.url === "string") { window.location.assign(r.data.url); return; }
    const checkout = r.data.checkout as { url?: string } | undefined;
    if (checkout?.url) { window.location.assign(checkout.url); return; }
    setPending(null);
    setKeep(null);
    after?.(r.data);
    await refresh();
  }

  function confirm(p: Pending) {
    setError(null);
    setKeep(null);
    setPending(p);
  }

  function submit(keepIds?: string[]) {
    if (!pending) return;
    const k = keepIds ? { keep: keepIds } : {};
    if (pending.kind === "assinar") return run({ action: "assinar", plan: pending.plan.id, interval: pending.interval });
    if (pending.kind === "pacote") return run({ action: "pacote", pack: pending.pack.id });
    if (pending.kind === "trocar") return run({ action: "trocar", plan: pending.plan.id, interval: pending.interval, ...k },
      () => setNotice(`Mudança agendada para ${date(sub!.periodEnd)}. Até lá, nada muda.`));
    if (pending.kind === "cancelar") return run({ action: "cancelar", ...k }, (d) => setNotice(`Assinatura cancelada. O plano vale até ${date(String(d.until))} e nada mais será cobrado.`));
    if (pending.kind === "desistir") return run({ action: "desistir", order: pending.order.id, ...k },
      (d) => setNotice(`Desistência registrada. A devolução de ${brl(Number(d.refundCents))} foi pedida ao meio de pagamento.`));
  }

  const plansBlocked = !state.available;
  const current = sub ? planOf(sub.plan) : null;

  return (
    <main className="plans">
      <section className="plans-hero" aria-labelledby="plans-title">
        <div className="plans-wrap">
          <p className="plans-eyebrow"><span aria-hidden />Planos</p>
          <h2 id="plans-title">Seu cofundador <em>não para.</em></h2>
          <p className="plans-lede">A empresa já está no ar. Escolha quanto ela avança por mês.</p>
          <div className="plans-toggle" role="radiogroup" aria-label="Forma de pagamento">
            {(["mensal", "anual"] as const).map((i) => (
              <button key={i} type="button" role="radio" aria-checked={interval === i} onClick={() => setBillingInterval(i)}>
                {i === "mensal" ? "Mensal" : "Anual"}{i === "anual" && <small>2 meses e meio grátis</small>}
              </button>
            ))}
          </div>
          {state.simulated && <p className="plans-sim" role="note">Ambiente de teste: o pagamento é simulado e nada é cobrado.</p>}
        </div>
      </section>

      <div className="plans-wrap plans-body">
        {notice && <p className="plans-notice" role="status">{notice}</p>}
        {error && !pending && <p className="plans-error" role="alert">{error.message}</p>}

        {sub && current && (
          <section className="plans-current" aria-labelledby="current-title">
            <header>
              <p className="plans-label">Seu plano</p>
              <h3 id="current-title">{current.name} <span>{sub.interval === "anual" ? "anual" : "mensal"}</span></h3>
              <StatusChip sub={sub} />
            </header>
            <div className="plans-meter">
              <div>
                <p className="plans-label">Créditos do mês</p>
                <p className="plans-big">{state.credits.plano}<small> de {current.credits}</small></p>
                <div className="plans-bar" role="meter" aria-valuemin={0} aria-valuemax={current.credits} aria-valuenow={state.credits.plano}
                  aria-label="Créditos do mês restantes"><i style={{ width: `${Math.min(100, (state.credits.plano / current.credits) * 100)}%` }} /></div>
              </div>
              <div>
                <p className="plans-label">Créditos avulsos</p>
                <p className="plans-big">{state.credits.avulsos}</p>
                {state.packs[0] && <p className="plans-small">Os próximos vencem em {date(state.packs[0].expiresAt)}.</p>}
              </div>
              <div>
                <p className="plans-label">{sub.cancelAtPeriodEnd ? "Termina em" : "Renova em"}</p>
                <p className="plans-big plans-date">{date(sub.periodEnd)}</p>
                <p className="plans-small">{state.companies.length} de {state.limit} {state.limit === 1 ? "empresa ativa" : "empresas ativas"}</p>
              </div>
            </div>
            {sub.pending && (
              <p className="plans-pending">
                Muda para o {planOf(sub.pending.plan)?.name} {sub.pending.interval} em {date(sub.periodEnd)}.{" "}
                <button type="button" className="plans-link" disabled={busy} onClick={() => run({ action: "desfazer_troca" }, () => setNotice("Mudança desfeita."))}>Desfazer</button>
              </p>
            )}
            {sub.syncing && <p className="plans-small">Confirmando com o meio de pagamento. Seu pedido já vale.</p>}
            <div className="plans-actions">
              {sub.cancelAtPeriodEnd
                ? <button type="button" className="plans-btn" disabled={busy || plansBlocked} onClick={() => run({ action: "retomar" }, () => setNotice("Assinatura retomada. Ela renova normalmente."))}>Manter minha assinatura</button>
                : <button type="button" className="plans-btn plans-btn-quiet" disabled={busy || plansBlocked} onClick={() => confirm({ kind: "cancelar" })}>Cancelar assinatura</button>}
            </div>
          </section>
        )}

        {!sub && state.credits.total > 0 && (
          <p className="plans-notice">Você tem {creditsLabel(state.credits.total)} disponíveis.</p>
        )}

        <section aria-label="Planos" className="plans-grid">
          {PLANS.map((p) => {
            const isCurrent = current?.id === p.id && sub?.interval === interval;
            const upgrade = !current || p.rank > current.rank || (p.rank >= current.rank && sub?.interval === "mensal" && interval === "anual");
            const label = !sub ? `Assinar o ${p.name}` : isCurrent ? "Seu plano" : upgrade ? `Mudar para o ${p.name}` : "Mudar no próximo ciclo";
            return (
              <article key={p.id} className={`plans-card${p.highlight ? " is-highlight" : ""}${isCurrent ? " is-current" : ""}`} aria-labelledby={`plan-${p.id}`}>
                <header>
                  <h3 id={`plan-${p.id}`}>{p.name}</h3>
                  {p.highlight && <span className="plans-tag">Recomendado</span>}
                </header>
                <p className="plans-tagline">{p.tagline}</p>
                <p className="plans-price">
                  <strong>{brlShort(interval === "anual" ? monthlyEquivalent(p) : p.monthlyCents)}</strong><span>/mês</span>
                </p>
                <p className="plans-billed">{interval === "anual" ? `${brl(p.annualCents)} por ano, cobrados de uma vez` : "Cobrado todo mês"}</p>
                <ul>{planFeatures(p).map((f) => <li key={f}>{f}</li>)}</ul>
                <button type="button" disabled={busy || plansBlocked || isCurrent}
                  className={`plans-btn${p.highlight && !isCurrent ? " plans-btn-primary" : ""}`}
                  onClick={() => confirm(!sub ? { kind: "assinar", plan: p, interval } : { kind: "trocar", plan: p, interval, upgrade })}>
                  {label}
                </button>
              </article>
            );
          })}
        </section>
        {plansBlocked && <p className="plans-small plans-center">A contratação ainda não está aberta. Nada é cobrado.</p>}

        <section className="plans-section" aria-labelledby="credits-title">
          <p className="plans-label">Créditos</p>
          <h3 id="credits-title" className="plans-h">Como funcionam <em>os créditos</em></h3>
          <div className="plans-explain">
            <dl>
              <div><dt>Um tweet sobre a empresa</dt><dd>1 crédito</dd></div>
              <div><dt>Uma tarefa (documento ou análise)</dt><dd>1 ou 2 créditos</dd></div>
              <div><dt>Uma rotina que trabalha</dt><dd>1 crédito</dd></div>
              <div><dt>Uma rotina em que nada mudou</dt><dd>grátis</dd></div>
            </dl>
            <ul>
              <li>Antes de cada ação, o painel mostra quanto ela deve custar.</li>
              <li>Se a entrega não ficar pronta, o crédito volta.</li>
              <li>Os créditos do plano renovam todo mês e não acumulam.</li>
              <li>Os créditos avulsos valem por 12 meses e são usados depois dos do plano.</li>
              <li>Sem créditos, nada roda sem você saber: o painel oferece um pacote ou outro plano.</li>
            </ul>
          </div>
        </section>

        <section className="plans-section" aria-labelledby="packs-title">
          <p className="plans-label">Créditos avulsos</p>
          <h3 id="packs-title" className="plans-h">Precisa de <em>mais neste mês?</em></h3>
          <div className="plans-packs">
            {PACKS.map((k) => (
              <article key={k.id} className="plans-pack">
                <p className="plans-pack-n">{k.credits}<small> créditos</small></p>
                <p className="plans-pack-price">{brlShort(k.cents)}</p>
                <p className="plans-small">{brl(Math.round(k.cents / k.credits))} por crédito · valem 12 meses</p>
                <button type="button" className="plans-btn" disabled={busy || plansBlocked || !sub || sub.status !== "ativa"}
                  onClick={() => confirm({ kind: "pacote", pack: k })}>Comprar</button>
              </article>
            ))}
          </div>
          {!sub && <p className="plans-small">Os pacotes complementam um plano.</p>}
        </section>

        {state.history.length > 0 && (
          <section className="plans-section" aria-labelledby="history-title">
            <p className="plans-label">Uso</p>
            <h3 id="history-title" className="plans-h">Onde seus créditos <em>foram</em></h3>
            <div className="plans-table-wrap">
              <table className="plans-table">
                <thead><tr><th scope="col">Data</th><th scope="col">O quê</th><th scope="col">Empresa</th><th scope="col">Créditos</th></tr></thead>
                <tbody>{state.history.map((h, i) => (
                  <tr key={i}>
                    <td>{shortDate(h.at)}</td><td>{h.action}</td><td>{h.company ?? "—"}</td>
                    <td>{h.status === "estornada" ? <span className="plans-muted">{h.credits} devolvido{h.credits === 1 ? "" : "s"}</span>
                      : h.status === "reservada" ? <span className="plans-muted">{h.credits} em andamento</span> : h.credits}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
        )}

        {state.orders.length > 0 && (
          <section className="plans-section" aria-labelledby="orders-title">
            <p className="plans-label">Pagamentos</p>
            <h3 id="orders-title" className="plans-h">Suas <em>compras</em></h3>
            <ul className="plans-orders">
              {state.orders.map((o) => (
                <li key={o.id}>
                  <span>{o.label}</span>
                  <span>{brl(o.amountCents)}</span>
                  <span className="plans-muted">{o.status === "paga" ? (o.paidAt ? `Pago em ${shortDate(o.paidAt)}` : "Pago")
                    : o.status === "falhou" ? "Não aprovado" : o.status === "reembolsada" ? "Devolvido" : o.status === "reembolso_pedido" ? "Devolução pedida" : o.status}</span>
                  {o.withdrawable && <button type="button" className="plans-link" disabled={busy} onClick={() => confirm({ kind: "desistir", order: o })}>Desistir da compra</button>}
                </li>
              ))}
            </ul>
            <p className="plans-small">Até 7 dias depois de cada compra, você pode desistir por aqui e receber tudo de volta.</p>
          </section>
        )}

        <section className="plans-section" aria-labelledby="faq-title">
          <p className="plans-label">Perguntas</p>
          <h3 id="faq-title" className="plans-h">Antes de <em>escolher</em></h3>
          <div className="plans-faq">
            <details><summary>Posso cancelar quando quiser?</summary>
              <p>Sim, aqui mesmo, sem falar com ninguém. O plano não renova e continua valendo até o fim do período que você já pagou. Nos 7 dias depois de qualquer compra, você também pode desistir dela e receber o valor de volta.</p></details>
            <details><summary>O que acontece com meu site se eu cancelar?</summary>
              <p>Ele continua no ar no endereço gratuito e os documentos continuam abertos para você. A conta volta às regras do plano gratuito: se ficar 6 dias sem uso, avisamos por e-mail, e o site sai do ar 3 dias depois se você não voltar. Seu cofundador para de trabalhar sozinho.</p></details>
            <details><summary>Créditos acumulam?</summary>
              <p>Os do plano renovam todo mês e não acumulam. Os de pacote valem por 12 meses e são usados depois dos do plano.</p></details>
            <details><summary>Posso trocar de plano?</summary>
              <p>Pode. Para um plano maior, a troca vale na hora e você paga só a diferença proporcional ao que falta do período. Para um menor, vale no próximo ciclo; se você tiver mais empresas que o novo limite, escolhe quais ficam ativas. Nada é apagado.</p></details>
          </div>
        </section>

        <footer className="plans-supplier">
          <p>Fornecedor: {supplier}. Contato: {supplierContact}.</p>
          <p><Link href="/legal/termos">Termos de Uso</Link> · <Link href="/legal/privacidade">Política de Privacidade</Link></p>
        </footer>
      </div>

      {pending && !keep && (
        <Dialog title={titleOf(pending, sub?.periodEnd)} onClose={() => { setPending(null); setError(null); }}>
          <Summary pending={pending} sub={sub} />
          {error && <p className="plans-error" role="alert">{error.message}</p>}
          <div className="plans-dialog-actions">
            <button type="button" className="plans-btn plans-btn-quiet" onClick={() => { setPending(null); setError(null); }}>Voltar</button>
            <button type="button" className={`plans-btn ${pending.kind === "cancelar" || pending.kind === "desistir" ? "plans-btn-danger" : "plans-btn-primary"}`}
              disabled={busy} onClick={() => submit()}>{busy ? "Aguarde…" : confirmLabel(pending)}</button>
          </div>
        </Dialog>
      )}

      {keep && pending && (
        <Dialog title="Quais empresas ficam ativas?" onClose={() => setKeep(null)}>
          <p className="plans-dialog-text">
            {pending.kind === "trocar" ? `O ${pending.plan.name} permite ${keep.limit === 1 ? "1 empresa ativa" : `${keep.limit} empresas ativas`}.` : "Sem plano, a conta fica com 1 empresa ativa."}{" "}
            As outras ficam arquivadas quando a mudança valer: nada é apagado e os documentos continuam abertos.
          </p>
          <fieldset className="plans-keep">
            <legend className="plans-label">Escolha até {keep.limit}</legend>
            {state.companies.map((c) => {
              const on = keep.chosen.includes(c.id);
              return (
                <label key={c.id}>
                  <input type="checkbox" checked={on} disabled={!on && keep.chosen.length >= keep.limit}
                    onChange={() => setKeep({ ...keep, chosen: on ? keep.chosen.filter((x) => x !== c.id) : [...keep.chosen, c.id] })} />
                  {c.name}
                </label>
              );
            })}
          </fieldset>
          {error && <p className="plans-error" role="alert">{error.message}</p>}
          <div className="plans-dialog-actions">
            <button type="button" className="plans-btn plans-btn-quiet" onClick={() => setKeep(null)}>Voltar</button>
            <button type="button" className="plans-btn plans-btn-primary" disabled={busy || keep.chosen.length === 0} onClick={() => submit(keep.chosen)}>
              {busy ? "Aguarde…" : "Confirmar"}</button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

function StatusChip({ sub }: { sub: NonNullable<BillingState["subscription"]> }) {
  if (sub.status === "em_atraso") return <span className="plans-chip is-warn">Cobrança pendente</span>;
  if (sub.cancelAtPeriodEnd) return <span className="plans-chip">Cancelado · vale até {shortDate(sub.periodEnd)}</span>;
  return <span className="plans-chip is-ok">Ativo</span>;
}

function titleOf(p: Pending, periodEnd?: string) {
  if (p.kind === "assinar") return `Assinar o ${p.plan.name}`;
  if (p.kind === "trocar") return p.upgrade ? `Mudar para o ${p.plan.name}` : `Mudar para o ${p.plan.name} em ${periodEnd ? shortDate(periodEnd) : "breve"}`;
  if (p.kind === "pacote") return `Comprar ${p.pack.credits} créditos`;
  if (p.kind === "cancelar") return "Cancelar a assinatura?";
  return "Desistir desta compra?";
}

function confirmLabel(p: Pending) {
  if (p.kind === "assinar" || p.kind === "pacote" || (p.kind === "trocar" && p.upgrade)) return "Ir para o pagamento";
  if (p.kind === "trocar") return "Agendar mudança";
  if (p.kind === "cancelar") return "Cancelar assinatura";
  return "Desistir e pedir devolução";
}

/** Sumário do contrato antes da contratação (Decreto 7.962/2013, art. 4º, I). */
function Summary({ pending: p, sub }: { pending: Pending; sub: BillingState["subscription"] }) {
  if (p.kind === "assinar") {
    return (
      <ul className="plans-summary">
        <li><b>{brl(priceOf(p.plan, p.interval))}</b> {p.interval === "anual" ? "por ano, cobrados de uma vez" : "por mês"}, renovação automática.</li>
        <li>{p.plan.credits} créditos por mês e {p.plan.companies === 1 ? "1 empresa ativa" : `até ${p.plan.companies} empresas ativas`}.</li>
        <li>Cancele quando quiser pelo painel: o plano vale até o fim do período pago.</li>
        <li>Desista em até 7 dias e receba tudo de volta.</li>
      </ul>
    );
  }
  if (p.kind === "trocar" && p.upgrade) {
    return (
      <ul className="plans-summary">
        <li>A troca vale na hora. Você paga só a diferença proporcional ao que falta do período{sub?.interval === "mensal" && p.interval === "anual" ? "; o ano começa hoje" : ""}.</li>
        <li>O valor exato aparece na tela de pagamento.</li>
        <li>{p.plan.credits} créditos por mês e {p.plan.companies === 1 ? "1 empresa ativa" : `até ${p.plan.companies} empresas ativas`}.</li>
      </ul>
    );
  }
  if (p.kind === "trocar") {
    return (
      <ul className="plans-summary">
        <li>Até {sub ? date(sub.periodEnd) : "o fim do período"}, nada muda. Depois, {brl(priceOf(p.plan, p.interval))} {p.interval === "anual" ? "por ano" : "por mês"}.</li>
        <li>{p.plan.credits} créditos por mês e {p.plan.companies === 1 ? "1 empresa ativa" : `até ${p.plan.companies} empresas ativas`}.</li>
      </ul>
    );
  }
  if (p.kind === "pacote") {
    return (
      <ul className="plans-summary">
        <li><b>{brl(p.pack.cents)}</b>, pagamento único.</li>
        <li>{p.pack.credits} créditos que valem por 12 meses, usados depois dos do plano.</li>
        <li>Desista em até 7 dias e receba o valor de volta.</li>
      </ul>
    );
  }
  if (p.kind === "cancelar") {
    return (
      <ul className="plans-summary">
        <li>A assinatura não renova e nada mais é cobrado.</li>
        <li>O plano vale até {sub ? date(sub.periodEnd) : "o fim do período pago"}. Depois, seu site segue no endereço gratuito e os documentos continuam abertos.</li>
        <li>Mandamos o comprovante para o seu e-mail.</li>
      </ul>
    );
  }
  return (
    <ul className="plans-summary">
      <li>Devolvemos {brl(p.order.amountCents)} pelo mesmo meio de pagamento. O prazo para aparecer depende dele.</li>
      {p.order.kind === "assinatura" && <li>A assinatura acaba agora, junto com o que foi comprado com ela, e a conta volta ao plano gratuito.</li>}
      {p.order.kind === "pacote" && <li>Os créditos que sobraram deste pacote saem da conta.</li>}
      {p.order.kind === "troca" && <li>Seu plano volta ao anterior.</li>}
    </ul>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d?.addEventListener("cancel", onCancel);
    return () => d?.removeEventListener("cancel", onCancel);
  }, [onClose]);
  return (
    <dialog ref={ref} className="plans-dialog" aria-labelledby="plans-dialog-title">
      <h2 id="plans-dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}

