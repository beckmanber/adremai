import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { estimateTokens, renderAgentPrompt } from "@/lib/agents/context";
import { EVAL_CASES } from "@/lib/agents/evals/cases";
import { caseContext } from "@/lib/agents/evals/score";
import { getAgent, promptHash } from "@/lib/agents/registry";
import { AGENT_OUTPUT_JSON_SCHEMA } from "@/lib/agents/schema";
import { AnthropicProvider } from "@/lib/ai/anthropic-provider";
import { ANTHROPIC_TARIFFS } from "@/lib/ai/providers";
import type { ModelRequest } from "@/lib/ai/types";
import { upperBoundMicros } from "@/lib/billing/tariffs";

// Verificação prévia GRATUITA (POST /v1/messages/count_tokens, "free to use" na documentação oficial):
// monta exatamente o pedido da chamada paga (mesmo construtor do adaptador), confirma que a API aceita
// modelo, schema, thinking e effort, e mede a entrada exata para fixar o orçamento ANTES de gastar.
// Não gera texto e não chama messages.create. Só com AGENT_PREFLIGHT=1 e ANTHROPIC_API_KEY.
const ON = process.env.AGENT_PREFLIGHT === "1" && !!process.env.ANTHROPIC_API_KEY;
const CASE = process.env.AGENT_PREFLIGHT_CASE ?? "completo_saas";
const AGENT = process.env.AGENT_PREFLIGHT_AGENT ?? "analista_contexto";

describe.skipIf(!ON)("verificação prévia gratuita da chamada real", () => {
  it("API aceita o pedido; entrada exata e limite superior de custo calculados", async () => {
    const c = EVAL_CASES.find((x) => x.id === CASE)!;
    const def = getAgent(AGENT)!;
    const prompt = renderAgentPrompt(caseContext(c), c.objective);
    const req: ModelRequest = {
      stepKey: "preflight", purpose: "preflight", model: def.model, system: def.system, prompt, maxOutputTokens: def.maxOutputTokens,
      inputTokensEstimate: estimateTokens(def.system, prompt, JSON.stringify(AGENT_OUTPUT_JSON_SCHEMA)),
      outputSchema: AGENT_OUTPUT_JSON_SCHEMA, thinking: def.thinking, effort: def.effort,
    };
    const provider = AnthropicProvider.fromKey(process.env.ANTHROPIC_API_KEY!, process.env.ANTHROPIC_WORKSPACE_ID?.trim() || undefined);
    const exact = await provider.countInputTokens(req);
    const tariff = ANTHROPIC_TARIFFS.find((t) => t.model === def.model.model)!;
    const report = {
      at: new Date().toISOString(), case: c.id, agent: `${def.id}@${def.version}`, prompt_hash: promptHash(def), model: def.model.model,
      request: { ...AnthropicProvider.buildRequest(req), system: `[${def.system.length} caracteres]`, messages: `[prompt de ${prompt.length} caracteres]`,
        output_config: { effort: def.effort, format: "json_schema (AGENT_OUTPUT_JSON_SCHEMA)" }, max_tokens: def.maxOutputTokens },
      input_tokens_exatos: exact,
      input_tokens_estimados_para_reserva: req.inputTokensEstimate,
      // Igual ao gateway: reserva pelo maior entre estimativa e contagem exata.
      reserva_maxima_micros: upperBoundMicros(tariff, Math.max(req.inputTokensEstimate, exact), def.maxOutputTokens).toString(),
      custo_maximo_com_entrada_exata_micros: upperBoundMicros(tariff, exact, def.maxOutputTokens).toString(),
      teto_por_execucao_micros: def.perRunCapMicros.toString(),
      tarifa: tariff.version,
    };
    const dir = join(__dirname, "..", "..", "docs", "evals");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `preflight-${c.id}-${new Date().toISOString().slice(0, 19).replaceAll(":", "")}.json`);
    writeFileSync(file, JSON.stringify(report, null, 2));
    process.stderr.write(`AGENT_PREFLIGHT ${file}\n`);
    expect(BigInt(report.reserva_maxima_micros)).toBeLessThanOrEqual(def.perRunCapMicros);
  });
});
