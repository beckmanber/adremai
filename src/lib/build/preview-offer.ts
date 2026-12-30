// Duração e custo máximo de uma prévia, a mesma regra que o servidor aplica ao reservar (D37):
// o painel mostra o custo antes do pedido, sem o navegador escolher valor.

/** Tarifa da E2B reservada por segundo de sandbox (micros de USD). */
export const E2B_MICROS_PER_SECOND = 46n;

/** Duração da prévia (minutos, 5 a 30; padrão 30: o limite da política da sandbox). */
export function previewTtlMs(): number {
  const m = Number(process.env.ADREMAI_PREVIEW_TTL_MINUTES ?? 30);
  return (Number.isFinite(m) ? Math.min(30, Math.max(5, Math.round(m))) : 30) * 60_000;
}

export type PreviewOffer = { real: boolean; minutes: number; maxCostMicros: number; available: boolean };

/** Oferta de nova prévia para um build: indisponível quando o build foi feito na E2B e o servidor está sem E2B. */
export function previewOffer(buildExecution?: string | null): PreviewOffer {
  const ttl = previewTtlMs();
  const real = process.env.ADREMAI_SANDBOX_MODE === "e2b";
  return { real, minutes: ttl / 60_000, maxCostMicros: real ? Number(BigInt(Math.ceil(ttl / 1000)) * E2B_MICROS_PER_SECOND) : 0,
    available: real || buildExecution !== "e2b" };
}
