import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CREATION_AGENTS } from "@/lib/agents/creation/agents";
import { CREATION_EVAL_CASES, CREATION_EVAL_SUITE, scoreCreationCase } from "@/lib/agents/creation/evals";
import { driveCreationAgentRun, enqueueCreationAgent } from "@/lib/agents/creation/lab";
import { createSyntheticCompany } from "@/lib/agents/service";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import { ANTHROPIC_TARIFFS, liveProviders } from "@/lib/ai/providers";
import { TariffBook } from "@/lib/billing/tariffs";
import { driveBuildRun } from "@/lib/build/driver";
import { previewTicket, rebuild, requestPreview } from "@/lib/build/service";
import { drivePipeline } from "@/lib/pipeline/driver";
import { LocalRenderer } from "@/lib/design/local-renderer";
import { useTestDb } from "../support/db";
import { createTenant, one } from "../support/fixtures";

// B2 (marco B): avaliação REAL e PAGA dos agentes de criação com pesquisa na web, pelo fluxo da
// plataforma (reserva no teto global de IA real, liquidação pelo uso informado, critérios do código).
// Só com CREATION_LIVE=1, ANTHROPIC_API_KEY e o teto 'platform_live' ajustado pelo fundador com o
// valor AUTORIZADO para o B2. Roda os casos da suíte e, com CREATION_LIVE_ONBOARDINGS=n, n
// onboardings fictícios completos (dado) até o escopo do site. Grava o relatório em docs/evals.
// Nunca rodar sem a autorização expressa do fundador para o valor.
const LIVE = process.env.CREATION_LIVE === "1" && !!process.env.ANTHROPIC_API_KEY;
const ONLY = process.env.CREATION_LIVE_CASES?.split(",").filter(Boolean);
const ONBOARDINGS = Number(process.env.CREATION_LIVE_ONBOARDINGS ?? 0);
// Conta do fundador: os resultados ficam no workspace dele (empresas fictícias "B2 · …") para revisão visual.
const OWNER = process.env.CREATION_LIVE_OWNER_EMAIL;
// Construção real do site dos onboardings na E2B (exige ADREMAI_SANDBOX_MODE=e2b) com teto por empresa.
const BUILD_CAP_MICROS = Number(process.env.CREATION_LIVE_BUILD_CAP_MICROS ?? 0);

