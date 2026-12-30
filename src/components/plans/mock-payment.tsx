"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Botões da tela de pagamento simulado (só desenvolvimento).
export function MockPaymentButtons({ checkoutRef, orderId }: { checkoutRef: string; orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pay(approve: boolean) {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/billing/simulacao", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "pagar", ref: checkoutRef, approve }) }).catch(() => null);
    if (!res?.ok) { setBusy(false); setError("Não foi possível simular o pagamento."); return; }
    router.push(`/planos?pedido=${orderId}`);
  }
  return (
    <div className="plans-actions">
      <button type="button" className="plans-btn plans-btn-primary" disabled={busy} onClick={() => pay(true)}>Aprovar pagamento</button>
      <button type="button" className="plans-btn" disabled={busy} onClick={() => pay(false)}>Recusar pagamento</button>
      {error && <p className="plans-error" role="alert">{error}</p>}
    </div>
  );
}
