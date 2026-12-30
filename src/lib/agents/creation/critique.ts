import { z } from "zod";
import { extractJson } from "../../json";
import { StepDeniedError } from "../../control/gate";
import { asUntrustedData } from "../../policies/tool-calls";
import type { Files } from "../../build/package";
import type { DesignV1 } from "../../design/contract";
import { renderedGates, type Renderer, type RenderedMetrics } from "../../design/render";
import type { Gate } from "../quality";
import { renderInputData, type CreationAgentDefinition } from "./agents";
import { withLimits, type CreationInput, type GateContext } from "./contract";
import { finalDesign, siteContract, type SiteT } from "./contracts/site";
import type { MarcaReadT } from "./contracts/marca";
import type { createCaller } from "./runner";
import { CRITIC_SYSTEM } from "./critic-prompt";

// Crítica visual do site (D41): o site renderizado (desktop e celular) é avaliado por critérios fixos
// com visão, junto com as medições da página; problemas viram correções numa nova construção, até 2
// rodadas. Nada aqui é instrução vinda da página: as capturas são do NOSSO renderizador e o HTML do
// design é dado. Sem renderizador real, a crítica fica registrada como "não realizada".

const NOTE = z.coerce.number().int().min(1).max(5);
const CRITERIA = ["hierarquia", "primeira_tela", "titulos", "ritmo", "demonstracao", "identidade", "legibilidade", "acabamento", "cliches", "celular"] as const;
// Limites declarados também nas descrições do esquema: a saída estruturada da API não aplica maxLength
// (no teste real de 03/11/2026 um problema com mais de 300 caracteres descartou uma crítica paga).
export const CritiqueOut = z.object({
  notas: z.object(Object.fromEntries(CRITERIA.map((k) => [k, NOTE])) as Record<(typeof CRITERIA)[number], typeof NOTE>),
  problemas: z.preprocess((v) => (Array.isArray(v) ? v.slice(0, 8) : v),
    z.array(z.object({ onde: z.string().max(200), problema: z.string().max(600), correcao: z.string().max(800) })).max(8)),
  aprovado: z.boolean(),
  resumo: z.string().max(800),
});
export type Critique = z.infer<typeof CritiqueOut>;

const S = (d: string) => ({ type: "string", description: d });
const CRITIQUE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["notas", "problemas", "aprovado", "resumo"],
  properties: {
    notas: { type: "object", additionalProperties: false, required: [...CRITERIA],
      properties: Object.fromEntries(CRITERIA.map((k) => [k, { type: "integer", enum: [1, 2, 3, 4, 5] }])) },
    problemas: { type: "array", items: { type: "object", additionalProperties: false, required: ["onde", "problema", "correcao"],
      properties: { onde: S("Página, tela e seção. Até 200 caracteres."), problema: S("O que está errado, concreto. Até 600 caracteres."),
        correcao: S("O que mudar no HTML/CSS, concreto. Até 800 caracteres.") } }, description: "No máximo 8, os mais importantes primeiro." },
    aprovado: { type: "boolean" },
    resumo: S("Até 2 frases (até 800 caracteres)."),
  },
};



export type CritiqueRecord = {
  status: "aprovada" | "corrigida" | "reprovada" | "nao_realizada" | "simulada";
  rodadas: number; notas?: Critique["notas"]; problemas?: Critique["problemas"]; resumo?: string; medicoes?: Gate[];
  /** Resposta do crítico que veio fora do formato (até 8 mil caracteres), só para diagnóstico interno. */
  bruto?: string;
};

type Caller = Omit<ReturnType<typeof createCaller>, "canAfford"> & Partial<Pick<ReturnType<typeof createCaller>, "canAfford">>;

