import { creationEconomy, type CreationEconomy } from "./agents/creation/economy";

// Modo de provedores. Consumo real só com ativação explícita, teto configurado
// no banco e tarifa conhecida; caso contrário, mocks (CLAUDE.md, §13.3).
export type ProviderMode = "mock" | "real";

export function providerMode(env: Record<string, string | undefined> = process.env): ProviderMode {
  return env.ADREMAI_PROVIDER_MODE === "real" ? "real" : "mock";
}

/**
 * Economias do onboarding, fase 1 (27/11/2026): só as três chaves, lidas aqui para que o código dos
 * agentes nunca toque o ambiente (fronteira testada em tests/unit/agents.test.ts).
 */
export function creationEconomyFromEnv(env: Record<string, string | undefined> = process.env): CreationEconomy {
  return creationEconomy(env);
}
