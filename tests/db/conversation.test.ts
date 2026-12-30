import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, startRun, type Tenant } from "../support/fixtures";

type Invalidated = { artifact_id: string; kind: string; version: number }[];

// M2 — conversa, decisões, entregas versionadas e prontidão (AC01, AC12, AC26, AC27).
describe("M2 conversa, decisões e prontidão", () => {
  const db = useTestDb();
  let a: Tenant;
  let b: Tenant;
  let threadA: string;
  let mandateA: string;

  const start = async (t: Tenant) =>
    (await one<{ r: { thread_id: string; manifest_id: string } }>(db.pool,
      "select public.start_conversation($1, $2, $3) as r", [t.owner, t.tenantId, t.companyId])).r;
  const founderDecision = async (t: Tenant, topic: string, value: string) =>
    (await one<{ r: { decision_id: string; version: number; invalidated: Invalidated; unchanged: boolean } }>(db.pool,
      "select public.record_founder_decision($1, $2, $3, $4, $5, null, null) as r", [t.owner, t.tenantId, t.companyId, topic, value])).r;
  const artifact = async (t: Tenant, run: string, kind: string, deps: { decisions?: string[]; artifacts?: string[] } = {}, simulated = false) =>
    (await one<{ r: { artifact_id: string; version: number; replayed: boolean } }>(db.pool,
      "select public.record_artifact($1, $2, 'worker-1', $3, $4, 'resumo', '{}', $5, $6, $7) as r",
      [t.tenantId, run, kind, `${kind} título`, simulated, deps.decisions ?? [], deps.artifacts ?? []])).r;
  const item = async (t: Tenant, key: string) =>
    one<{ state: string; artifact_id: string | null; justification: string | null }>(db.pool,
      `select i.* from public.readiness_items i join public.readiness_manifests m on m.id = i.manifest_id
       where m.company_id = $1 and i.key = $2`, [t.companyId, key]);
  const report = async (t: Tenant, gate: string) =>
    (await one<{ r: { satisfied: boolean; blockers: { key: string; reason: string }[] } }>(db.pool,
      "select public.readiness_report($1, $2) as r", [t.companyId, gate])).r;

  beforeAll(async () => {
    a = await createTenant(db.pool, () => db.createUser(), "A");
    b = await createTenant(db.pool, () => db.createUser(), "B");
    threadA = (await start(a)).thread_id;
    await start(b);
    mandateA = await grantAutonomous(db.pool, a, { tools: ["model.generate", "decision.delegate"] });
  });

  describe("conversa e mensagens", () => {
    it("start_conversation é idempotente e cria o manifesto com os 8 itens do §4.1", async () => {
      const again = await start(a);
      expect(again.thread_id).toBe(threadA);
      const { n } = await one<{ n: number }>(db.pool,
        "select count(*)::int n from public.readiness_items i join public.readiness_manifests m on m.id = i.manifest_id where m.company_id = $1",
        [a.companyId]);
      expect(n).toBe(8);
    });

    it("mensagem do fundador é idempotente pela chave do cliente (reenvio não duplica)", async () => {
      const key = randomUUID();
      const send = () => one<{ r: { message_id: string; replayed: boolean } }>(db.pool,
        "select public.post_founder_message($1, $2, $3, 'Quero abrir uma padaria', $4) as r", [a.owner, a.tenantId, threadA, key]);
      const [x, y] = await Promise.all([send(), send()].map((p) => p.catch((e) => e)));
      const ok = [x, y].filter((r) => !(r instanceof Error)) as { r: { message_id: string } }[];
      expect(ok.length).toBeGreaterThanOrEqual(1);
      const third = await send();
      expect(third.r.replayed).toBe(true);
      const { n } = await one<{ n: number }>(db.pool, "select count(*)::int n from public.messages where dedupe_key = $1", [key]);
      expect(n).toBe(1);
    });

    it("não membro e viewer não postam; empresa alheia é recusada", async () => {
      const intruder = await pgError(db.pool.query("select public.post_founder_message($1, $2, $3, 'oi', 'k1')", [b.owner, a.tenantId, threadA]));
      expect(intruder.message).toBe("forbidden");
      const viewer = await db.createUser();
      await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [a.tenantId, viewer]);
      const v = await pgError(db.pool.query("select public.post_founder_message($1, $2, $3, 'oi', 'k2')", [viewer, a.tenantId, threadA]));
      expect(v.message).toBe("forbidden");
      // Thread de outro tenant com tenant próprio: não encontra.
      const bThread = (await start(b)).thread_id;
      const cross = await pgError(db.pool.query("select public.post_founder_message($1, $2, $3, 'oi', 'k3')", [a.owner, a.tenantId, bThread]));
      expect(cross.message).toBe("thread_not_found");
    });

    it("mensagens são append-only", async () => {
      const err = await pgError(db.pool.query("update public.messages set body = 'alterado' where thread_id = $1", [threadA]));
      expect(err.message).toContain("append_only");
      const del = await pgError(db.pool.query("delete from public.messages where thread_id = $1", [threadA]));
      expect(del.message).toContain("append_only");
    });

    it("cofundadora só posta com run em execução e lease válido", async () => {
      const run = await startRun(db.pool, a, mandateA);
      const ok = await one<{ r: { message_id: string } }>(db.pool,
        "select public.post_agent_message($1, $2, 'worker-1', 'status', 'Pesquisa iniciada', '{}', true, $3) as r", [a.tenantId, run, `m:${run}`]);
      const replay = await one<{ r: { message_id: string } }>(db.pool,
        "select public.post_agent_message($1, $2, 'worker-1', 'status', 'Pesquisa iniciada', '{}', true, $3) as r", [a.tenantId, run, `m:${run}`]);
      expect(replay.r.message_id).toBe(ok.r.message_id);
      const wrongWorker = await pgError(db.pool.query(
        "select public.post_agent_message($1, $2, 'intruso', 'status', 'x', '{}', true, 'k') ", [a.tenantId, run]));
      expect(wrongWorker.message).toBe("run_not_held");
      await db.pool.query("select public.finish_run($1, $2, 'worker-1', 'succeeded')", [a.tenantId, run]);
      const finished = await pgError(db.pool.query(
        "select public.post_agent_message($1, $2, 'worker-1', 'status', 'x', '{}', true, 'k2')", [a.tenantId, run]));
      expect(finished.message).toBe("run_not_held");
    });
  });

  describe("decisões e invalidação (AC26)", () => {
    it("mudar o nome torna obsoletas as entregas dependentes, inclusive transitivas, e reabre o manifesto", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "Inv");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      const ideia = await founderDecision(t, "ideia", "Padaria artesanal no bairro");
      const nome1 = await founderDecision(t, "nome", "Fornalha");
      const run = await startRun(db.pool, t, mandate, "branding");
      const estrategia = await artifact(t, run, "estrategia", { decisions: [ideia.decision_id] });
      const marca = await artifact(t, run, "marca", { decisions: [nome1.decision_id], artifacts: [estrategia.artifact_id] });
      const textos = await artifact(t, run, "voz_textos", { decisions: [nome1.decision_id], artifacts: [marca.artifact_id] });
      const produto = await artifact(t, run, "produto", { artifacts: [marca.artifact_id, textos.artifact_id] });
      expect((await item(t, "marca")).state).toBe("em_revisao");

      const nome2 = await founderDecision(t, "nome", "Miolo");
      expect(nome2.version).toBe(2);
      expect(nome2.invalidated.map((x) => x.kind).sort()).toEqual(["marca", "produto", "voz_textos"]);
      const statuses = await db.pool.query("select kind, status from public.artifacts where company_id = $1 order by kind", [t.companyId]);
      expect(Object.fromEntries(statuses.rows.map((r) => [r.kind, r.status]))).toEqual({
        estrategia: "valido", marca: "obsoleto", produto: "obsoleto", voz_textos: "obsoleto",
      });
      expect((await item(t, "marca")).state).toBe("pendente");
      expect((await item(t, "produto")).state).toBe("pendente");
      expect((await item(t, "estrategia")).state).toBe("em_revisao");
      const old = await one<{ status: string }>(db.pool, "select status from public.decision_records where id = $1", [nome1.decision_id]);
      expect(old.status).toBe("substituida");
      // Construir sobre a decisão antiga ou entrega obsoleta é recusado.
      const run2 = await startRun(db.pool, t, mandate, "branding", "worker-1");
      const stale = await pgError(db.pool.query(
        "select public.record_artifact($1, $2, 'worker-1', 'marca', 'm', 's', '{}', false, $3, $4)",
        [t.tenantId, run2, [nome1.decision_id], []]));
      expect(stale.message).toBe("dependency_not_current");
      const staleArt = await pgError(db.pool.query(
        "select public.record_artifact($1, $2, 'worker-1', 'produto', 'p', 's', '{}', false, $3, $4)",
        [t.tenantId, run2, [], [marca.artifact_id]]));
      expect(staleArt.message).toBe("dependency_not_current");
      const fresh = await artifact(t, run2, "marca", { decisions: [nome2.decision_id], artifacts: [estrategia.artifact_id] });
      expect(fresh.version).toBe(2);
      expect(produto.version).toBe(1);
    });

    it("primeira decisão de um tópico também invalida entregas feitas sem ela (oferta → textos/produto)", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "Oferta");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      const run = await startRun(db.pool, t, mandate, "copy");
      await artifact(t, run, "voz_textos");
      await artifact(t, run, "pesquisa");
      const r = await founderDecision(t, "oferta", "Assinatura semanal de pães");
      expect(r.invalidated.map((x) => x.kind)).toEqual(["voz_textos"]);
    });

    it("repetir o mesmo valor não cria versão nem invalida", async () => {
      const r1 = await founderDecision(a, "publico", "Famílias do bairro");
      const r2 = await founderDecision(a, "publico", "Famílias do bairro");
      expect(r2).toMatchObject({ decision_id: r1.decision_id, unchanged: true, invalidated: [] });
    });

    it("decisão do fundador exige owner; member não decide", async () => {
      const member = await db.createUser();
      await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [a.tenantId, member]);
      const err = await pgError(db.pool.query("select public.record_founder_decision($1, $2, $3, 'nome', 'X', null, null)",
        [member, a.tenantId, a.companyId]));
      expect(err.message).toBe("forbidden");
    });

    it("delegação exige 'decision.delegate' no mandato e é auditada quando negada", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "SemDelegar");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      const run = await startRun(db.pool, t, mandate, "naming");
      const r = await one<{ r: { denied?: boolean; reason?: string } }>(db.pool,
        "select public.record_delegated_decision($1, $2, 'worker-1', 'nome', 'Auto', 'escolha interna') as r", [t.tenantId, run]);
      expect(r.r).toEqual({ denied: true, reason: "tool_not_allowed" });
      const { n } = await one<{ n: number }>(db.pool,
        "select count(*)::int n from public.audit_events where tenant_id = $1 and outcome = 'denied' and detail->>'tool' = 'decision.delegate'", [t.tenantId]);
      expect(n).toBe(1);
    });

    it("cofundadora decide por delegação, mas não substitui decisão do fundador", async () => {
      const run = await startRun(db.pool, a, mandateA, "naming");
      const delegated = await one<{ r: { decision_id: string } }>(db.pool,
        "select public.record_delegated_decision($1, $2, 'worker-1', 'direcao_visual', 'Editorial e quente', 'escolha interna') as r",
        [a.tenantId, run]);
      expect(delegated.r.decision_id).toBeTruthy();
      await founderDecision(a, "direcao_visual", "Minimalista e fria");
      const err = await pgError(db.pool.query(
        "select public.record_delegated_decision($1, $2, 'worker-1', 'direcao_visual', 'Outra', 'x')", [a.tenantId, run]));
      expect(err.message).toBe("founder_decision_prevails");
    });

    it("revogar o mandato impede novas decisões delegadas", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "Revog");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["decision.delegate"] });
      const run = await startRun(db.pool, t, mandate, "naming");
      await db.pool.query("select public.revoke_mandate($1, $2, $3)", [t.owner, t.tenantId, mandate]);
      const r = await one<{ r: { denied?: boolean; reason?: string } }>(db.pool,
        "select public.record_delegated_decision($1, $2, 'worker-1', 'nome', 'Auto', null) as r", [t.tenantId, run]);
      expect(r.r).toEqual({ denied: true, reason: "mandate_revoked" });
    });
  });

  describe("controle do trabalho da empresa (pausar/retomar/cancelar sem ID de tarefa)", () => {
    const control = (t: Tenant, action: string, actor = t.owner) =>
      one<{ r: { action: string; run_id: string | null; state: string | null } }>(db.pool,
        "select public.request_company_control($1, $2, $3, $4) as r", [actor, t.tenantId, t.companyId, action]).then((x) => x.r);

    it("pausar pega a tarefa ativa no momento do pedido e impede novas fases até retomar", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "Hold");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      const run = await startRun(db.pool, t, mandate, "research");
      expect(await control(t, "pause")).toEqual({ action: "pause", run_id: run, state: "paused" });
      const denied = await pgError(db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'naming', $5)",
        [t.owner, t.tenantId, t.companyId, mandate, randomUUID()]));
      expect(denied.message).toBe("company_on_hold");
      expect(await control(t, "resume")).toEqual({ action: "resume", run_id: run, state: "queued" });
      const ok = await one<{ id: string }>(db.pool, "select public.enqueue_run($1, $2, $3, $4, 'naming', $5) id",
        [t.owner, t.tenantId, t.companyId, mandate, randomUUID()]);
      expect(ok.id).toBeTruthy();
    });

    it("pausar sem tarefa ativa ainda segura a empresa (corrida entre fases)", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "HoldIdle");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      expect(await control(t, "pause")).toEqual({ action: "pause", run_id: null, state: null });
      const denied = await pgError(db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'research', $5)",
        [t.owner, t.tenantId, t.companyId, mandate, randomUUID()]));
      expect(denied.message).toBe("company_on_hold");
    });

    it("pausa concorrente com enfileiramento: a tarefa nova nunca escapa da pausa", async () => {
      for (let i = 0; i < 5; i++) {
        const t = await createTenant(db.pool, () => db.createUser(), `Race${i}`);
        await start(t);
        const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
        await Promise.allSettled([
          db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'research', $5)", [t.owner, t.tenantId, t.companyId, mandate, randomUUID()]),
          control(t, "pause"),
        ]);
        const { rows } = await db.pool.query("select state from public.runs where company_id = $1", [t.companyId]);
        expect(rows.every((r) => r.state === "paused")).toBe(true);
      }
    });

    it("cancelar resolve a tarefa ativa no servidor; só owner controla", async () => {
      const t = await createTenant(db.pool, () => db.createUser(), "Cancel");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      const run = await startRun(db.pool, t, mandate, "research");
      const member = await db.createUser();
      await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
      expect((await pgError(control(t, "pause", member))).message).toBe("forbidden");
      expect(await control(t, "cancel")).toEqual({ action: "cancel", run_id: run, state: "cancel_requested" });
      expect(await control(t, "cancel")).toEqual({ action: "cancel", run_id: null, state: null });
    });
  });

  describe("cancelamento sem worker ativo", () => {
    it("execução na fila cancelada é finalizada; execução com lease válido não", async () => {
      const { enqueue_run: queued } = await one<{ enqueue_run: string }>(db.pool,
        "select public.enqueue_run($1, $2, $3, $4, 'research', $5)", [a.owner, a.tenantId, a.companyId, mandateA, randomUUID()]);
      await db.pool.query("select public.request_run_control($1, $2, $3, 'cancel')", [a.owner, a.tenantId, queued]);
      const fin = await one<{ r: boolean }>(db.pool, "select public.finalize_abandoned_cancel($1, $2) as r", [a.tenantId, queued]);
      expect(fin.r).toBe(true);
      expect((await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [queued])).state).toBe("cancelled");

      const held = await startRun(db.pool, a, mandateA);
      await db.pool.query("select public.request_run_control($1, $2, $3, 'cancel')", [a.owner, a.tenantId, held]);
      const notYet = await one<{ r: boolean }>(db.pool, "select public.finalize_abandoned_cancel($1, $2) as r", [a.tenantId, held]);
      expect(notYet.r).toBe(false);
      expect((await one<{ state: string }>(db.pool, "select state from public.runs where id = $1", [held])).state).toBe("cancel_requested");
    });
  });

  describe("entregas e idempotência", () => {
    it("retry do mesmo passo devolve a mesma entrega", async () => {
      const run = await startRun(db.pool, a, mandateA, "research");
      const first = await artifact(a, run, "pesquisa");
      const again = await artifact(a, run, "pesquisa");
      expect(again).toEqual({ artifact_id: first.artifact_id, version: first.version, replayed: true });
    });

    it("entrega exige run em execução com lease do worker", async () => {
      const run = await startRun(db.pool, a, mandateA, "research");
      const err = await pgError(db.pool.query(
        "select public.record_artifact($1, $2, 'outro', 'pesquisa', 't', 's', '{}', false, '{}', '{}')", [a.tenantId, run]));
      expect(err.message).toBe("run_not_held");
    });
  });

  describe("prontidão (AC27)", () => {
    let t: Tenant;
    let run: string;

    beforeAll(async () => {
      t = await createTenant(db.pool, () => db.createUser(), "Pronta");
      await start(t);
      const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
      run = await startRun(db.pool, t, mandate, "building");
    });

    it("sem entregas, nenhum gate é satisfeito e os bloqueios são listados", async () => {
      const r = await report(t, "pronto_para_revisao");
      expect(r.satisfied).toBe(false);
      expect(r.blockers.map((x) => x.key)).toEqual(["estrategia", "pesquisa", "nome", "marca", "voz_textos", "produto", "aquisicao"]);
    });

    it("entregas simuladas nunca satisfazem gate", async () => {
      for (const k of ["estrategia", "pesquisa", "nome", "marca", "voz_textos", "produto", "aquisicao"]) await artifact(t, run, k, {}, true);
      const r = await report(t, "pronto_para_revisao");
      expect(r.satisfied).toBe(false);
      expect(new Set(r.blockers.map((x) => x.reason))).toEqual(new Set(["entrega_simulada"]));
    });

    it("entregas reais em revisão satisfazem 'pronto_para_revisao', não 'pronto_para_lancar'", async () => {
      const run2 = await startRun(db.pool, t, (await one<{ id: string }>(db.pool,
        "select id from public.mandates where company_id = $1", [t.companyId])).id, "building", "worker-1");
      for (const k of ["estrategia", "pesquisa", "nome", "marca", "voz_textos", "produto", "aquisicao"]) await artifact(t, run2, k);
      expect((await report(t, "pronto_para_revisao")).satisfied).toBe(true);
      const launch = await report(t, "pronto_para_lancar");
      expect(launch.satisfied).toBe(false);
      expect(launch.blockers).toContainEqual({ key: "estrategia", reason: "aguardando_aprovacao_do_fundador" });
      expect(launch.blockers).toContainEqual({ key: "lancamento", reason: "pendente" });
      expect(launch.blockers).toContainEqual({ key: "lancamento", reason: "autorizacao_de_lancamento_ausente" });
    });

    it("aprovação do fundador exige entrega em revisão e válida; dispensa exige justificativa e não vale para o pacote mínimo", async () => {
      const set = (key: string, state: string, just: string | null = null) =>
        db.pool.query("select public.set_readiness_item($1, $2, $3, $4, $5, $6)", [t.owner, t.tenantId, t.companyId, key, state, just]);
      await set("estrategia", "aprovado");
      expect((await item(t, "estrategia")).state).toBe("aprovado");
      expect((await pgError(set("estrategia", "aprovado"))).message).toBe("nothing_to_approve");
      expect((await pgError(set("lancamento", "aprovado"))).message).toBe("nothing_to_approve");
      expect((await pgError(set("aquisicao", "nao_aplicavel", "curto"))).code).toBe("23514");
      expect((await pgError(set("marca", "nao_aplicavel", "Cliente já tem marca registrada própria"))).code).toBe("23514");
      await set("aquisicao", "nao_aplicavel", "Cliente não contratou aquisição nesta fase");
      expect((await item(t, "aquisicao")).state).toBe("nao_aplicavel");
      const member = await db.createUser();
      await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
      const err = await pgError(db.pool.query("select public.set_readiness_item($1, $2, $3, 'pesquisa', 'aprovado', null)",
        [member, t.tenantId, t.companyId]));
      expect(err.message).toBe("forbidden");
    });

    it("declarar pronto sem pré-requisitos é negado e auditado", async () => {
      const r = await one<{ r: { satisfied: boolean } }>(db.pool,
        "select public.claim_readiness($1, $2, $3, 'publicado_e_validado') as r", [t.owner, t.tenantId, t.companyId]);
      expect(r.r.satisfied).toBe(false);
      const audit = await one<{ outcome: string; reasons: string[] }>(db.pool,
        `select outcome, array(select x->>'reason' from jsonb_array_elements(detail->'blockers') x) reasons
         from public.audit_events where tenant_id = $1 and action = 'readiness.claim' order by id desc limit 1`, [t.tenantId]);
      expect(audit.outcome).toBe("denied");
      expect(audit.reasons).toContain("publicacao_nao_verificada");
    });
  });

  describe("isolamento (AC01)", () => {
    const tables = ["conversation_threads", "messages", "decision_records", "artifacts", "artifact_dependencies",
      "readiness_manifests", "readiness_items"];

    it.each(tables)("B não lê linhas de A em %s; A lê as próprias", async (table) => {
      const rowsB = await db.asUser(b.owner, async (c) => (await c.query(`select tenant_id from public.${table}`)).rows);
      expect(rowsB.every((r) => r.tenant_id === b.tenantId)).toBe(true);
      const rowsA = await db.asUser(a.owner, async (c) => (await c.query(`select tenant_id from public.${table}`)).rows);
      expect(rowsA.every((r) => r.tenant_id === a.tenantId)).toBe(true);
    });

    it("A lê as próprias mensagens via RLS", async () => {
      const n = await db.asUser(a.owner, async (c) => (await c.query("select count(*)::int n from public.messages")).rows[0].n);
      expect(n).toBeGreaterThan(0);
    });

    it("relatório de prontidão de empresa alheia aparece como inexistente", async () => {
      const err = await pgError(db.asUser(b.owner, (c) => c.query("select public.readiness_report($1, 'pronto_para_revisao')", [a.companyId])));
      expect(err.message).toBe("company_not_found");
      const own = await db.asUser(a.owner, async (c) =>
        (await c.query("select public.readiness_report($1, 'pronto_para_revisao') r", [a.companyId])).rows[0].r);
      expect(own.gate).toBe("pronto_para_revisao");
    });

    it("cliente autenticado não escreve nem executa funções de escrita do M2", async () => {
      const ins = await pgError(db.asUser(a.owner, (c) =>
        c.query("insert into public.messages (tenant_id, thread_id, role, author_id, body) values ($1, $2, 'fundador', $3, 'x')",
          [a.tenantId, threadA, a.owner])));
      expect(ins.code).toBe("42501");
      for (const sql of [
        "select public.post_founder_message($1, $2, $3, 'x', 'k')",
        "select public.record_founder_decision($1, $2, $3, 'nome', 'X', null, null)",
        "select public.claim_readiness($1, $2, $3, 'pronto_para_revisao')",
      ]) {
        const err = await pgError(db.asUser(a.owner, (c) => c.query(sql, [a.owner, a.tenantId, sql.includes("post_") ? threadA : a.companyId])));
        expect(err.code).toBe("42501");
      }
    });
  });
});
