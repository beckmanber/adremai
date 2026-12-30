import type { TrademarkCheck, TrademarkQuery, TrademarkSearchProvider } from "./types";

// Spike M0 (docs/spikes/naming-dominios.md): em 26/10/2026 o INPI lista uma API
// apenas como previsão (v3, 3º tri/2026, não marcada como entregue) e a busca
// pública pePI é uma interface web. Não automatizamos raspagem do pePI. Até haver
// canal permitido, a consulta INPI é assistida: gera a tarefa e aguarda o registro humano.
export class AssistedInpiSearch implements TrademarkSearchProvider {
  readonly source = "INPI";

  async search(query: TrademarkQuery): Promise<TrademarkCheck> {
    return {
      source: this.source,
      query,
      status: "verificacao_humana_necessaria",
      checkedAt: new Date().toISOString(),
      occurrences: [],
      coverageNote: "Consulta assistida pendente em https://busca.inpi.gov.br/pePI/ (pesquisa de marcas: exata e radical, por classe).",
      method: "consulta_assistida",
    };
  }
}

export class MockTrademarkSearch implements TrademarkSearchProvider {
  constructor(readonly source: string, private readonly conflicts: Record<string, string[]> = {}, private readonly unavailable = false) {}

  async search(query: TrademarkQuery): Promise<TrademarkCheck> {
    const hits = this.conflicts[query.term.toLowerCase()] ?? [];
    return {
      source: this.source,
      query,
      status: this.unavailable ? "fonte_indisponivel" : hits.length ? "ocorrencias_encontradas" : "sem_ocorrencia_nas_consultas",
      checkedAt: new Date().toISOString(),
      occurrences: this.unavailable ? [] : hits.map((mark) => ({ mark })),
      coverageNote: "mock",
      method: "mock",
    };
  }
}
