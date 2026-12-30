// Retry limitado (§8): até 2 novas tentativas para falhas transitórias, com
// backoff e jitter. Permissão, schema, pagamento e política não são repetidos.
// "rejected": o fornecedor respondeu com recusa explícita (HTTP 4xx, exceto 429) antes de processar
// o pedido; não há consumo a cobrar e não se repete (chave, permissão, pedido inválido).
export type FailureKind = "transient" | "permanent" | "unknown_effect" | "rejected";

export class ClassifiedError extends Error {
  constructor(message: string, readonly kind: FailureKind, readonly cause?: unknown) {
    super(message);
  }
}

export type RetryOptions = {
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export async function withRetry<T>(attempt: (n: number) => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const maxRetries = Math.min(opts.maxRetries ?? 2, 2);
  const base = opts.baseDelayMs ?? 500;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;
  for (let n = 0; ; n++) {
    try {
      return await attempt(n);
    } catch (e) {
      const kind = e instanceof ClassifiedError ? e.kind : "permanent";
      if (kind !== "transient" || n >= maxRetries) throw e;
      await sleep(base * 2 ** n * (0.5 + random()));
    }
  }
}
