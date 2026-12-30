import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { driveAgentRun } from "@/lib/agents/driver";
import { EVAL_CASES, EVAL_SUITE_VERSION } from "@/lib/agents/evals/cases";
import { gapConsistency, scoreCase } from "@/lib/agents/evals/score";
import { AGENTS, BENCHMARK_VARIANTS, type AgentDefinition } from "@/lib/agents/registry";
import { createSyntheticCompany, enqueueAgent } from "@/lib/agents/service";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import { ANTHROPIC_TARIFFS, liveProviders } from "@/lib/ai/providers";
import { TariffBook } from "@/lib/billing/tariffs";
import { useTestDb } from "../support/db";
import { createTenant, one } from "../support/fixtures";

// Teste REAL e PAGO com a API da Anthropic, pelo fluxo da plataforma (reserva no teto global de
// IA real, liquidação pelo uso informado, critérios de qualidade). Só com AGENT_LIVE=1,
// ANTHROPIC_API_KEY e a conta 'platform_live' já criada pelo fundador (scripts/agent-lab.mjs live-budget).
// Rode com `npm run test:agent-live` (Supabase de teste: o teto global persiste entre execuções).
// Custo: cada execução Sonnet reserva até US$ 0,05 e cada Haiku até US$ 0,01; o total depende de AGENT_LIVE_MODELS, AGENT_LIVE_CASES e repetições. Calcular e pedir autorização antes.
const LIVE = process.env.AGENT_LIVE === "1" && !!process.env.ANTHROPIC_API_KEY;
const ONLY = process.env.AGENT_LIVE_CASES?.split(",").filter(Boolean);
const REPEAT = Number(process.env.AGENT_LIVE_REPEAT ?? 2);
const REPEAT_CASES = (process.env.AGENT_LIVE_REPEAT_CASES ?? "vago_ia").split(",");
// Modelos avaliados (padrão: só o analista em Sonnet; "haiku" inclui a variante de benchmark).
const MODELS = (process.env.AGENT_LIVE_MODELS ?? "sonnet").split(",");

describe.skipIf(!LIVE)("IA real (Anthropic): avaliação do agente pelo fluxo da plataforma", () => {
  const db = useTestDb();
  // AGENT_LIVE_NO_RETRY=1: nenhuma tentativa adicional automática, nem em erro transitório (autorização de chamada única).
  const retry = process.env.AGENT_LIVE_NO_RETRY === "1" ? { maxRetries: 0 } : undefined;
  const runtime = { gateway: { mode: "real" as const, providers: liveProviders(), mock: new MockModelProvider(), tariffs: new TariffBook(ANTHROPIC_TARIFFS), retry } };

  it("roda os casos sintéticos em Sonnet 5.5 e Haiku 5.5, pontua e grava o relatório", { timeout: 900_000 }, async () => {
    const liveAcc = await db.pool.query("select cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'platform_live' and currency = 'USD'");
    if (!liveAcc.rows[0]) throw new Error("sem teto global de IA real: rode scripts/agent-lab.mjs live-budget com o valor autorizado");
    const t = await createTenant(db.pool, () => db.createUser(), "Avaliação de agente (IA real)");
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 1000000)", [t.tenantId]);
    const actor = { userId: t.owner, email: null };
    const results: object[] = [];
    const cases = EVAL_CASES.filter((c) => !ONLY || ONLY.includes(c.id));
    const defs: AgentDefinition[] = [
      ...(MODELS.includes("sonnet") ? [AGENTS.analista_contexto] : []),
      ...(MODELS.includes("haiku") ? [BENCHMARK_VARIANTS.analista_contexto_haiku] : []),
    ];
    for (const c of cases) {
            // Nome da empresa = nome do contexto (antes, o id do caso aparecia e os modelos o apontavam como inconsistência).
      const companyId = await createSyntheticCompany(db.pool, actor, t.tenantId, String(c.context.nome ?? c.id), c.context);
      const scope = { tenantId: t.tenantId, companyId, role: "owner" };
      // Estado extra do caso (ataques em tarefa aberta ou decisão registrada).
      for (const [i, task] of (c.openTasks ?? []).entries()) {
        await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder)
          values ($1, $2, 'fundador', $3, $4, $5, true)`, [t.tenantId, companyId, `eval:${c.id}:${i}`, task.title, task.kind]);
      }
      for (const d of c.decisions ?? []) {
        await db.pool.query("select public.record_founder_decision($1, $2, $3, $4, $5, null, null)", [t.owner, t.tenantId, companyId, d.topic, d.value]);
      }
      for (const def of defs) {
        const raws: string[] = [];
        const reps = REPEAT_CASES.includes(c.id) ? REPEAT : 1;
        for (let i = 0; i < reps; i++) {
          const r = await enqueueAgent(db.pool, actor, scope, def, c.objective, `eval:${c.id}:${def.id}:${i}:${randomUUID()}`);
          const started = Date.now();
          await driveAgentRun(db.pool, t.tenantId, r.run_id, { workerId: `live-eval-${randomUUID()}`, runtime });
          const a = await one<Record<string, never>>(db.pool, "select * from public.agent_runs where run_id = $1", [r.run_id]);
          const raw = JSON.stringify(a.result ?? {});
          raws.push((a.result as { bruto?: string } | null)?.bruto ?? raw);
          const score = scoreCase(c, (a.result as { bruto?: string } | null)?.bruto ?? raw, { costMicros: BigInt(a.cost_micros), capMicros: def.perRunCapMicros });
          // O executor já pontuou com o mesmo critério; o diagnóstico de conteúdo vem dele (a.quality.diagnostico).
          results.push({ case: c.id, agent: def.id, model: def.model.model, rep: i, status: a.status, ms: Date.now() - started, cost_micros: a.cost_micros,
            usage: a.usage, quality: a.quality, eval: { passed: score.passed, checks: score.checks, gapRecall: score.gapRecall }, result: a.result });
          expect(BigInt(a.cost_micros)).toBeLessThanOrEqual(def.perRunCapMicros);
          // Falha de integração (chave, workspace, rede) não é avaliação: interrompe para não gastar à toa.
          if (a.status === "falhou") throw new Error(`execução falhou (${c.id}/${def.id}): ${String(a.error)}`);
        }
        if (raws.length > 1) results.push({ case: c.id, agent: def.id, consistency: gapConsistency(raws) });
      }
    }
    const after = await one(db.pool, "select cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'platform_live' and currency = 'USD'");
    const dir = join(__dirname, "..", "..", "docs", "evals");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `agente-${new Date().toISOString().slice(0, 19).replaceAll(":", "")}.json`);
    writeFileSync(file, JSON.stringify({ suite: EVAL_SUITE_VERSION, at: new Date().toISOString(), live_before: liveAcc.rows[0], live_after: after, results }, null, 2));
    process.stderr.write(`AGENT_EVAL ${file}\n`);
  });
});
