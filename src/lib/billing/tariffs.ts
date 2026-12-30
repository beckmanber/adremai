import { ceilDiv, type Micros } from "../money";

// Tarifas versionadas. Valores reais devem ser conferidos na página oficial de
// preços no momento da configuração (PROJECT.md [T4][T5]) e nunca fixados como
// eternos. Sem tarifa registrada, o consumo real é bloqueado.
export type Tariff = {
  version: string;
  provider: string;
  model: string;
  currency: "USD";
  /** micros por 1 milhão de tokens */
  inputPerMTok: Micros;
  cachedInputPerMTok: Micros;
  outputPerMTok: Micros;
  /** Gravação de cache (5 min): 1,25× a entrada na Anthropic. Ausente = preço da entrada (tarifas antigas). */
  cacheWritePerMTok?: Micros;
  /** Busca na web (ferramenta do fornecedor), em micros por busca. Ausente = busca bloqueada. */
  webSearchPerUseMicros?: Micros;
  /** Faixa de preço válida: acima disso o fornecedor cobra outra tarifa (ex.: Haiku 5.5 > 100k). Reserva recusada. */
  maxInputTokens?: number;
};

export class UnknownTariffError extends Error {
  constructor(provider: string, model: string) {
    super(`tarifa desconhecida para ${provider}/${model}: consumo real bloqueado`);
  }
}

export class TariffBook {
  constructor(private readonly tariffs: Tariff[]) {}

  get(provider: string, model: string): Tariff {
    const t = this.tariffs.find((x) => x.provider === provider && x.model === model);
    if (!t) throw new UnknownTariffError(provider, model);
    return t;
  }
}

/**
 * inputTokens = TODA a entrada (sem cache + leitura de cache + gravação de cache).
 * cacheWriteInputTokens e webSearches são opcionais: ausentes = zero.
 */
export type TokenUsage = { inputTokens: number; cachedInputTokens: number; outputTokens: number; cacheWriteInputTokens?: number; webSearches?: number };

export class MissingSearchTariffError extends Error {
  constructor(provider: string, model: string) {
    super(`tarifa sem preço de busca na web para ${provider}/${model}: busca bloqueada`);
  }
}

export function costMicros(t: Tariff, u: TokenUsage): Micros {
  const MTOK = 1_000_000n;
  const writes = BigInt(Math.max(0, u.cacheWriteInputTokens ?? 0));
  const uncached = BigInt(Math.max(0, u.inputTokens - u.cachedInputTokens - Number(writes)));
  const searches = BigInt(Math.max(0, u.webSearches ?? 0));
  if (searches > 0n && t.webSearchPerUseMicros === undefined) throw new MissingSearchTariffError(t.provider, t.model);
  return ceilDiv(
    uncached * t.inputPerMTok + BigInt(u.cachedInputTokens) * t.cachedInputPerMTok + writes * (t.cacheWritePerMTok ?? t.inputPerMTok)
      + BigInt(u.outputTokens) * t.outputPerMTok,
    MTOK,
  ) + searches * (t.webSearchPerUseMicros ?? 0n);
}

/**
 * Limite superior conservador: toda a entrada sem cache e saída máxima. Com busca na web (laço do
 * fornecedor, que pode gravar cache), toda a entrada vai pelo maior preço de entrada e todas as
 * buscas permitidas entram na conta.
 */
export function upperBoundMicros(t: Tariff, inputTokensEstimate: number, maxOutputTokens: number, opts: { webSearches?: number } = {}): Micros {
  const searches = opts.webSearches ?? 0;
  const worstInput = searches > 0 && t.cacheWritePerMTok !== undefined && t.cacheWritePerMTok > t.inputPerMTok;
  return costMicros(t, {
    inputTokens: inputTokensEstimate, cachedInputTokens: 0, outputTokens: maxOutputTokens,
    cacheWriteInputTokens: worstInput ? inputTokensEstimate : 0, webSearches: searches,
  });
}