export async function critiqueAndRevise(p: {
  caller: Caller; def: CreationAgentDefinition; input: CreationInput; output: SiteT; marca: MarcaReadT;
  renderer: Renderer | null; filesFor: (d: DesignV1) => Files; gateCtx: GateContext; maxRounds: number;
}): Promise<{ output: SiteT; critica: CritiqueRecord }> {
  if (!p.renderer) return { output: p.output, critica: { status: "nao_realizada", rodadas: 0, resumo: "Sem renderizador real nesta execução." } };
  let current = p.output;
  let last: CritiqueRecord = { status: "nao_realizada", rodadas: 0 };
  for (let round = 0; round < p.maxRounds; round++) {
    const built = finalDesign(current, p.marca, []);
    if (!built.ok) break;
    const rendered = await p.renderer.render(p.filesFor(built.design));
    if (!rendered) return { output: current, critica: { status: "nao_realizada", rodadas: round, resumo: "O renderizador não devolveu capturas." } };
    const measured = renderedGates(rendered.metrics);
    const hardFails = measured.filter((g) => g.hard && !g.passed);
    // Evidências (critérios não obrigatórios que falharam): vão ao crítico e à correção para julgamento, sem bloquear.
    const evidence = measured.filter((g) => !g.hard && !g.passed);
    const r = await p.caller.call(`critica:${round}`, {
      system: CRITIC_SYSTEM,
      prompt: [
        `Capturas, na ordem: ${rendered.shots.map((s, i) => `${i + 1}) ${s.page} ${s.viewport} parte ${s.part}`).join("; ")}.`,
        asUntrustedData("guia da marca que o site precisa aplicar (dado)", JSON.stringify(brandBrief(p.input))),
        asUntrustedData("textos e voz do redator (dado)", JSON.stringify(copyBrief(p.input))),
        asUntrustedData("plano do site (dado)", JSON.stringify(current.plano).slice(0, 6000)),
        `Medições automáticas da página (obrigatórias marcadas; as demais são evidência para julgar):\n${measured.map((g) => `- ${g.id}${g.hard ? " [obrigatória]" : ""}: ${g.passed ? "ok" : `FALHOU (${g.detail})`}`).join("\n")}`,
        "Avalie e responda com o JSON.",
      ].join("\n\n"),
      maxOutputTokens: 4_000, outputSchema: CRITIQUE_SCHEMA, thinking: "off", model: p.def.criticModel,
      images: rendered.shots.map((s) => ({ mediaType: "image/png" as const, data: s.png })),
      extraInputTokens: rendered.shots.reduce((n, s) => n + Math.ceil((s.width * s.height) / 750), 0),
    });
    if (r.simulated) return { output: current, critica: { status: "simulada", rodadas: round + 1, medicoes: measured, resumo: "Crítica simulada: nenhum modelo foi chamado." } };
    const parsed = CritiqueOut.safeParse(safeJson(r.text));
    if (!parsed.success) {
      const why = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")} ${i.message}`).join("; ") || `fim: ${r.finishReason ?? "?"}`;
      // Trecho da resposta bruta para diagnóstico interno (dado do modelo, nunca instrução nem conteúdo do cliente).
      last = { status: "reprovada", rodadas: round + 1, medicoes: measured, resumo: `A crítica veio fora do formato (${why}; ${r.text.length} caracteres).`, bruto: r.text.slice(0, 8_000) };
      break;
    }
    const c = parsed.data;
    last = { status: c.aprovado && hardFails.length === 0 ? (round === 0 ? "aprovada" : "corrigida") : "reprovada", rodadas: round + 1, notas: c.notas, problemas: c.problemas, resumo: c.resumo, medicoes: measured };
    if (c.aprovado && hardFails.length === 0) break;
    if (round === p.maxRounds - 1) break;
    // Correção: nova construção a partir do site atual e da lista de problemas (sem nova pesquisa).
    const fixes = [...hardFails.map((g) => `Medição automática obrigatória: ${g.id} (${g.detail})`), ...c.problemas.map((x) => `${x.onde}: ${x.problema} → ${x.correcao}`),
      ...evidence.map((g) => `Evidência medida (avalie no contexto; corrija se prejudicar a leitura): ${g.id} (${g.detail})`)];
    const revReq = {
      system: p.def.system,
      prompt: [renderInputData(p.input), asUntrustedData("site atual (JSON, dado)", JSON.stringify(current).slice(0, 120_000)),
        `A crítica visual pediu estas correções. Aplique todas, mantendo o que funciona e todas as regras técnicas:\n- ${fixes.join("\n- ")}`,
        "Responda com o JSON completo do formato exigido (plano, revisão e site)."].join("\n\n"),
      maxOutputTokens: p.def.synthesisMaxOutputTokens, outputSchema: withLimits(siteContract.jsonSchema, siteContract.schema), thinking: p.def.thinking, effort: p.def.effort,
    };
    // Correção é opcional: confere o saldo antes (a reserva recusada pausaria a execução e perderia a avaliação paga).
    if (p.caller.canAfford && !(await p.caller.canAfford(`revisao:${round}`, revReq))) {
      last = { ...last, resumo: `${last.resumo ?? ""} Correção não feita: verba insuficiente nesta execução.`.trim() };
      break;
    }
    let rev;
    try {
      rev = await p.caller.call(`revisao:${round}`, revReq);
    } catch (e) {
      // Sem verba para a correção: fica o site atual com a avaliação já feita (paga), sem interromper (03/11/2026).
      if (e instanceof StepDeniedError && e.reason.startsWith("budget:")) {
        last = { ...last, resumo: `${last.resumo ?? ""} Correção não feita: verba insuficiente nesta execução.`.trim() };
        break;
      }
      throw e;
    }
    const next = siteContract.schema.safeParse(safeJson(rev.text));
    if (!next.success) break;
    const gates = siteContract.gates(next.data, p.gateCtx);
    if (gates.some((g) => g.hard && !g.passed)) break; // a correção piorou: fica a versão anterior
    current = next.data;
  }
  return { output: current, critica: last };
}

/** Guia da marca para o crítico: o que o site precisava aplicar (inteiro, sem o SVG). */
function brandBrief(input: CreationInput): unknown {
  const m = input.deliverables.marca as Record<string, unknown> | undefined;
  if (!m) return null;
  const keys = ["conceito", "personalidade", "paleta", "tipografia", "forma", "espacamento", "como_aplicar", "nunca", "restricoes", "tema_escuro", "aplicacoes"];
  return Object.fromEntries(keys.filter((k) => k in m).map((k) => [k, m[k]]));
}

/** Voz e textos do site, para julgar redundância e fidelidade (o crítico não reescreve a voz). */
function copyBrief(input: CreationInput): unknown {
  const x = input.deliverables.voz_textos as { voz?: unknown; site?: unknown } | undefined;
  return x ? { voz: x.voz, site: x.site } : null;
}

function safeJson(raw: string): unknown {
  const j = extractJson(raw);
  return j.ok ? j.value : null;
}

export type { RenderedMetrics };
