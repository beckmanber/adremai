import { costMicros, upperBoundMicros, type Tariff, type TariffBook } from "../billing/tariffs";
import type { ProviderMode } from "../config";
import type { ControlDb } from "../control/db";
import { requireStep, type StepContext } from "../control/gate";
import { ClassifiedError, withRetry, type RetryOptions } from "../retry";
import type { ModelProvider, ModelRequest, ModelResult } from "./types";

export class BudgetBlockedError extends Error {
  constructor(readonly detail: Record<string, unknown>) {
    super(`consumo bloqueado: ${JSON.stringify(detail)}`);
  }

  /** Motivo de parada definitiva (`budget:<escopo>`), como o gate registra. */
  get reason(): string {
    const d = this.detail as { scope?: string; reason?: string };
    return `budget:${d.scope ?? d.reason ?? "negado"}`;
  }
}

export type GatewayDeps = {
  db: ControlDb;
  mode: ProviderMode;
  providers: Record<string, ModelProvider>;
  mock: ModelProvider;
  tariffs: TariffBook;
  retry?: RetryOptions;
  /** Esperas entre novas tentativas de GRAVAR a liquidação após queda de conexão (padrão: ~1 min no total). */
  settleRetryMs?: number[];
};

/**
 * Queda de conexão com o banco (pooler, rede), não erro de regra: repetir a gravação é seguro porque a
 * liquidação é idempotente (reserva já liquidada responde "replayed"). Visto no teste real de 02/11/2026:
 * "(EAUTHTIMEOUT) timeout while waiting for message" logo depois de uma resposta já paga.
 */
function isDbConnectionError(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown } | null;
  if (typeof err?.code === "string" && /^(08|57P0[1-3])/.test(err.code)) return true;
  return /EAUTHTIMEOUT|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|Connection terminated|timeout exceeded when trying to connect|server closed the connection|connection timeout/i
    .test(String(err?.message ?? e));
}
const SETTLE_RETRY_MS = [1_000, 3_000, 7_000, 15_000, 30_000];

/**
 * Grava a liquidação de uma chamada JÁ RESPONDIDA. Nunca chama o modelo de novo: só repete a gravação
 * enquanto o erro for de conexão. Se ainda assim falhar, a reserva fica aberta e a transição da execução
 * para um estado final a marca como efeito desconhecido (migração 20261103000024).
 */
