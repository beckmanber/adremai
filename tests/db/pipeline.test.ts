import { describe, expect, it, vi } from "vitest";
import { siteContract } from "@/lib/agents/creation/contracts/site";
import { drivePipeline, loadSnapshot } from "@/lib/pipeline/driver";
import { computeNext, INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, startRun, type Tenant } from "../support/fixtures";

// Fluxo de criação até a prévia, com agentes SIMULADOS, em Postgres real (AC04, AC12, AC13, AC19 forma, AC24, AC26).
describe("pipeline simulado", () => {
  const db = useTestDb();

  async function company(name: string, tools: string[]) {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    const mandate = await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools });
    return { t, mandate };
  }
  const kinds = async (t: Tenant) => (await db.pool.query(
    "select kind, version, status, simulated from public.artifacts where company_id = $1 order by kind, version", [t.companyId])).rows;
  const drive = (t: Tenant, extra: { retryNonce?: string; maxSteps?: number } = {}) =>
    drivePipeline(db.pool, t, { workerId: `test-${Math.random()}`, ...extra });

  it("modo dado com delegação: produz o pacote simulado inteiro, sem parar numa lista de ideias", async () => {
    const { t } = await company("Dado", ["model.generate", "decision.delegate"]);
    const r = await drive(t);
    expect(r.stopped).toEqual({ kind: "concluido" });
    expect(r.executed).toBe(7);
    // D46: sem 'build.auto' no mandato não há construção automática, então nada é publicado.
    expect((await one<{ n: number }>(db.pool, "select count(*)::int n from public.deployments where company_id = $1", [t.companyId])).n).toBe(0);
    const arts = await kinds(t);
    expect(arts.map((a) => a.kind).sort()).toEqual(["aquisicao", "design", "estrategia", "marca", "missao", "nome", "perfil", "pesquisa", "produto", "roadmap", "voz_textos"]);
    expect(arts.every((a) => a.simulated && a.status === "valido")).toBe(true);
    // D41: o design simulado passa nos critérios do código e entra no escopo do site (vai para o pacote).
    const { rows: [dz] } = await db.pool.query("select content from public.artifacts where company_id = $1 and kind = 'design'", [t.companyId]);
    expect(dz.content.saida?.site?.home_html).toContain("<section id=\"inicio\"");
    expect(dz.content.aprovado).not.toBe(false);
    const { rows: [sp] } = await db.pool.query("select spec from public.build_specs where company_id = $1 order by version desc limit 1", [t.companyId]);
    expect(sp.spec.design?.version).toBe(1);
    expect(sp.spec.design.chrome.footer.length).toBeGreaterThan(0);
    const decisions = await db.pool.query("select topic, decided_by_kind from public.decision_records where company_id = $1 order by topic", [t.companyId]);
    expect(decisions.rows).toEqual([
      { topic: "ideia", decided_by_kind: "cofundadora_delegada" },
      { topic: "nome", decided_by_kind: "cofundadora_delegada" },
      { topic: "oferta", decided_by_kind: "cofundadora_delegada" },
      { topic: "publico", decided_by_kind: "cofundadora_delegada" },
    ]);
    // Uso simulado registrado no ledger (pesquisa em rodadas e síntese de cada agente), nunca como gasto real.
    const ledger = await one<{ n: number; real: number }>(db.pool,
      "select count(*)::int n, count(*) filter (where not is_simulated)::int real from public.usage_ledger where tenant_id = $1", [t.tenantId]);
    expect(ledger.real).toBe(0);
    expect(ledger.n).toBe(2 + 1 + 2 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1); // estrategista e pesquisador 2+1; nomes, marca, redator e diretor de site 1+1 (simulado: uma síntese)
    // Escopo do site montado das entregas, com marca e textos, para a construção na sandbox.
    const spec = await one<{ spec: { brand?: { logoSvg: string }; pages: { hero: { title: string } } }; simulated: boolean }>(db.pool,
      "select spec, simulated from public.build_specs where company_id = $1", [t.companyId]);
    expect(spec.simulated).toBe(true);
    expect(spec.spec.brand?.logoSvg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox=/);
    // Pacote simulado não satisfaz nenhum gate.
    const rep = await one<{ r: { satisfied: boolean } }>(db.pool, "select public.readiness_report($1, 'pronto_para_revisao') r", [t.companyId]);
    expect(rep.r.satisfied).toBe(false);
    // Conversa recebeu andamento, todo marcado como simulado.
    const msgs = await db.pool.query("select role, simulated, body from public.messages where tenant_id = $1", [t.tenantId]);
    expect(msgs.rows.length).toBeGreaterThan(10);
    expect(msgs.rows.every((m) => m.simulated && m.body.startsWith("[Simulação]"))).toBe(true);
    // Rodar de novo não refaz nada.
    expect((await drive(t)).executed).toBe(0);
  });

  it("autorizado no início (build.auto): escopo aceito, site construído e testado, prévia aberta e roadmap, sem nova pergunta", async () => {
    const { t } = await company("Inteiro", ["model.generate", "decision.delegate", "build.auto"]);
    const r = await drive(t, { maxSteps: 30 });
    expect(r.stopped).toEqual({ kind: "concluido" });
    const spec = await one<{ status: string }>(db.pool, "select status from public.build_specs where company_id = $1", [t.companyId]);
    expect(spec.status).toBe("aceito");
    const b = await one<{ status: string; execution: string }>(db.pool, "select status, execution from public.builds where company_id = $1", [t.companyId]);
    expect(b).toEqual({ status: "aprovado_nos_testes", execution: "simulado" });
    const p = await one<{ n: number }>(db.pool, "select count(*)::int n from public.previews where company_id = $1 and status = 'ativa'", [t.companyId]);
    expect(p.n).toBe(1);
    const rm = await one<{ content: { saida: { resultados: { id: string }[] } } }>(db.pool, "select content from public.artifacts where company_id = $1 and kind = 'roadmap'", [t.companyId]);
    expect(rm.content.saida.resultados.map((x) => x.id)).toEqual(["R1", "R2", "R3", "R4"]);
    // D46: o site vai ao ar no fim do onboarding, sem ciência de pendência; aprovação em nome do titular, consumida uma vez.
    const dep = await one<{ status: string; simulated: boolean; requested_by: string; approval_status: string }>(db.pool,
      `select d.status, d.simulated, d.requested_by, a.status approval_status from public.deployments d join public.approvals a on a.id = d.approval_id where d.company_id = $1`, [t.companyId]);
    expect(dep).toEqual({ status: "publicado", simulated: true, requested_by: t.owner, approval_status: "consumed" });
    const audit = await one<{ n: number }>(db.pool, "select count(*)::int n from public.audit_events where tenant_id = $1 and action = 'publish.auto' and outcome = 'ok'", [t.tenantId]);
    expect(audit.n).toBe(1);
    // Retomar não duplica nada: nenhuma execução, entrega, construção, prévia ou publicação nova.
    const counts = `select
      (select count(*)::int from public.runs where company_id = $1) runs, (select count(*)::int from public.artifacts where company_id = $1) arts,
      (select count(*)::int from public.builds where company_id = $1) builds, (select count(*)::int from public.previews where company_id = $1) previews,
      (select count(*)::int from public.deployments where company_id = $1) deployments`;
    const before = await one(db.pool, counts, [t.companyId]);
    expect((await drive(t)).executed).toBe(0);
    const after = await one(db.pool, counts, [t.companyId]);
    expect(after).toEqual(before);
  });

  it("mudar o nome invalida marca, textos, aquisição e produto; o fluxo refaz só o afetado", async () => {
    const { t } = await company("Renome", ["model.generate", "decision.delegate"]);
    await drive(t);
    const res = await one<{ r: { invalidated: { kind: string }[] } }>(db.pool,
      "select public.record_founder_decision($1, $2, $3, 'nome', 'Miolo', 'prefiro este', null) r", [t.owner, t.tenantId, t.companyId]);
    expect(res.r.invalidated.map((x) => x.kind).sort()).toEqual(["aquisicao", "design", "marca", "missao", "perfil", "produto", "roadmap", "voz_textos"]);
    expect(computeNext(await loadSnapshot(db.pool, t))).toMatchObject({ kind: "executar", phase: "branding" });
    const again = await drive(t);
    expect(again.stopped).toEqual({ kind: "concluido" });
    expect(again.executed).toBe(4); // branding, copy, building, reviewing
    const arts = await kinds(t);
    const latest = (k: string) => arts.filter((a) => a.kind === k).at(-1);
    expect(latest("marca")).toMatchObject({ version: 2, status: "valido" });
    expect(latest("estrategia")).toMatchObject({ version: 1, status: "valido" });
    // Perfil e Missão (D40) refeitos com o nome novo.
    expect(latest("perfil")).toMatchObject({ version: 2, status: "valido" });
    expect(latest("missao")).toMatchObject({ version: 2, status: "valido" });
    expect(arts.filter((a) => a.status === "obsoleto").map((a) => a.kind).sort()).toEqual(["aquisicao", "design", "marca", "missao", "perfil", "produto", "roadmap", "voz_textos"]);
    // A nova marca depende da decisão do fundador, não da delegada.
    const dep = await one<{ topic: string; decided_by_kind: string }>(db.pool,
      `select d.topic, d.decided_by_kind from public.artifact_dependencies x
       join public.decision_records d on d.id = x.depends_on_decision
       join public.artifacts a on a.id = x.artifact_id
       where a.company_id = $1 and a.kind = 'marca' and a.version = 2 and d.topic = 'nome'`, [t.companyId]);
    expect(dep.decided_by_kind).toBe("fundador");
  });

  it("design do site reprovado nos critérios não trava o fluxo: site com o tema padrão e aviso (D41)", async () => {
    const original = siteContract.simulated;
    const spy = vi.spyOn(siteContract, "simulated").mockImplementation((input, registry) => {
      const o = original(input, registry);
      return { ...o, site: { ...o.site, home_html: o.site.home_html + `<section id="x"><a href="https://evil.example">x</a></section>` } };
    });
    try {
      const { t } = await company("Design reprovado", ["model.generate", "decision.delegate"]);
      const r = await drive(t);
      expect(r.stopped).toEqual({ kind: "concluido" });
      const { rows: [dz] } = await db.pool.query("select content, status from public.artifacts where company_id = $1 and kind = 'design'", [t.companyId]);
      expect(dz).toMatchObject({ status: "valido", content: { aprovado: false, saida: null } });
      const { rows: [sp] } = await db.pool.query("select spec from public.build_specs where company_id = $1 order by version desc limit 1", [t.companyId]);
      expect(sp.spec.design).toBeUndefined();
      const { rows: msgs } = await db.pool.query(`select m.body from public.messages m join public.conversation_threads c on c.id = m.thread_id where c.company_id = $1`, [t.companyId]);
      expect(msgs.some((m: { body: string }) => /usa o tema padrão da marca/.test(m.body))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("fase bloqueada por verba volta para a fila ao retomar, com despacho (02/11/2026)", async () => {
    const { t, mandate } = await company("Bloqueio por verba", ["model.generate"]);
    const runId = await startRun(db.pool, t, mandate, "research");
    await db.pool.query("update public.runs set state = 'budget_blocked', lease_owner = null, lease_expires_at = null where id = $1", [runId]);
    const r = await one<{ r: { state: string; run_id: string } }>(db.pool, "select public.request_company_control($1, $2, $3, 'resume') r", [t.owner, t.tenantId, t.companyId]);
    expect(r.r).toMatchObject({ state: "queued", run_id: runId });
    const after = await one<{ state: string; n: number | null }>(db.pool, "select state, (checkpoint #>> '{state,retomada_verba}')::int n from public.runs where id = $1", [runId]);
    expect(after).toEqual({ state: "queued", n: 1 });
    const { rows } = await db.pool.query("select 1 from public.outbox_events where payload ->> 'run_id' = $1 and topic = 'run.dispatch'", [runId]);
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it("sem delegação, o fluxo espera a decisão do fundador (ideia e nome)", async () => {
    const { t } = await company("Guiado", ["model.generate"]);
    expect((await drive(t)).stopped).toEqual({ kind: "aguardando_decisao", topic: "ideia" });
    await db.pool.query("select public.record_founder_decision($1, $2, $3, 'ideia', 'Padaria de fermentação natural', null, null)",
      [t.owner, t.tenantId, t.companyId]);
    const r = await drive(t);
    expect(r.stopped).toEqual({ kind: "aguardando_decisao", topic: "nome" });
    expect((await kinds(t)).map((a) => a.kind).sort()).toEqual(["estrategia", "nome", "pesquisa"]);
    await db.pool.query("select public.record_founder_decision($1, $2, $3, 'nome', 'Levain', null, null)", [t.owner, t.tenantId, t.companyId]);
    expect((await drive(t)).stopped).toEqual({ kind: "concluido" });
  });

  it("sem mandato, nada é executado (AC04)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "SemMandato");
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    const r = await drive(t);
    expect(r).toEqual({ stopped: { kind: "sem_mandato" }, executed: 0 });
    expect((await db.pool.query("select 1 from public.runs where company_id = $1", [t.companyId])).rowCount).toBe(0);
  });

  it("mandato revogado no meio interrompe o fluxo antes da próxima fase", async () => {
    const { t, mandate } = await company("Revogado", ["model.generate", "decision.delegate"]);
    await drive(t, { maxSteps: 2 });
    await db.pool.query("select public.revoke_mandate($1, $2, $3)", [t.owner, t.tenantId, mandate]);
    const r = await drive(t);
    expect(r.stopped).toEqual({ kind: "sem_mandato" });
    expect((await kinds(t)).length).toBe(2);
  });

  it("pausa na fila bloqueia; retomar continua do ponto salvo; cancelar finaliza sem worker", async () => {
    const { t } = await company("Pausa", ["model.generate", "decision.delegate"]);
    await drive(t, { maxSteps: 1 });
    // Enfileira a próxima fase manualmente e pausa antes de qualquer worker pegar.
    const snap = await loadSnapshot(db.pool, t);
    const next = computeNext(snap);
    expect(next).toMatchObject({ kind: "executar", phase: "research" });
    const { rows: [{ id }] } = await db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'research', 'manual-1') id",
      [t.owner, t.tenantId, t.companyId, snap.mandate!.id]);
    await db.pool.query("select public.request_run_control($1, $2, $3, 'pause')", [t.owner, t.tenantId, id]);
    expect((await drive(t)).stopped).toMatchObject({ kind: "execucao_ativa", state: "paused" });
    await db.pool.query("select public.request_run_control($1, $2, $3, 'resume')", [t.owner, t.tenantId, id]);
    const resumed = await drive(t, { maxSteps: 1 });
    expect(resumed.executed).toBe(1);
    expect((await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [id])).state).toBe("succeeded");

    const snap2 = await loadSnapshot(db.pool, t);
    const { rows: [{ id: id2 }] } = await db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'naming', 'manual-2') id",
      [t.owner, t.tenantId, t.companyId, snap2.mandate!.id]);
    await db.pool.query("select public.request_run_control($1, $2, $3, 'cancel')", [t.owner, t.tenantId, id2]);
    await drive(t, { maxSteps: 1 });
    expect((await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [id2])).state).toBe("cancelled");
  });

  it("dois drivers simultâneos não executam a mesma fase duas vezes", async () => {
    const { t } = await company("Concorrente", ["model.generate", "decision.delegate"]);
    await Promise.all([drive(t), drive(t), drive(t)]);
    const { rows } = await db.pool.query(
      "select phase, count(*)::int n from public.runs where company_id = $1 and state = 'succeeded' group by phase", [t.companyId]);
    expect(rows.every((r) => r.n === 1)).toBe(true);
    const arts = await kinds(t);
    expect(arts.every((a) => a.version === 1)).toBe(true);
  });

  it("o retrato do estado é consistente: fase que termina durante a leitura não é repetida", async () => {
    const { t, mandate } = await company("Retrato", ["model.generate", "decision.delegate"]);
    // Worker A está no meio da fase de direção: já decidiu a ideia, ainda não gravou a estratégia.
    const run = await startRun(db.pool, t, mandate, "discovery", "A");
    await db.pool.query("select public.record_delegated_decision($1, $2, 'A', 'ideia', 'Ideia X', null)", [t.tenantId, run]);
    // Pool instrumentado: logo depois da leitura das entregas, A termina a fase (grava a
    // estratégia e conclui). As demais leituras só acontecem depois disso.
    let finished!: () => void;
    const done = new Promise<void>((r) => (finished = r));
    const finishA = async () => {
      await db.pool.query("select public.record_artifact($1, $2, 'A', 'estrategia', 'e', 's', '{}', true, '{}', '{}')", [t.tenantId, run]);
      await db.pool.query("select public.finish_run($1, $2, 'A', 'succeeded')", [t.tenantId, run]);
      finished();
    };
    const gate = async (sql: string, exec: () => Promise<unknown>) => {
      if (/^\s*(begin|commit|rollback)/i.test(sql)) return exec();
      if (sql.includes("from public.artifacts")) {
        const r = await exec();
        await finishA();
        return r;
      }
      await done;
      return exec();
    };
    const hooked = {
      query: (sql: string, params?: unknown[]) => gate(sql, () => db.pool.query(sql, params)),
      connect: async () => {
        const c = await db.pool.connect();
        return { query: (sql: string, params?: unknown[]) => gate(sql, () => c.query(sql, params)), release: () => c.release() };
      },
    };
    const snap = await loadSnapshot(hooked as never, t);
    // Retrato consistente: ou a fase ainda está ativa (sem estratégia), ou concluída (com estratégia). Nunca a mistura.
    const next = computeNext(snap);
    expect(next.kind === "executar" && next.phase === "discovery").toBe(false);
  });
});

