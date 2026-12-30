import { createHash } from "node:crypto";

// Planejador do fluxo de criação até a prévia (§4.2, §5). Função pura: o próximo
// passo deriva do estado persistido (entregas válidas, decisões vigentes, execuções
// e mandato). Retomar, refazer após invalidação e continuar após pausa usam o mesmo cálculo.

export type ArtifactKind = "estrategia" | "pesquisa" | "nome" | "marca" | "voz_textos" | "produto" | "lancamento" | "aquisicao" | "roadmap" | "perfil" | "missao" | "design";
export type DecisionTopic = "ideia" | "publico" | "oferta" | "nome" | "direcao_visual" | "voz";
export type Phase = "discovery" | "research" | "naming" | "branding" | "copy" | "building" | "reviewing";

const PIPELINE: { phase: Phase; produces: ArtifactKind[] }[] = [
  { phase: "discovery", produces: ["estrategia"] },
  { phase: "research", produces: ["pesquisa"] },
  { phase: "naming", produces: ["nome"] },
  { phase: "branding", produces: ["marca"] },
  { phase: "copy", produces: ["voz_textos", "aquisicao"] },
  { phase: "building", produces: ["produto"] },
  { phase: "reviewing", produces: [] },
];

/** Fases internas cobertas pelo mandato de criação até a prévia: sem deploy nem anúncios. */
export const INTERNAL_PHASES: Phase[] = PIPELINE.map((p) => p.phase);

const ACTIVE_RUN_STATES = ["draft", "queued", "running", "awaiting_approval", "paused", "budget_blocked", "cancel_requested"] as const;

/** Data como Date, texto ISO ou milissegundos desde a época. */
type Instant = string | number | Date;

export type Snapshot = {
  artifacts: { id: string; kind: string; status: string; created_at: Instant }[];
  decisions: { id: string; topic: string; status: string }[];
  runs: { id: string; phase: string; state: string; created_at: Instant; updated_at: Instant; idempotency_key?: string; purpose?: string }[];
  mandate: { id: string; scope: { phases: string[]; tools: string[] }; granted_by: string } | null;
  /** Fundador pausou o trabalho da empresa (companies.work_hold). */
  onHold?: boolean;
};

export type NextStep =
  | { kind: "sem_mandato" }
  | { kind: "em_espera" }
  | { kind: "execucao_ativa"; runId: string; phase: string; state: string }
  | { kind: "aguardando_decisao"; topic: DecisionTopic }
  | { kind: "fora_do_mandato"; phase: Phase }
  | { kind: "executar"; phase: Phase; inputsKey: string }
  | { kind: "concluido" };

const time = (v: Instant) => new Date(v).getTime();

export function computeNext(s: Snapshot): NextStep {
  const active = s.runs
    .filter((r) => (ACTIVE_RUN_STATES as readonly string[]).includes(r.state))
    .sort((x, y) => time(y.created_at) - time(x.created_at))[0];
  if (active) return { kind: "execucao_ativa", runId: active.id, phase: active.phase, state: active.state };
  if (s.onHold) return { kind: "em_espera" };
  if (!s.mandate) return { kind: "sem_mandato" };

  const valid = s.artifacts.filter((a) => a.status === "valido");
  const has = (k: string) => valid.some((a) => a.kind === k);
  const current = (t: string) => s.decisions.some((d) => d.topic === t && d.status === "vigente");
  const canDelegate = s.mandate.scope.tools.includes("decision.delegate");
  const inScope = (p: Phase) => s.mandate!.scope.phases.includes(p);

  if (!current("ideia") && !canDelegate) return { kind: "aguardando_decisao", topic: "ideia" };

  for (const step of PIPELINE) {
    if (step.phase === "reviewing") {
      const lastChange = Math.max(0, ...valid.map((a) => time(a.created_at)));
      const reviewed = s.runs.some((r) => r.phase === "reviewing" && r.state === "succeeded" && time(r.updated_at) >= lastChange);
      if (reviewed) break;
    } else if (step.produces.every(has)) {
      // O nome escolhido é uma decisão: sem delegação, quem decide é o fundador.
      if (step.phase === "naming" && !current("nome")) {
        if (!canDelegate) return { kind: "aguardando_decisao", topic: "nome" };
      } else {
        continue;
      }
    }
    if (!inScope(step.phase)) return { kind: "fora_do_mandato", phase: step.phase };
    return { kind: "executar", phase: step.phase, inputsKey: inputsKey(s) };
  }
  return { kind: "concluido" };
}

/** Versão das entradas: muda quando qualquer entrega válida ou decisão vigente muda. */
function inputsKey(s: Snapshot): string {
  const parts = [
    ...s.artifacts.filter((a) => a.status === "valido").map((a) => `a:${a.id}`),
    ...s.decisions.filter((d) => d.status === "vigente").map((d) => `d:${d.id}`),
  ].sort();
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 16);
}

/**
 * Novas tentativas automáticas de uma etapa do fluxo (fundador, 11/12/2026: "o cliente nunca deveria saber que teve
 * um erro no onboarding" nem clicar para recomeçar). Etapa reprovada ou com falha volta a rodar sozinha, até este
 * limite, sempre dentro do teto do mandato (sem verba, o banco pausa; nada de qualidade rebaixada).
 */
export const MAX_AUTO_RETRIES = 3;

/** Execuções do fluxo (não a construção) que falharam nesta etapa. */
export function failedAttempts(runs: { phase: string; state: string; purpose?: string }[], phase: string): number {
  return runs.filter((r) => r.phase === phase && (r.purpose ?? "pipeline") === "pipeline" && r.state === "failed").length;
}