async function settleDurably(deps: GatewayDeps, args: unknown[]): Promise<{ overrun?: boolean }> {
  const waits = deps.settleRetryMs ?? SETTLE_RETRY_MS;
  for (let i = 0; ; i++) {
    try {
      return await deps.db.rpc<{ overrun?: boolean }>("settle_reservation", args);
    } catch (e) {
      if (i >= waits.length || !isDbConnectionError(e)) throw e;
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}

export type GatewayResult = ModelResult & { simulated: boolean; costMicros: bigint; /** Custo real acima da reserva (estimativa de pior caso furou). */ overrun?: boolean };

/**
 * Pior caso de uma chamada com PESQUISA. O laço do fornecedor relê o contexto a cada iteração (uma
 * por busca ou leitura, mais a resposta). Com cache automático (ligado nas chamadas de pesquisa),
 * cada token novo é gravado uma vez (1,25×) e relido do cache (0,05× no Sonnet 5.5). A API não tem
 * limite rígido de entrada: a reserva é uma estimativa conservadora, calibrada pelo B2 (28/10/2026:
 * rodadas de 6 buscas com cache custaram US$ 0,30–0,37; sem cache, US$ 1,71). Margem de 2×, e uma
 * parcela do pico como entrada sem cache (falha de cache). Custo real acima da reserva marca
 * 'overrun' e para o agente; o teto global continua valendo.
 */
export const RESEARCH_TOKENS_PER_SEARCH = 6_000;
const RESEARCH_SAFETY = 2n;
export function researchPeakTokens(baseInputTokens: number, req: Pick<ModelRequest, "research" | "maxOutputTokens">): number {
  const r = req.research;
  if (!r) return baseInputTokens;
  return baseInputTokens + r.maxSearches * RESEARCH_TOKENS_PER_SEARCH + r.maxFetches * r.fetchMaxContentTokens + req.maxOutputTokens;
}
export function researchUpperBoundMicros(t: Tariff, baseInputTokens: number, req: Pick<ModelRequest, "research" | "maxOutputTokens">): bigint {
  const r = req.research!;
  const peak = researchPeakTokens(baseInputTokens, req);
  const iterations = r.maxSearches + r.maxFetches + 1;
  const once = costMicros(t, { inputTokens: peak * 2, cachedInputTokens: 0, cacheWriteInputTokens: peak, outputTokens: req.maxOutputTokens, webSearches: r.maxSearches });
  const rereads = costMicros(t, { inputTokens: peak * iterations, cachedInputTokens: peak * iterations, outputTokens: 0 });
  return (once + rereads) * RESEARCH_SAFETY;
}

/** Fornecedor, tarifa e reserva de pior caso de uma chamada real (mesma regra para reservar e para consultar). */
async function reservationFor(deps: GatewayDeps, req: ModelRequest): Promise<{ provider: ModelProvider; tariff: Tariff; upper: bigint }> {
  const provider = deps.providers[req.model.provider];
  if (!provider) throw new BudgetBlockedError({ reason: "provider_not_configured", provider: req.model.provider });
  const tariff = deps.tariffs.get(req.model.provider, req.model.model);
  // Entrada para a reserva: o MAIOR entre a estimativa e a contagem exata do fornecedor (gratuita).
  // A estimativa por caracteres subestimou em 36% uma chamada com saída estruturada (27/10/2026).
  let inputTokens = req.inputTokensEstimate;
  if (provider.countInputTokens) {
    try {
      inputTokens = Math.max(inputTokens, await provider.countInputTokens(req));
    } catch (e) {
      // Recusa na contagem (chave, parâmetro, schema) = a chamada também seria recusada: para sem reservar.
      if (e instanceof ClassifiedError && e.kind === "rejected") throw new BudgetBlockedError({ reason: "rejected_by_provider_preflight", error: e.message.slice(0, 300) });
      throw e;
    }
  }
  if (req.research) {
    // Sem preço de busca, ou com preço que muda por tamanho de prompt (cada iteração seria uma faixa), não há teto confiável.
    if (tariff.webSearchPerUseMicros === undefined || tariff.maxInputTokens !== undefined) {
      throw new BudgetBlockedError({ reason: "research_without_reliable_tariff", model: req.model.model });
    }
  } else if (tariff.maxInputTokens !== undefined && inputTokens > tariff.maxInputTokens) {
    // O TariffBook não modela faixas por tamanho: fora da faixa, não há limite superior confiável.
    throw new BudgetBlockedError({ reason: "input_above_tariff_tier", estimate: inputTokens, max: tariff.maxInputTokens });
  }
  const upper = req.research ? researchUpperBoundMicros(tariff, inputTokens, req) : upperBoundMicros(tariff, inputTokens, req.maxOutputTokens);

  return { provider, tariff, upper };
}

/**
 * Cabe uma chamada OPCIONAL (nova tentativa, correção) no saldo atual? Consulta sem efeito colateral: a
 * reserva de verdade pausa a execução quando falta verba, o que perderia o trabalho já pago (03/11/2026).
 */
export async function canAfford(deps: GatewayDeps, ctx: StepContext, req: ModelRequest): Promise<boolean> {
  if (deps.mode === "mock") return true;
  try {
    const { provider, tariff, upper } = await reservationFor(deps, req);
    const free = await deps.db.rpc<string | number>("budget_headroom", [ctx.tenantId, ctx.runId, tariff.currency, provider.live === true]);
    return BigInt(free) >= upper;
  } catch (e) {
    if (e instanceof BudgetBlockedError) return false;
    throw e;
  }
}

export async function generate(deps: GatewayDeps, ctx: StepContext, req: ModelRequest): Promise<GatewayResult> {
  await requireStep(deps.db, ctx, "model.generate", req.model.provider);

  if (deps.mode === "mock") {
    const r = await deps.mock.generate(req);
    await deps.db.rpc("record_simulated_usage", [ctx.tenantId, ctx.runId, `mock:${req.model.provider}/${req.model.model}`, r.usage]);
    return { ...r, simulated: true, costMicros: 0n };
  }

  const { provider, tariff, upper } = await reservationFor(deps, req);

  return withRetry(async (attempt) => {
    // Cada tentativa reserva a própria verba: retries consomem o mesmo teto global.
    await requireStep(deps.db, ctx, "model.generate", req.model.provider);
    const res = await deps.db.rpc<{ status: string; reservation_id?: string; reason?: string; scope?: string; replayed?: boolean }>(provider.live ? "reserve_budget_live" : "reserve_budget", [
      ctx.tenantId, ctx.runId, ctx.workerId, `${ctx.runId}:${req.stepKey}:${attempt}`, req.purpose,
      req.model.provider, tariff.version, tariff.currency, upper.toString(),
    ]);
    if (res.status !== "reserved" || !res.reservation_id) {
      throw new ClassifiedError("budget", "permanent", new BudgetBlockedError(res));
    }
    if (res.replayed) {
      // Mesma chave de uma chamada anterior: só segue se a reserva ainda estiver aberta. Reserva já
      // liquidada ou com efeito desconhecido = a chamada já aconteceu; repetir esconderia o custo novo.
      const state = await deps.db.rpc<string | null>("reservation_state", [ctx.tenantId, res.reservation_id]);
      if (state !== "held") throw new ClassifiedError("budget", "permanent", new BudgetBlockedError({ reason: "reserva_ja_encerrada", state }));
    }
    let result: ModelResult;
    try {
      result = await provider.generate(req);
    } catch (e) {
      const kind = e instanceof ClassifiedError ? e.kind : "unknown_effect";
      if (kind === "transient" || kind === "rejected") {
        // Fornecedor recusou antes de processar (sobrecarga ou recusa explícita 4xx): nada a cobrar.
        await deps.db.rpc("release_reservation", [ctx.tenantId, res.reservation_id, kind === "rejected" ? `rejected_by_provider: ${String(e).slice(0, 300)}` : "transient_failure"]);
      } else {
        // Sem prova de que não houve consumo, a reserva continua retida até reconciliar.
        await deps.db.rpc("mark_reservation_unknown", [ctx.tenantId, res.reservation_id, { error: String(e), attempt }]);
      }
      throw e;
    }
    const cost = costMicros(tariff, result.usage);
    const settled = await settleDurably(deps, [ctx.tenantId, res.reservation_id, cost.toString(), {
      ...result.usage, provider_request_id: result.providerRequestId ?? null, model: req.model.model,
      ...(result.research ? { web_search_requests: result.research.webSearchRequests, web_fetch_requests: result.research.webFetchRequests } : {}),
    }]);
    return { ...result, simulated: false, costMicros: cost, overrun: settled?.overrun === true };
  }, deps.retry).catch((e) => {
    if (e instanceof ClassifiedError && e.cause instanceof BudgetBlockedError) throw e.cause;
    throw e;
  });
}
