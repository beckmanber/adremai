import { TariffBook, type Tariff } from "../billing/tariffs";
import { providerMode } from "../config";
import type { GatewayDeps } from "./gateway";
import { MockModelProvider } from "./mock-provider";
import { AnthropicProvider } from "./anthropic-provider";
import type { ModelProvider } from "./types";

// Configuração dos provedores reais. A chave fica só no ambiente do servidor/worker: nunca
// entra em prompt, log, checkpoint, banco ou bundle. Sem chave, nenhum provedor real existe.

/**
 * Tarifas oficiais (https://platform.claude.com/docs/en/about-claude/pricing), conferidas em
 * 28/10/2026, por 1 milhão de tokens, processamento global padrão (sem inference_geo, sem fast mode).
 * Gravação de cache de 5 minutos = 1,25× a entrada; leitura em Sonnet/Opus 5.5 = 0,05× a entrada.
 * Busca na web: US$ 10 por 1.000 buscas (10.000 micros por busca), além dos tokens do conteúdo
 * encontrado; web fetch e a execução de código da filtragem dinâmica não têm tarifa própria.
 * Reconferir antes de mudar e registrar nova versão; nunca tratar como preço eterno.
 */
const SEARCH = 10_000n;
export const ANTHROPIC_TARIFFS: Tariff[] = [
  { version: "anthropic-2026-10-28", provider: "anthropic", model: "claude-sonnet-5-5", currency: "USD",
    inputPerMTok: 2_000_000n, cachedInputPerMTok: 100_000n, cacheWritePerMTok: 2_500_000n, outputPerMTok: 10_000_000n, webSearchPerUseMicros: SEARCH },
  // Haiku 5.5 muda de preço acima de 100 mil tokens de prompt: o gateway recusa reservar acima da faixa.
  { version: "anthropic-2026-10-28", provider: "anthropic", model: "claude-haiku-5-5", currency: "USD",
    inputPerMTok: 100_000n, cachedInputPerMTok: 10_000n, cacheWritePerMTok: 125_000n, outputPerMTok: 500_000n, maxInputTokens: 100_000, webSearchPerUseMicros: SEARCH },
  { version: "anthropic-2026-10-28", provider: "anthropic", model: "claude-opus-5-5", currency: "USD",
    inputPerMTok: 4_000_000n, cachedInputPerMTok: 200_000n, cacheWritePerMTok: 5_000_000n, outputPerMTok: 20_000_000n, webSearchPerUseMicros: SEARCH },
];

export function liveProviders(env: Record<string, string | undefined> = process.env): Record<string, ModelProvider> {
  const out: Record<string, ModelProvider> = {};
  if (env.ANTHROPIC_API_KEY) {
    // SDK oficial: saída estruturada nativa, thinking e effort controlados (ADR 0010).
    out.anthropic = AnthropicProvider.fromKey(env.ANTHROPIC_API_KEY, env.ANTHROPIC_WORKSPACE_ID?.trim() || undefined);
  }
  return out;
}

/** Modo do ambiente: mock por padrão; real só com ADREMAI_PROVIDER_MODE=real, chave e teto no banco. */
export function defaultGateway(env: Record<string, string | undefined> = process.env): Omit<GatewayDeps, "db"> {
  const mode = providerMode(env);
  return { mode, providers: mode === "real" ? liveProviders(env) : {}, mock: new MockModelProvider(), tariffs: new TariffBook(ANTHROPIC_TARIFFS) };
}

/**
 * IA real SÓ para o laboratório de agentes (empresas fictícias): ADREMAI_AGENT_LAB_MODE=real.
 * O resto do app (fluxo de criação, construção, rotinas) continua no modo geral (mock por padrão),
 * para que nenhum outro clique consuma a verba autorizada para o laboratório.
 */
function agentLabMode(env: Record<string, string | undefined> = process.env) {
  return env.ADREMAI_AGENT_LAB_MODE === "real" ? "real" : providerMode(env);
}

export function agentLabGateway(env: Record<string, string | undefined> = process.env): Omit<GatewayDeps, "db"> {
  return defaultGateway({ ...env, ADREMAI_PROVIDER_MODE: agentLabMode(env) });
}

/** O que a tela pode saber: modo do laboratório e se há provedor configurado (nunca a chave). */
export function providerStatus(env: Record<string, string | undefined> = process.env) {
  return { mode: agentLabMode(env), anthropicConfigured: Boolean(env.ANTHROPIC_API_KEY) };
}
