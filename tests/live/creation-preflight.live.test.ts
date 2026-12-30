import { describe, expect, it } from "vitest";
import { CREATION_AGENTS, researchPrompt, synthesisPrompt } from "@/lib/agents/creation/agents";
import { AnthropicProvider } from "@/lib/ai/anthropic-provider";
import type { ModelRequest } from "@/lib/ai/types";

// Verificação GRATUITA (endpoint de contagem de tokens): a API aceita as ferramentas de pesquisa,
// o raciocínio e os cinco schemas de saída dos agentes de criação, sem gerar nada. Só com CREATION_PREFLIGHT=1.
const ON = process.env.CREATION_PREFLIGHT === "1" && !!process.env.ANTHROPIC_API_KEY;

describe.skipIf(!ON)("pré-verificação gratuita dos agentes de criação", () => {
  it("pesquisa e síntese de cada agente são aceitas pela API", { timeout: 120_000 }, async () => {
    const p = AnthropicProvider.fromKey(process.env.ANTHROPIC_API_KEY!, process.env.ANTHROPIC_WORKSPACE_ID?.trim() || undefined);
    const input = { companyName: "Teste (fictícia)", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-10-28",
      angle: { setor: "logística e entregas", cliente: "pequenas e médias empresas", modelo: "assinatura (SaaS)" } };
    const out: Record<string, number> = {};
    for (const a of Object.values(CREATION_AGENTS)) {
      const base = { stepKey: "x", purpose: "x", model: a.model, thinking: a.thinking, effort: a.effort, inputTokensEstimate: 0 } as const;
      const research: ModelRequest = { ...base, system: a.researchSystem, prompt: researchPrompt(a, input, 0, ""), maxOutputTokens: a.researchMaxOutputTokens, research: a.research };
      const synth: ModelRequest = { ...base, system: a.system, prompt: synthesisPrompt(input, "nota [E1]", [], [], []), maxOutputTokens: a.synthesisMaxOutputTokens, outputSchema: a.contract.jsonSchema };
      out[`${a.id}:pesquisa`] = await p.countInputTokens(research);
      out[`${a.id}:sintese`] = await p.countInputTokens(synth);
    }
    console.log(JSON.stringify(out, null, 2));
    expect(Object.values(out).every((n) => n > 0)).toBe(true);
  });
});
