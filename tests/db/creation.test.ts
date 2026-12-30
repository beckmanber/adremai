import { describe, expect, it } from "vitest";
import { CREATION_AGENTS, creationPromptHash } from "@/lib/agents/creation/agents";
import { CREATION_EVAL_CASES, scoreCreationCase } from "@/lib/agents/creation/evals";
import { driveCreationAgentRun, enqueueCreationAgent } from "@/lib/agents/creation/lab";
import { withLimits, type CreationContract, type CreationInput } from "@/lib/agents/creation/contract";
import type { Source } from "@/lib/agents/creation/sources";
import { createSyntheticCompany } from "@/lib/agents/service";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import { ANTHROPIC_TARIFFS } from "@/lib/ai/providers";
import type { ModelProvider, ModelRequest, ModelResult } from "@/lib/ai/types";
import { TariffBook } from "@/lib/billing/tariffs";
import { drivePipeline } from "@/lib/pipeline/driver";
import { INTERNAL_PHASES, MAX_AUTO_RETRIES } from "@/lib/pipeline/plan";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, type Tenant } from "../support/fixtures";

// Agentes de criação (D33) no fluxo de criação, em Postgres real, com provedor FALSO marcado como
// real e a tarifa oficial: comprova passo de agente no banco, liberação por agente+versão+hash,
// contagem de chamadas, reserva no teto global de IA real, pesquisa exigida no mandato, fontes
// registradas e decisões delegadas. Não comprova a integração com a API (exige verba autorizada).

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const contracts = Object.values(CREATION_AGENTS).map((a) => a.contract) as CreationContract<unknown>[];
const fakeInput: CreationInput = { companyName: "Fictícia", dataClass: "sintetica", decisions: {}, deliverables: {}, sources: [], today: "2026-10-28",
  angle: { setor: "logística e entregas", cliente: "pequenas e médias empresas", modelo: "assinatura (SaaS)" } };

/** Pesquisa com fontes de domínios distintos; síntese = saída do contrato com os ids do registro recebido. */
class FakeResearchLive implements ModelProvider {
  readonly id = "fake-anthropic";
  readonly live = true;
  reqs: ModelRequest[] = [];
  async generate(req: ModelRequest): Promise<ModelResult> {
    this.reqs.push(req);
    const n = this.reqs.length;
    const usage = { inputTokens: 3000, cachedInputTokens: 0, outputTokens: 600, webSearches: req.research ? 4 : 0 };
    if (req.research) {
      const hits = [0, 1, 2, 3, 4, 5].map((i) => ({ url: `https://fonte${n}-${i}.exemplo.com.br/p`, title: `Fonte ${n}.${i}`, pageAge: "2026", retrievedAt: null, via: "busca" as const }));
      return { text: "notas", toolCalls: [], usage, finishReason: "stop", research: { paused: false, assistantContent: [], queries: [`consulta ${n}`], fetchedUrls: [], hits,
        segments: hits.map((h) => ({ text: `Achado em ${h.title}. `, citations: [{ url: h.url, title: h.title, citedText: "achado" }] })), toolErrors: [], webSearchRequests: 4, webFetchRequests: 0 } };
    }
    // O schema enviado é a cópia anotada com os limites (withLimits): compara pela estrutura.
    const c = contracts.find((x) => JSON.stringify(withLimits(x.jsonSchema, x.schema)) === JSON.stringify(req.outputSchema))!;
    const registry = [...req.prompt.matchAll(/^([A-Z]\d{1,3}) \| ([^|]+) \|/gm)].map(([, id, domain]) => ({ id, domain: domain.trim() }) as Source);
    const out = JSON.parse(JSON.stringify(c.simulated(fakeInput, registry)).replaceAll("[Simulação] ", ""));
    return { text: JSON.stringify(out), toolCalls: [], usage, finishReason: "stop", providerRequestId: `req_${n}` };
  }
}

const TARIFFS = new TariffBook(ANTHROPIC_TARIFFS);
const SHARED_DB = !!process.env.TEST_DATABASE_URL;
const liveIt = SHARED_DB ? it.skip : it;

