// Triagem de nomes (§4.4). Três resultados separados: sinais de conflito de marca,
// situação de domínio/identificadores e adequação estratégica. Nenhum resultado
// desta camada significa "nome juridicamente liberado".

export type TrademarkQuery = {
  term: string;
  kind: "exata" | "radical" | "fonetica" | "variante";
  niceClasses: number[];
};

export type TrademarkCheckStatus =
  | "ocorrencias_encontradas"
  | "sem_ocorrencia_nas_consultas"
  | "fonte_indisponivel"
  | "verificacao_humana_necessaria";

export type TrademarkCheck = {
  source: "INPI" | "WIPO" | string;
  query: TrademarkQuery;
  status: TrademarkCheckStatus;
  checkedAt: string;
  occurrences: { mark: string; process?: string; niceClass?: number; situation?: string; holder?: string }[];
  coverageNote: string;
  method: "api_oficial" | "api_terceiro_licenciada" | "consulta_assistida" | "mock";
};

export interface TrademarkSearchProvider {
  readonly source: string;
  search(q: TrademarkQuery): Promise<TrademarkCheck>;
}

export type TrademarkRisk = "conflito_provavel" | "inconclusivo" | "sem_sinal_nas_consultas_realizadas";

/**
 * Consolida as consultas de um finalista. Qualquer lacuna (fonte indisponível,
 * verificação pendente ou classe sem consulta) torna o resultado inconclusivo.
 */
export function summarizeTrademark(checks: TrademarkCheck[], requiredClasses: number[]): {
  risk: TrademarkRisk;
  gaps: string[];
  disclaimer: string;
} {
  const gaps: string[] = [];
  const covered = new Set(checks.filter((c) => c.status !== "fonte_indisponivel").flatMap((c) => c.query.niceClasses));
  for (const cls of requiredClasses) if (!covered.has(cls)) gaps.push(`classe ${cls} sem consulta concluída`);
  for (const c of checks) {
    if (c.status === "fonte_indisponivel") gaps.push(`${c.source}: fonte indisponível para "${c.query.term}" (${c.query.kind})`);
    if (c.status === "verificacao_humana_necessaria") gaps.push(`${c.source}: verificação humana pendente para "${c.query.term}"`);
    if (c.method === "mock") gaps.push(`${c.source}: resultado simulado (mock), sem valor de triagem`);
  }
  const kinds = new Set(checks.map((c) => c.query.kind));
  for (const k of ["exata", "radical"] as const) if (!kinds.has(k)) gaps.push(`busca ${k} não realizada`);

  const risk: TrademarkRisk = checks.some((c) => c.status === "ocorrencias_encontradas")
    ? "conflito_provavel"
    : gaps.length > 0 ? "inconclusivo" : "sem_sinal_nas_consultas_realizadas";
  return {
    risk,
    gaps,
    disclaimer: "Triagem preliminar. Ausência de ocorrência nas consultas realizadas não significa que o nome esteja livre ou registrável; a decisão é do INPI e pode exigir especialista.",
  };
}