describe.skipIf(!LIVE)("IA real (Anthropic): agentes de criação com pesquisa na web", () => {
  const db = useTestDb();
  const gateway = { mode: "real" as const, providers: liveProviders(), mock: new MockModelProvider(), tariffs: new TariffBook(ANTHROPIC_TARIFFS), retry: { maxRetries: 0 } };

  it("casos da suíte e onboardings completos, com relatório", { timeout: 7_200_000 }, async () => {
    const before = await one(db.pool, "select cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'platform_live' and currency = 'USD'");
    if (!before) throw new Error("sem teto global de IA real: ajuste com o valor autorizado (scripts/agent-lab.mjs live-budget)");
    let t: { owner: string; tenantId: string };
    if (OWNER) {
      const u = await one<{ id: string; tenant_id: string }>(db.pool, `select u.id, m.tenant_id from auth.users u join public.memberships m on m.user_id = u.id and m.role = 'owner'
        where lower(u.email) = lower($1) order by m.created_at limit 1`, [OWNER]);
      if (!u) throw new Error("conta do fundador não encontrada");
      t = { owner: u.id, tenantId: u.tenant_id };
    } else {
      t = await createTenant(db.pool, () => db.createUser(), "Avaliação dos agentes de criação (IA real)");
      await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 20000000)", [t.tenantId]);
    }
    const actor = { userId: t.owner, email: null };
    const today = new Date().toISOString().slice(0, 10);
    const results: object[] = [];

    for (const c of CREATION_EVAL_CASES.filter((x) => !ONLY || ONLY.includes(x.id))) {
      const def = CREATION_AGENTS[c.agent];
      const companyId = await createSyntheticCompany(db.pool, actor, t.tenantId, `B2 · ${c.title}`, {});
      await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, companyId]);
      const q = await enqueueCreationAgent(db.pool, actor, { tenantId: t.tenantId, companyId }, def, `avaliação ${c.id}`, `eval:${c.id}:${randomUUID()}`);
      const started = Date.now();
      const r = await driveCreationAgentRun(db.pool, t.tenantId, q.run_id, def, { ...c.input, dataClass: "sintetica", today }, { workerId: `live-${randomUUID()}`, gateway, recordArtifact: true });
      const a = await one<Record<string, unknown>>(db.pool, "select status, cost_micros, model_calls, usage, quality, result, error from public.agent_runs where run_id = $1", [q.run_id]);
      results.push({ case: c.id, agent: def.id, model: def.model.model, ms: Date.now() - started, ...a, eval: r ? scoreCreationCase(c, r) : null });
      expect(BigInt(String(a.cost_micros))).toBeLessThanOrEqual(def.perRunCapMicros);
      if (a.status === "falhou" && /budget|rejected|401|403/.test(String(a.error))) throw new Error(`integração falhou (${c.id}): ${String(a.error)}`);
    }

    // Retomada de um onboarding existente ("Tentar de novo"): mesma empresa, nova chave, sem duplicar o que já foi aceito.
    const RESUME = process.env.CREATION_LIVE_RESUME_COMPANY;
    if (RESUME) {
      const target = { tenantId: t.tenantId, companyId: RESUME };
      const started = Date.now();
      const out = await drivePipeline(db.pool, target, { workerId: `live-resume-${randomUUID()}`, gateway, maxSteps: 40, retryNonce: randomUUID(),
        renderer: process.env.SITE_RENDER_LOCAL === "1" ? new LocalRenderer() : null });
      const build = await one(db.pool, "select b.status, b.execution, b.failure, b.report -> 'verify' as verify, (select json_agg(json_build_object('id', p.id, 'expires_at', p.expires_at, 'execution', p.execution)) from public.previews p where p.build_id = b.id and p.status = 'ativa') previews from public.builds b where b.company_id = $1 order by b.version desc limit 1", [RESUME]);
      const timeline = (await db.pool.query("select phase, purpose, state, created_at, updated_at from public.runs where company_id = $1 order by created_at", [RESUME])).rows;
      results.push({ resume: RESUME, ms: Date.now() - started, stopped: out.stopped, build, timeline });
    }

    // Reconstrução de um onboarding existente (mesmo caminho do botão "Reconstruir"), sem refazer os agentes.
    // B2 de 14/11/2026: a construção caiu por runtime (Node 20, sem ADREMAI_E2B_TEMPLATE); as entregas estavam aprovadas.
    const REBUILD = process.env.CREATION_LIVE_REBUILD_COMPANY;
    if (REBUILD) {
      const scope = { tenantId: t.tenantId, companyId: REBUILD, role: "owner" };
      const started = Date.now();
      const r = await rebuild(db.pool, actor, scope);
      await driveBuildRun(db.pool, { tenantId: t.tenantId, companyId: REBUILD }, r.runId, { workerId: `live-rebuild-${randomUUID()}` });
      const build = await one(db.pool, "select b.id, b.status, b.execution, b.failure, b.report -> 'verify' as verify from public.builds b where b.company_id = $1 order by b.version desc limit 1", [REBUILD]);
      results.push({ rebuild: REBUILD, ms: Date.now() - started, build });
    }

    // Prévia de um onboarding existente (mesmo caminho do botão "Abrir a prévia"): uma sandbox de até 30 min.
    const PREVIEW = process.env.CREATION_LIVE_PREVIEW_COMPANY;
    if (PREVIEW) {
      const scope = { tenantId: t.tenantId, companyId: PREVIEW, role: "owner" };
      const { rows: [b] } = await db.pool.query("select id from public.builds where company_id = $1 and status = 'aprovado_nos_testes' order by version desc limit 1", [PREVIEW]);
      const r = await requestPreview(db.pool, actor, scope, b.id);
      await driveBuildRun(db.pool, { tenantId: t.tenantId, companyId: PREVIEW }, r.runId, { workerId: `live-preview-${randomUUID()}` });
      results.push({ preview: PREVIEW, previews: (await db.pool.query("select id, status, execution, expires_at from public.previews where company_id = $1", [PREVIEW])).rows });
    }

    // Link de entrada na prévia (ticket de 5 min), para verificar o acesso pelo proxy isolado.
    const TICKET = process.env.CREATION_LIVE_TICKET_COMPANY;
    if (TICKET) {
      const { rows: [p] } = await db.pool.query("select id from public.previews where company_id = $1 and status = 'ativa' and expires_at > now() order by created_at desc limit 1", [TICKET]);
      const tk = await previewTicket(db.pool, actor, { tenantId: t.tenantId, companyId: TICKET, role: "owner" }, p.id);
      console.log(`TICKET_URL ${tk.url}`);
    }

    for (let i = 0; i < ONBOARDINGS; i++) {
      const companyId = await createSyntheticCompany(db.pool, actor, t.tenantId, `${process.env.CREATION_LIVE_LABEL ?? "B2 · Onboarding"} ${i + 1} (dado)`, {});
      const target = { tenantId: t.tenantId, companyId };
      await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, companyId]);
      // Ideia do fundador (demonstração com uma startup definida): o estrategista parte dela em vez de jogar o dado.
      const IDEA = process.env.CREATION_LIVE_IDEA?.trim();
      if (IDEA) await db.pool.query("select public.record_founder_decision($1, $2, $3, 'ideia', $4, 'Ideia inicial informada pelo fundador.', null)", [t.owner, t.tenantId, companyId, IDEA.slice(0, 2000)]);
      // Autorização de início (D36): criação + construção na sandbox + prévia, sem nova pergunta. Teto de IA e de construção.
      await db.pool.query("select public.grant_lab_creation_mandate($1, $2, $3, $4, $5, now() + interval '1 day', $6)",
        [t.owner, t.tenantId, companyId, JSON.stringify(["model.generate", "research.web_search", "research.web_fetch", "decision.delegate", ...(BUILD_CAP_MICROS > 0 ? ["build.auto"] : [])]),
          Number(process.env.CREATION_LIVE_AI_CAP_MICROS ?? 6_000_000), BUILD_CAP_MICROS]);
      const started = Date.now();
      // Crítica visual com o renderizador local (D41): só no laboratório, com SITE_RENDER_LOCAL=1.
      const renderer = process.env.SITE_RENDER_LOCAL === "1" ? new LocalRenderer() : null;
      const out = await drivePipeline(db.pool, target, { workerId: `live-onb-${randomUUID()}`, gateway, maxSteps: 40, renderer });
      const build = await one(db.pool, "select b.status, b.execution, b.failure, b.report -> 'verify' as verify, (select json_agg(json_build_object('id', p.id, 'expires_at', p.expires_at, 'execution', p.execution)) from public.previews p where p.build_id = b.id and p.status = 'ativa') previews from public.builds b where b.company_id = $1 order by b.version desc limit 1", [companyId]);
      const timeline = (await db.pool.query("select phase, purpose, state, created_at, updated_at from public.runs where company_id = $1 order by created_at", [companyId])).rows;
      const arts = (await db.pool.query("select kind, version, simulated, summary, content -> 'qualidade' q, jsonb_array_length(coalesce(content -> 'fontes', '[]')) fontes from public.artifacts where company_id = $1 order by created_at", [companyId])).rows;
      const agents = (await db.pool.query("select agent_id, status, cost_micros, model_calls, error from public.agent_runs where company_id = $1 order by created_at", [companyId])).rows;
      results.push({ onboarding: i + 1, companyId, ms: Date.now() - started, stopped: out.stopped, artifacts: arts, agents, build, timeline });
    }

    const after = await one(db.pool, "select cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'platform_live' and currency = 'USD'");
    const dir = join(__dirname, "..", "..", "docs", "evals");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `criacao-${new Date().toISOString().replace(/[:.]/g, "").slice(0, 15)}.json`);
    writeFileSync(file, JSON.stringify({ suite: CREATION_EVAL_SUITE, before, after, results }, null, 2));
    console.log(`relatório: ${file}`);
  });
});