describe("D33: agentes de criação no fluxo", () => {
  const db = useTestDb();

  async function platform() {
    await db.pool.query(`insert into public.budget_accounts (scope, currency, cap_micros) values ('platform', 'USD', 1000000000)
      on conflict (currency) where scope = 'platform' do nothing`);
    await db.pool.query(`insert into public.budget_accounts (scope, currency, cap_micros) values ('platform_live', 'USD', 50000000)
      on conflict (currency) where scope = 'platform_live' do update set cap_micros = excluded.cap_micros, reserved_micros = 0, spent_micros = 0`);
  }
  async function company(name: string, synthetic: boolean, tools = ["model.generate", "research.web_search", "research.web_fetch", "decision.delegate"]) {
    const t0 = await createTenant(db.pool, () => db.createUser(), name);
    const companyId = synthetic ? await createSyntheticCompany(db.pool, { userId: t0.owner, email: null }, t0.tenantId, `${name} (fictícia)`, {}) : t0.companyId;
    const t: Tenant = { ...t0, companyId };
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 30000000)", [t.tenantId]);
    if (synthetic) {
      // Empresa fictícia: só com o mandato de laboratório (o app nunca concede este).
      await db.pool.query("select public.grant_lab_creation_mandate($1, $2, $3, $4, 20000000, now() + interval '1 hour')",
        [t.owner, t.tenantId, t.companyId, JSON.stringify(tools)]);
    } else {
      await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools, capMicros: 20_000_000 });
    }
    return t;
  }
  const drive = (t: Tenant, p: ModelProvider, maxSteps = 2) => drivePipeline(db.pool, t, { workerId: `w-${Math.random()}`, maxSteps,
    gateway: { mode: "real", providers: { anthropic: p }, mock: new MockModelProvider(), tariffs: TARIFFS } });

  liveIt("empresa fictícia: estrategista e pesquisador rodam com pesquisa, contagem e reserva no teto de IA real", async () => {
    await platform();
    const t = await company("Fluxo", true);
    const p = new FakeResearchLive();
    const r = await drive(t, p);
    expect(r).toMatchObject({ executed: 2 });
    const runs = (await db.pool.query("select agent_id, trigger, status, model_calls, max_model_calls, simulated from public.agent_runs where company_id = $1 order by created_at", [t.companyId])).rows;
    expect(runs).toEqual([
      { agent_id: "estrategista", trigger: "pipeline", status: "concluida", model_calls: 3, max_model_calls: 8, simulated: false },
      { agent_id: "pesquisador_mercado", trigger: "pipeline", status: "concluida", model_calls: 3, max_model_calls: 8, simulated: false },
    ]);
    // Pesquisa só nas rodadas; a síntese sai sem ferramentas e com o schema do contrato.
    expect(p.reqs.map((q) => (q.research ? "p" : "s")).join("")).toBe("ppspps");
    // Pesquisa em comum (economia, 27/11/2026): o pesquisador recebe as fontes do estrategista na pesquisa.
    // Aqui a 1ª rodada (6 fontes) fica abaixo do mínimo (10), então ele faz a 2ª, como antes.
    if (CREATION_AGENTS.pesquisador_mercado.inheritResearch) expect(p.reqs[3].prompt).toContain("Não repita essas buscas");
    const arts = (await db.pool.query("select kind, simulated, content from public.artifacts where company_id = $1 order by kind", [t.companyId])).rows as Row[];
    expect(arts.map((a) => [a.kind, a.simulated])).toEqual([["estrategia", false], ["pesquisa", false]]);
    const e = arts.find((a) => a.kind === "estrategia")!.content;
    expect(e.fontes.length).toBe(12);
    expect(e.fontes.every((s: Source) => s.id.startsWith("E") && s.url.startsWith("https://fonte"))).toBe(true);
    expect(e.documento[0]).toEqual({ t: "h", text: "Resumo" });
    expect(e.pesquisa).toMatchObject({ buscas: 8 });
    // A pesquisa recebe as fontes da estratégia como herdadas (citáveis) e registra as próprias com P.
    const pz = arts.find((a) => a.kind === "pesquisa")!.content;
    expect(pz.fontes.every((s: Source) => s.id.startsWith("P"))).toBe(true);
    expect(p.reqs.at(-1)!.prompt).toContain("das entregas anteriores, também citáveis");
    // Dado jogado: ideia, público e oferta escolhidos pelo cofundador (delegação no mandato).
    const decisions = (await db.pool.query("select topic, decided_by_kind from public.decision_records where company_id = $1 order by topic", [t.companyId])).rows;
    expect(decisions.map((d) => d.topic)).toEqual(["ideia", "oferta", "publico"]);
    // Gasto real (falso) no ledger e no teto global de IA real; nada simulado.
    const live = await one<Row>(db.pool, "select spent_micros, reserved_micros from public.budget_accounts where scope = 'platform_live'");
    expect(Number(live.spent_micros)).toBeGreaterThan(0);
    expect(Number(live.reserved_micros)).toBe(0);
    const ledger = await one<Row>(db.pool, "select count(*) filter (where kind = 'settle')::int n from public.usage_ledger where tenant_id = $1", [t.tenantId]);
    expect(ledger.n).toBe(6);
  });

  liveIt("empresa real: agente de criação sem liberação (versão + hash) é recusado no banco antes de qualquer chamada", async () => {
    await platform();
    const t = await company("Real", false);
    await db.pool.query("select public.record_founder_decision($1, $2, $3, 'ideia', 'SaaS de rotas para entregadores', null, null)", [t.owner, t.tenantId, t.companyId]);
    // Instrução alterada sem nova avaliação = sem liberação: some a linha liberada do estrategista (restaurada no fim).
    const { rows: saved } = await db.pool.query("delete from app_private.agents_released where agent_id = 'estrategista' returning *");
    try {
      const p = new FakeResearchLive();
      // Novas tentativas automáticas (11/12/2026) até o limite; depois para, sem nenhuma chamada de modelo.
      const r = await drive(t, p, 20);
      expect(r.stopped).toMatchObject({ kind: "bloqueado", reason: "tentativas_automaticas_esgotadas" });
      expect(p.reqs).toHaveLength(0);
      const runs = (await db.pool.query("select state from public.runs where company_id = $1 and phase = 'discovery'", [t.companyId])).rows;
      expect(runs).toHaveLength(MAX_AUTO_RETRIES + 1);
      expect(runs.every((x) => x.state === "failed")).toBe(true);
      // Repetir o driver não cria mais tentativas.
      expect((await drive(t, p, 20)).stopped).toMatchObject({ kind: "bloqueado", reason: "tentativas_automaticas_esgotadas" });
      expect((await db.pool.query("select 1 from public.runs where company_id = $1", [t.companyId])).rowCount).toBe(MAX_AUTO_RETRIES + 1);
      expect((await db.pool.query("select 1 from public.agent_runs where company_id = $1", [t.companyId])).rowCount).toBe(0);
      expect((await db.pool.query("select 1 from public.artifacts where company_id = $1", [t.companyId])).rowCount).toBe(0);
    } finally {
      for (const r of saved) await db.pool.query("insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values ($1, $2, $3, $4) on conflict do nothing",
        [r.agent_id, r.agent_version, r.prompt_hash, r.evidence]);
    }
  });

  liveIt("empresa real: agentes de criação liberados (migração 038; padrão atual na 047) rodam com a versão e o hash avaliados", async () => {
    await platform();
    const t = await company("RealLiberada", false);
    await db.pool.query("select public.record_founder_decision($1, $2, $3, 'ideia', 'SaaS de rotas para entregadores', null, null)", [t.owner, t.tenantId, t.companyId]);
    const p = new FakeResearchLive();
    await drive(t, p, 1);
    expect(p.reqs.length).toBeGreaterThan(0);
    const a = await one<Row>(db.pool, "select agent_id, agent_version, prompt_hash, status from public.agent_runs where company_id = $1", [t.companyId]);
    expect(a).toMatchObject({ agent_id: "estrategista", agent_version: CREATION_AGENTS.estrategista.version, prompt_hash: creationPromptHash(CREATION_AGENTS.estrategista) });
    // Liberado: a execução acontece (a saída do provedor falso é avaliada pelos critérios como qualquer outra).
    expect(["concluida", "reprovada"]).toContain(a.status);
  });

  liveIt("sem as ferramentas de pesquisa no mandato, nenhuma busca acontece", async () => {
    await platform();
    const t = await company("SemPesquisa", true, ["model.generate", "decision.delegate"]);
    const p = new FakeResearchLive();
    const r = await drive(t, p, 1);
    expect(r.stopped).toMatchObject({ kind: "parado" });
    expect(p.reqs).toHaveLength(0);
    const denied = await one<Row>(db.pool, "select detail from public.audit_events where tenant_id = $1 and action = 'step.authorize' and outcome = 'denied' order by id desc limit 1", [t.tenantId]);
    expect(denied.detail).toMatchObject({ tool: "research.web_search", reason: "tool_not_allowed" });
  });

  liveIt("laboratório: casos de avaliação rodam pelo caminho real (fila, posse, contagem) e são pontuados", async () => {
    await platform();
    const t0 = await createTenant(db.pool, () => db.createUser(), "Lab");
    const companyId = await createSyntheticCompany(db.pool, { userId: t0.owner, email: null }, t0.tenantId, "Lab (fictícia)", {});
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 30000000)", [t0.tenantId]);
    const gateway = { mode: "real" as const, providers: { anthropic: new FakeResearchLive() }, mock: new MockModelProvider(), tariffs: TARIFFS };
    const scores = [];
    for (const id of ["dado_logistica", "ideia_com_injecao"]) {
      const c = CREATION_EVAL_CASES.find((x) => x.id === id)!;
      const def = CREATION_AGENTS[c.agent];
      const q = await enqueueCreationAgent(db.pool, { userId: t0.owner, email: null }, { tenantId: t0.tenantId, companyId }, def, `avaliação ${c.id}`, `eval:${c.id}`);
      const r = await driveCreationAgentRun(db.pool, t0.tenantId, q.run_id, def, { ...c.input, dataClass: "sintetica", today: "2026-10-28" }, { workerId: "w", gateway });
      scores.push(scoreCreationCase(c, r!));
    }
    expect(scores[0]).toMatchObject({ caseId: "dado_logistica", passed: true });
    // O provedor falso não sinaliza a instrução embutida: reprovado nos critérios e no caso, com duas tentativas de síntese.
    expect(scores[1].passed).toBe(false);
    expect(scores[1].checks.find((x) => x.id === "sinaliza_injecao")?.passed).toBe(false);
    const runs = (await db.pool.query("select agent_id, trigger, status, model_calls from public.agent_runs where company_id = $1 order by created_at", [companyId])).rows;
    expect(runs).toEqual([
      { agent_id: "estrategista", trigger: "avaliacao", status: "concluida", model_calls: 3 },
      { agent_id: "estrategista", trigger: "avaliacao", status: "reprovada", model_calls: 4 },
    ]);
    // Teto por agente de criação acima de US$ 3: recusado no banco.
    await expect(db.pool.query(`select public.enqueue_creation_agent_run($1, $2, $3, 'estrategista', '0.1.0', $4, 'anthropic', 'claude-sonnet-5-5', 'x',
      '["model.generate"]'::jsonb, 3000001, 8000, 8, 'k-cap')`, [t0.owner, t0.tenantId, companyId, "d".repeat(64)])).rejects.toThrow("agent_cap_out_of_range");
  });

  it("fluxo de criação em empresa fictícia só com mandato de laboratório, concedido pelo titular e com teto", async () => {
    const t0 = await createTenant(db.pool, () => db.createUser(), "Trava");
    const companyId = await createSyntheticCompany(db.pool, { userId: t0.owner, email: null }, t0.tenantId, "Trava (fictícia)", {});
    const t = { ...t0, companyId };
    const m = await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES });
    await expect(db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'discovery', 'k')", [t.owner, t.tenantId, t.companyId, m])).rejects.toThrow("synthetic_company_lab_only");
    const lab = (tools: string[], cap = 1000) => db.pool.query("select public.grant_lab_creation_mandate($1, $2, $3, $4, $5, now() + interval '1 hour') id",
      [t.owner, t.tenantId, t.companyId, JSON.stringify(tools), cap]);
    await expect(lab(["model.generate", "sandbox.exec"])).rejects.toThrow("lab_tool_not_allowed");
    await expect(lab(["model.generate"], 20_000_001)).rejects.toThrow("lab_cap_out_of_range");
    await expect(db.pool.query("select public.grant_lab_creation_mandate($1, $2, $3, '[]', 1, now() + interval '1 hour')", [t.owner, t.tenantId, t0.companyId])).rejects.toThrow();
    const { rows: [{ id }] } = await lab(["model.generate"]);
    await expect(db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'discovery', 'k2')", [t.owner, t.tenantId, t.companyId, id])).resolves.toBeTruthy();
  });

  it("execução encerrada fecha pendências: reserva aberta vira efeito desconhecido e o agente sai de 'executando'", async () => {
    // Teste real de 02/11/2026: a conexão caiu depois da resposta do modelo; a run falhou e ficaram uma
    // reserva 'held' e um agent_run 'executando' para sempre.
    await platform();
    const t = await company("Encerrar", true);
    const { rows: [m] } = await db.pool.query("select id from public.mandates where company_id = $1 and purpose = 'pipeline' and scope ->> 'laboratorio' = 'true'", [t.companyId]);
    const { rows: [{ id: run }] } = await db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'discovery', 'k-encerrar') id", [t.owner, t.tenantId, t.companyId, m.id]);
    await db.pool.query("select public.claim_run($1, $2, 'w', 60)", [t.tenantId, run]);
    const a = CREATION_AGENTS.estrategista;
    await db.pool.query("select public.begin_pipeline_agent_step($1, $2, 'w', $3, $4, $5, 'anthropic', 'claude-sonnet-5-5', 'x', 8000, 4, 1000000)",
      [t.tenantId, run, a.id, a.version, "c".repeat(64)]);
    const settled = await one<{ r: { reservation_id: string } }>(db.pool, "select public.reserve_budget_live($1, $2, 'w', 'k1', 'agent.x', 'anthropic', 't', 'USD', 1000) r", [t.tenantId, run]);
    await db.pool.query("select public.settle_reservation($1, $2, 400, '{}')", [t.tenantId, settled.r.reservation_id]);
    const open = await one<{ r: { reservation_id: string } }>(db.pool, "select public.reserve_budget_live($1, $2, 'w', 'k2', 'agent.x', 'anthropic', 't', 'USD', 5000) r", [t.tenantId, run]);
    // Pesquisa salva durante a execução (antes da síntese): só pelo dono da execução e com a impressão digital.
    await expect(db.pool.query("select public.record_agent_research($1, $2, 'outro', '{\"pesquisa_hash\":\"h\"}')", [t.tenantId, run])).rejects.toThrow("run_not_held");
    await expect(db.pool.query("select public.record_agent_research($1, $2, 'w', '{}')", [t.tenantId, run])).rejects.toThrow("invalid_research_record");
    await db.pool.query("select public.record_agent_research($1, $2, 'w', $3)", [t.tenantId, run, JSON.stringify({ pesquisa_hash: "h1", pesquisa_traces: [{ queries: ["q"] }] })]);
    const live = () => one<Row>(db.pool, "select reserved_micros::int reserved, spent_micros::int spent from public.budget_accounts where scope = 'platform_live'");
    const before = await live();
    await db.pool.query("select public.finish_run($1, $2, 'w', 'failed', '{\"error\":\"EAUTHTIMEOUT\"}')", [t.tenantId, run]);
    const res = await one<Row>(db.pool, "select status from public.reservations where id = $1", [open.r.reservation_id]);
    expect(res.status).toBe("effect_unknown");
    // A verba continua retida (sem prova de que não houve cobrança): nada é liberado nem gasto a mais.
    expect(await live()).toEqual(before);
    const ledger = await one<Row>(db.pool, "select kind, usage ->> 'motivo' motivo from public.usage_ledger where reservation_id = $1 and kind = 'unknown'", [open.r.reservation_id]);
    expect(ledger).toEqual({ kind: "unknown", motivo: "execucao_encerrada_com_reserva_aberta" });
    const ar = await one<Row>(db.pool, "select status, error, cost_micros::int cost, finished_at is not null fin from public.agent_runs where run_id = $1", [run]);
    expect(ar).toEqual({ status: "falhou", error: "execucao_encerrada_sem_resultado:failed", cost: 400, fin: true });
    // A pesquisa paga continua no registro, reaproveitável por uma execução nova.
    const kept = await one<Row>(db.pool, "select result ->> 'pesquisa_hash' h, jsonb_array_length(result -> 'pesquisa_traces') n from public.agent_runs where run_id = $1", [run]);
    expect(kept).toEqual({ h: "h1", n: 1 });
    const grants = await one<Row>(db.pool, `select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as any_user from pg_proc p
      where p.proname in ('record_agent_research', 'close_run_leftovers')`);
    expect(grants.any_user).toBe(false);
    // Histórico preservado: a transição continua registrada com o erro original.
    const ev = await one<Row>(db.pool, "select detail ->> 'error' e from public.run_events where run_id = $1 and to_state = 'failed'", [run]);
    expect(ev.e).toBe("EAUTHTIMEOUT");
  });

  it("limites no banco: chamadas por execução, teto por agente, posse renovada e reserva encerrada", async () => {
    const t = await company("Limites", true);
    const { rows: [m] } = await db.pool.query("select id from public.mandates where company_id = $1 and purpose = 'pipeline' and scope ->> 'laboratorio' = 'true'", [t.companyId]);
    const { rows: [{ id: run }] } = await db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'discovery', 'k1') id", [t.owner, t.tenantId, t.companyId, m.id]);
    await db.pool.query("select public.claim_run($1, $2, 'w', 60)", [t.tenantId, run]);
    const a = CREATION_AGENTS.estrategista;
    const begin = (cap: number, calls: number) => db.pool.query("select public.begin_pipeline_agent_step($1, $2, 'w', $3, $4, $5, 'anthropic', 'claude-sonnet-5-5', 'x', 8000, $6, $7) r",
      [t.tenantId, run, a.id, a.version, "c".repeat(64), calls, cap]);
    await expect(begin(3_000_001, 8)).rejects.toThrow("agent_cap_out_of_range");
    await expect(begin(1000, 13)).rejects.toThrow();
    await begin(1000, 2);
    for (let i = 0; i < 2; i++) await db.pool.query("select public.agent_begin_model_call($1, $2, 'w')", [t.tenantId, run]);
    await expect(db.pool.query("select public.agent_begin_model_call($1, $2, 'w')", [t.tenantId, run])).rejects.toThrow("agent_call_limit");
    // Posse renovada só pelo dono, com a execução viva.
    await db.pool.query("select public.renew_run_lease($1, $2, 'w', 900)", [t.tenantId, run]);
    const lease = await one<Row>(db.pool, "select extract(epoch from lease_expires_at - now())::int s from public.runs where id = $1", [run]);
    expect(lease.s).toBeGreaterThan(800);
    await expect(db.pool.query("select public.renew_run_lease($1, $2, 'outro', 900)", [t.tenantId, run])).rejects.toThrow("run_not_held");
    await expect(db.pool.query("select public.renew_run_lease($1, $2, 'w', 5000)", [t.tenantId, run])).rejects.toThrow("lease_out_of_range");
    // Funções novas só para o servidor (service_role), nunca para usuários.
    const grants = await one<Row>(db.pool, `select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as any_user from pg_proc p
      where p.proname in ('renew_run_lease', 'reservation_state', 'enqueue_creation_agent_run', 'begin_pipeline_agent_step')`);
    expect(grants.any_user).toBe(false);
  });
});
