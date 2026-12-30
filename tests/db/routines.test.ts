import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import type { ModelProvider, ModelRequest } from "@/lib/ai/types";
import { TariffBook } from "@/lib/billing/tariffs";
import { DisabledSourceFetcher, MockSourceFetcher, type SourceFetcher } from "@/lib/routines/compliance-watch";
import { driveRoutineRun, type RoutineRuntime } from "@/lib/routines/driver";
import { ROUTINE_MODEL } from "@/lib/routines/handlers";
import { tick } from "@/lib/routines/scheduler";
import { controlRoutine, createRoutine, runRoutineNow, updateRoutine, type RoutineInputT } from "@/lib/routines/service";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, pgError, setBudget, type Tenant } from "../support/fixtures";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";

// F3 (R-01..R-09) em Postgres real: rotinas, agendador idempotente, Night Shift, orçamento por
// execução e por período, pausa/cancelamento/revogação e monitoramento de compliance.
// Modelo e fontes SIMULADOS (MockModelProvider, provedor falso com tarifa, MockSourceFetcher):
// comprova a mecânica, não integração externa.

const OPUS = new TariffBook([{ version: "anthropic-2026-10-26", provider: ROUTINE_MODEL.provider, model: ROUTINE_MODEL.model, currency: "USD",
  inputPerMTok: 4_000_000n, cachedInputPerMTok: 200_000n, outputPerMTok: 20_000_000n }]);

class FakeProvider implements ModelProvider {
  readonly id = "fake-anthropic";
  calls: ModelRequest[] = [];
  async generate(req: ModelRequest) {
    this.calls.push(req);
    return { text: "Resumo real (provedor falso).", toolCalls: [], usage: { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 200 }, providerRequestId: `req_${this.calls.length}` };
  }
}

// Linhas do banco em asserções de teste.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

const base: Omit<RoutineInputT, "kind"> = { instructions: "", timezone: "America/Sao_Paulo", perRunCapMicros: 0, period: "mes", periodCapMicros: 0 };

describe("F3: rotinas e Night Shift", () => {
  const db = useTestDb();
  const actor = (t: Tenant) => ({ userId: t.owner, email: null });
  const scope = (t: Tenant) => ({ tenantId: t.tenantId, companyId: t.companyId, role: "owner" });
  const mockRt = (fetcher: SourceFetcher = new DisabledSourceFetcher(), now?: () => Date, sourceIds?: string[]): RoutineRuntime =>
    ({ fetcher, now, sourceIds, gateway: { mode: "mock", providers: {}, mock: new MockModelProvider(), tariffs: new TariffBook([]) } });

  async function company(name: string) {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    return t;
  }
  const routine = (id: string) => one<Row>(db.pool, "select * from public.routines where id = $1", [id]);
  const occurrences = (id: string) => db.pool.query("select * from public.routine_runs where routine_id = $1 order by created_at", [id]).then((r) => r.rows);
  const makeDue = (id: string, ago = "1 minute") => db.pool.query(`update public.routines set next_run_at = date_trunc('minute', now()) - interval '${ago}' where id = $1`, [id]);
  const drive = (t: Tenant, runId: string, rt: RoutineRuntime = mockRt()) => driveRoutineRun(db.pool, t.tenantId, runId, { workerId: `w-${randomUUID()}`, runtime: rt });
  async function runNow(t: Tenant, id: string, rt?: RoutineRuntime) {
    const r = await runRoutineNow(db.pool, actor(t), scope(t), id);
    expect(r.status).toBe("enfileirada");
    return { ...r, drive: await drive(t, r.run_id!, rt) };
  }

  describe("CRUD, mandato e ferramentas (R-01, R-02)", () => {
    it("criar concede mandato próprio (routine/operating) com ferramentas internas; editar troca o mandato; cancelar revoga", async () => {
      const t = await company("Crud");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      const r = await routine(routineId);
      expect(r).toMatchObject({ kind: "night_shift", status: "ativa", timezone: "America/Sao_Paulo", version: 1, schedule: { frequency: "diaria", time: "00:00" } });
      expect(new Date(r.next_run_at).getUTCHours()).toBe(3); // 00:00 em São Paulo
      const m = await one<Row>(db.pool, "select * from public.mandates where id = $1", [r.mandate_id]);
      expect(m).toMatchObject({ purpose: "routine", kind: "autonomo", status: "active", scope: { phases: ["operating"] } });
      expect(m.scope.tools.sort()).toEqual(["preview.expire", "report.write", "tasks.write"]);

      await updateRoutine(db.pool, actor(t), scope(t), routineId, { tools: ["tasks.write", "report.write", "pipeline.advance"], schedule: { frequency: "semanal", time: "07:30", weekdays: [1] } });
      const r2 = await routine(routineId);
      expect(r2.version).toBe(2);
      expect(r2.mandate_id).not.toBe(r.mandate_id);
      expect((await one(db.pool, "select status from public.mandates where id = $1", [r.mandate_id])).status).toBe("revoked");
      expect(new Date(r2.next_run_at).getUTCDay()).toBe(1);

      await controlRoutine(db.pool, actor(t), scope(t), routineId, "pause");
      expect((await routine(routineId)).status).toBe("pausada");
      await controlRoutine(db.pool, actor(t), scope(t), routineId, "resume");
      await controlRoutine(db.pool, actor(t), scope(t), routineId, "cancel");
      expect((await routine(routineId)).status).toBe("cancelada");
      expect((await one(db.pool, "select status from public.mandates where id = $1", [r2.mandate_id])).status).toBe("revoked");
      const again = await pgError(updateRoutine(db.pool, actor(t), scope(t), routineId, { name: "X" }));
      expect(again.message).toBe("routine_cancelled");
    });

    it("ferramenta de efeito externo é recusada no banco, mesmo chamando a função direto", async () => {
      const t = await company("Tools");
      for (const tool of ["deploy.publish", "ads.activate", "email.send", "purchase", "account.connect"]) {
        const e = await pgError(db.pool.query(
          `select public.create_routine($1, $2, $3, 'custom', 'x', 'y', '', '{"frequency":"diaria","time":"08:00"}', 'UTC', $4, 'USD', 0, 'mes', 0, 0, now() + interval '1 day', now() + interval '1 hour')`,
          [t.owner, t.tenantId, t.companyId, JSON.stringify(["tasks.write", tool])]));
        expect(e.message).toBe("routine_tool_not_allowed");
      }
      const other = await db.createUser();
      const e = await pgError(createRoutine(db.pool, { userId: other, email: null }, scope(t), { ...base, kind: "night_shift" }));
      expect(e.message).toBe("forbidden");
    });
  });

  describe("agendador (R-04)", () => {
    it("dois agendadores simultâneos e ticks repetidos criam UMA ocorrência por instante", async () => {
      const t = await company("Tick");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      await makeDue(routineId);
      const before = (await routine(routineId)).next_run_at;
      const [a, b] = await Promise.all([tick(db.pool), tick(db.pool)]);
      await tick(db.pool);
      const mine = [...a, ...b].filter((x) => x.routineId === routineId);
      expect(mine.filter((x) => x.status === "enfileirada")).toHaveLength(1);
      const occ = await occurrences(routineId);
      expect(occ).toHaveLength(1);
      expect(occ[0]).toMatchObject({ status: "enfileirada", trigger: "agenda" });
      expect(new Date(occ[0].scheduled_for).getTime()).toBe(new Date(before).getTime());
      expect(new Date((await routine(routineId)).next_run_at).getTime()).toBeGreaterThan(Date.now());
      const run = await one(db.pool, "select purpose, phase, state from public.runs where id = $1", [occ[0].run_id]);
      expect(run).toEqual({ purpose: "routine", phase: "operating", state: "queued" });
      // Despacho duplicado da mesma run: só um worker reivindica.
      const [d1, d2] = await Promise.all([drive(t, occ[0].run_id), drive(t, occ[0].run_id)]);
      expect([d1.outcome.kind, d2.outcome.kind].sort()).toEqual(["finished", "not_claimed"]);
      expect((await occurrences(routineId))[0].status).toBe("concluida");
    });

    it("ocorrência muito atrasada é registrada como perdida, sem execução fora de hora", async () => {
      const t = await company("Late");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      await makeDue(routineId, "3 hours");
      await tick(db.pool);
      const [o] = await occurrences(routineId);
      expect(o).toMatchObject({ status: "pulada", skip_reason: "ocorrencia_perdida", run_id: null });
      expect((await routine(routineId)).status).toBe("ativa");
    });

    it("pausada não roda (nem manual); mandato revogado pede renovação; kill switch pula", async () => {
      const t = await company("Ctrl");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      await controlRoutine(db.pool, actor(t), scope(t), routineId, "pause");
      await makeDue(routineId);
      await tick(db.pool);
      expect(await occurrences(routineId)).toHaveLength(0);
      expect((await pgError(runRoutineNow(db.pool, actor(t), scope(t), routineId))).message).toBe("routine_not_runnable");
      await controlRoutine(db.pool, actor(t), scope(t), routineId, "resume");

      await db.pool.query("insert into public.kill_switches (scope, tenant_id, reason) values ('tenant', $1, 'teste')", [t.tenantId]);
      await makeDue(routineId);
      await tick(db.pool);
      expect((await occurrences(routineId)).at(-1)).toMatchObject({ status: "pulada", skip_reason: "kill_switch" });
      await db.pool.query("update public.kill_switches set active = false where tenant_id = $1", [t.tenantId]);

      const r = await routine(routineId);
      await db.pool.query("select public.revoke_mandate($1, $2, $3)", [t.owner, t.tenantId, r.mandate_id]);
      await makeDue(routineId, "2 minutes");
      await tick(db.pool);
      expect((await occurrences(routineId)).at(-1)).toMatchObject({ status: "pulada", skip_reason: "mandato_invalido" });
      expect((await routine(routineId)).status).toBe("requer_renovacao");
      expect((await pgError(controlRoutine(db.pool, actor(t), scope(t), routineId, "resume"))).message).toBe("routine_needs_renewal");
      await updateRoutine(db.pool, actor(t), scope(t), routineId, {});
      const renewed = await routine(routineId);
      expect(renewed.status).toBe("ativa");
      expect(renewed.mandate_id).not.toBe(r.mandate_id);
    });

    it("cancelar durante a execução: a ocorrência termina cancelada e o mandato é revogado no meio", async () => {
      const t = await company("Cancel");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      const r = await runRoutineNow(db.pool, actor(t), scope(t), routineId);
      await controlRoutine(db.pool, actor(t), scope(t), routineId, "cancel");
      const d = await drive(t, r.run_id!);
      expect(d.outcome.kind).toBe("cancelado_sem_worker");
      expect((await occurrences(routineId))[0].status).toBe("cancelada");
      // Worker com lease ativo: o gate nega o próximo passo (mandato revogado) e a ocorrência falha visível.
      const t2 = await company("Cancel2");
      const { routineId: id2 } = await createRoutine(db.pool, actor(t2), scope(t2), { ...base, kind: "night_shift" });
      const r2 = await runRoutineNow(db.pool, actor(t2), scope(t2), id2);
      const m = (await routine(id2)).mandate_id;
      await db.pool.query("select public.claim_run($1, $2, 'outro', 60)", [t2.tenantId, r2.run_id]);
      await db.pool.query("select public.revoke_mandate($1, $2, $3)", [t2.owner, t2.tenantId, m]);
      const auth = await one<{ r: { allowed: boolean; reason: string } }>(db.pool, "select public.authorize_step($1, $2, 'outro', 'tasks.write') r", [t2.tenantId, r2.run_id]);
      expect(auth.r).toMatchObject({ allowed: false, reason: "mandate_revoked" });
    });
  });

  describe("Night Shift (R-05, R-06)", () => {
    it("identifica pendências, prepara tarefas sem duplicar, relata na conversa e não faz nada externo", async () => {
      const t = await company("Noite");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      const first = await runNow(t, routineId);
      expect(first.drive.outcome).toEqual({ kind: "finished", to: "succeeded" });
      const tasks = async () => (await db.pool.query("select dedupe_key, status, requires_founder from public.tasks where company_id = $1 order by dedupe_key", [t.companyId])).rows;
      expect(await tasks()).toEqual([{ dedupe_key: "trabalho:autorizar", status: "aberta", requires_founder: true }]);
      const [o] = await occurrences(routineId);
      expect(o.status).toBe("concluida");
      expect(o.summary).toMatch(/1 pendência/);
      expect(o.cost_micros).toBe("0");
      const msg = await one(db.pool, "select body, simulated, refs from public.messages where run_id = $1", [first.run_id]);
      expect(msg.body).toMatch(/Turno da noite/);

      // Segunda noite: mesma pendência não duplica.
      await runNow(t, routineId);
      expect(await tasks()).toHaveLength(1);

      // Fundador autoriza o trabalho: a pendência some e a tarefa é fechada com evidência.
      await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate"] });
      await db.pool.query("update public.mandates set purpose = 'pipeline' where company_id = $1 and purpose <> 'routine'", [t.companyId]);
      await runNow(t, routineId);
      // Sem delegação, a próxima pendência passa a ser a decisão da ideia (do fundador).
      expect(await tasks()).toEqual([{ dedupe_key: "decisao:ideia", status: "aberta", requires_founder: true },
        { dedupe_key: "trabalho:autorizar", status: "concluida", requires_founder: true }]);

      // Nada externo: nenhuma aprovação, release, publicação ou anúncio.
      for (const table of ["approvals", "releases", "deployments"]) {
        expect(Number((await one(db.pool, `select count(*) n from public.${table} where company_id = $1`, [t.companyId])).n)).toBe(0);
      }
    });

    it("com pipeline.advance, avança a criação interna até a decisão do fundador; sem a ferramenta, não avança", async () => {
      const t = await company("Avanca");
      await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate", "decision.delegate"] });
      const { routineId: semFerramenta } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      await runNow(t, semFerramenta);
      expect(Number((await one(db.pool, "select count(*) n from public.artifacts where company_id = $1", [t.companyId])).n)).toBe(0);
      await controlRoutine(db.pool, actor(t), scope(t), semFerramenta, "cancel");

      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift", tools: ["tasks.write", "report.write", "pipeline.advance"] });
      const r = await runNow(t, routineId);
      expect(r.drive.outcome).toEqual({ kind: "finished", to: "succeeded" });
      const [o] = await occurrences(routineId);
      const acao = (o.result.acoes as { acao: string; fasesExecutadas: number; parada: string }[]).find((a) => a.acao === "avancar_criacao_interna")!;
      expect(acao.fasesExecutadas).toBeGreaterThan(0);
      expect(Number((await one(db.pool, "select count(*) n from public.artifacts where company_id = $1", [t.companyId])).n)).toBeGreaterThan(0);
      for (const table of ["approvals", "releases", "deployments"]) {
        expect(Number((await one(db.pool, `select count(*) n from public.${table} where company_id = $1`, [t.companyId])).n)).toBe(0);
      }
    });

    it("rotina não usa ferramenta fora do mandato: chamar deploy.publish no gate é negado e auditado", async () => {
      const t = await company("Gate");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "night_shift" });
      const r = await runRoutineNow(db.pool, actor(t), scope(t), routineId);
      await db.pool.query("select public.claim_run($1, $2, 'w', 60)", [t.tenantId, r.run_id]);
      for (const tool of ["deploy.publish", "ads.activate", "sandbox.exec", "model.generate"]) {
        const a = await one<{ r: { allowed: boolean; reason: string } }>(db.pool, "select public.authorize_step($1, $2, 'w', $3) r", [t.tenantId, r.run_id, tool]);
        expect(a.r).toEqual({ allowed: false, reason: "tool_not_allowed" });
      }
    });
  });

  describe("orçamento por execução e por período (R-03)", () => {
    it("modo real com provedor falso: reserva antes, liquida pelo uso, bloqueia acima do teto e pula sem saldo no período", async () => {
      const t = await company("Verba");
      await setBudget(db.pool, t, 50_000_000, 50_000_000);
      const provider = new FakeProvider();
      const real: RoutineRuntime = { fetcher: new DisabledSourceFetcher(), gateway: { mode: "real", providers: { anthropic: provider }, mock: new MockModelProvider(), tariffs: OPUS } };
      // Limite superior da chamada ≈ entrada estimada × US$ 4/MTok + 1500 × US$ 20/MTok ≈ 31.000 micros.
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), {
        ...base, kind: "custom", objective: "Resumo diário", tools: ["tasks.write", "report.write", "model.generate"],
        perRunCapMicros: 10_000, period: "dia", periodCapMicros: 36_000 });
      const blocked = await runNow(t, routineId, real);
      expect(blocked.drive.outcome).toEqual({ kind: "stopped", reason: "budget:run" });
      expect(provider.calls).toHaveLength(0);
      expect((await occurrences(routineId))[0]).toMatchObject({ status: "falhou", cost_micros: "0" });

      await updateRoutine(db.pool, actor(t), scope(t), routineId, { perRunCapMicros: 36_000 });
      const okRun = await runNow(t, routineId, real);
      expect(okRun.drive.outcome).toEqual({ kind: "finished", to: "succeeded" });
      expect(provider.calls).toHaveLength(1);
      const paid = (await occurrences(routineId))[1];
      expect(paid.status).toBe("concluida");
      expect(Number(paid.cost_micros)).toBe(8_000); // 1000 × 4 + 200 × 20 (micros por token)
      expect(paid.summary).toContain("Resumo real");

      // Saldo do período (36.000 − 8.000) abaixo do limite superior (≥ 30.000): a reserva é negada e nada é chamado.
      const third = await runNow(t, routineId, real);
      expect(third.drive.outcome).toEqual({ kind: "stopped", reason: "budget:run" });
      expect((await occurrences(routineId))[2]).toMatchObject({ status: "falhou", cost_micros: "0" });
      expect(provider.calls).toHaveLength(1);

      // Gasto do período esgotado: a ocorrência nem começa.
      await db.pool.query("update public.routine_runs set cost_micros = 36000 where id = $1", [paid.id]);
      const skip = await runRoutineNow(db.pool, actor(t), scope(t), routineId);
      expect(skip).toMatchObject({ status: "pulada", reason: "sem_orcamento_no_periodo" });
    });

    it("modo real sem provedor configurado falha visível (nunca vira simulação)", async () => {
      const t = await company("SemProv");
      const rt: RoutineRuntime = { fetcher: new DisabledSourceFetcher(), gateway: { mode: "real", providers: {}, mock: new MockModelProvider(), tariffs: new TariffBook([]) } };
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "custom", objective: "x", tools: ["tasks.write", "report.write", "model.generate"] });
      const r = await runNow(t, routineId, rt);
      expect(r.drive.outcome).toEqual({ kind: "stopped", reason: "budget:provider_not_configured" });
      expect((await one(db.pool, "select state from public.runs where id = $1", [r.run_id])).state).toBe("failed");
      expect((await occurrences(routineId))[0].summary).toMatch(/falhou/);
    });
  });

  describe("monitoramento de compliance (R-09)", () => {
    // Fontes próprias do teste: nunca toca o cache global das fontes oficiais (o banco de teste pode ser o Supabase compartilhado).
    const created: string[] = [];
    afterAll(async () => {
      // Desativa as fontes de teste para que um monitor real nunca as consulte.
      await db.pool.query("update public.compliance_sources set active = false where id = any($1)", [created]);
    });
    async function testSources(...names: string[]) {
      const tag = randomUUID().slice(0, 6).toUpperCase();
      const ids = names.map((n) => `T${n}-${tag}`);
      created.push(...ids);
      for (const id of ids) {
        await db.pool.query("insert into public.compliance_sources (id, title, url) values ($1, $2, $3)", [id, `Fonte de teste ${id}`, `https://teste.invalid/${id}`]);
      }
      return ids;
    }
    const url = (id: string) => `https://teste.invalid/${id}`;

    it("linha de base, indisponibilidade, possível mudança com diff e tarefa de revisão; cache global compartilhado", async () => {
      const [L, A] = await testSources("L", "A");
      const fetcher = new MockSourceFetcher({ [url(L)]: "<html><p>Art. 1º Texto original.</p><p>Art. 2º Outro.</p></html>", [url(A)]: { status: 503 } });
      const rt = (now?: () => Date) => mockRt(fetcher, now, [L, A]);
      const t = await company("Conf");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "compliance_monitor" });
      await runNow(t, routineId, rt());
      expect(fetcher.calls).toHaveLength(2);
      const findings = async (c: Tenant) => (await db.pool.query("select source_id, kind, status, changes, task_id from public.compliance_findings where company_id = $1 order by source_id, detected_at", [c.companyId])).rows;
      expect((await findings(t)).map((f) => [f.source_id, f.kind])).toEqual([[A, "fonte_indisponivel"], [L, "linha_de_base"]]);

      // Outra empresa no mesmo intervalo: usa o cache, não consulta de novo.
      const t2 = await company("Conf2");
      const { routineId: r2 } = await createRoutine(db.pool, actor(t2), scope(t2), { ...base, kind: "compliance_monitor" });
      await runNow(t2, r2, rt());
      expect(fetcher.calls).toHaveLength(2);
      // Duas horas depois: só a fonte que falhou é consultada de novo (falha não fica em cache por 24 h).
      await runNow(t2, r2, rt(() => new Date(Date.now() + 2 * 3600_000)));
      expect(fetcher.calls).toEqual([url(A), url(L), url(A)]);
      // A fonte volta: a lacuna de indisponibilidade é encerrada e vira linha de base.
      fetcher.pages[url(A)] = "<html><p>Resolução CD/ANPD nº 1.</p></html>";
      await runNow(t2, r2, rt(() => new Date(Date.now() + 4 * 3600_000)));
      // A lacuna de indisponibilidade é uma por dia UTC: se o "+2 h" cruzou a meia-noite UTC, há uma segunda (correto).
      const crossed = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10) !== new Date().toISOString().slice(0, 10);
      const gaps = crossed ? 2 : 1;
      expect((await findings(t2)).map((f) => [f.kind, f.status]).sort()).toEqual(
        [...Array(gaps).fill(["fonte_indisponivel", "registrada"]), ["linha_de_base", "registrada"], ["linha_de_base", "registrada"]]);
      fetcher.pages[url(A)] = { status: 503 };
      expect((await findings(t2)).map((f) => f.kind).sort()).toEqual([...Array(gaps).fill("fonte_indisponivel"), "linha_de_base", "linha_de_base"]);

      // A página muda; no próximo intervalo a rotina registra possível mudança e cria tarefa de revisão jurídica.
      fetcher.pages[url(L)] = "<html><p>Art. 1º Texto ALTERADO.</p><p>Art. 2º Outro.</p></html>";
      const later = () => new Date(Date.now() + 25 * 3600_000);
      await runNow(t, routineId, rt(later));
      const change = (await findings(t)).find((f) => f.kind === "possivel_mudanca")!;
      expect(change.source_id).toBe(L);
      expect(change.changes).toEqual([{ tipo: "entrou", texto: "Art. 1º Texto ALTERADO." }, { tipo: "saiu", texto: "Art. 1º Texto original." }]);
      const task = await one(db.pool, "select kind, requires_founder, status, title from public.tasks where id = $1", [change.task_id]);
      expect(task).toMatchObject({ kind: "revisao_juridica", requires_founder: true, status: "aberta" });
      const occ = (await occurrences(routineId)).at(-1);
      expect(occ.summary).toMatch(/1 possível\(is\) mudança/);
      // Repetir não duplica o achado nem a tarefa.
      await runNow(t, routineId, rt(later));
      expect((await findings(t)).filter((f) => f.kind === "possivel_mudanca")).toHaveLength(1);
    });

    it("consulta desligada não inventa indisponibilidade nem conclusão", async () => {
      const [X] = await testSources("X");
      const t = await company("Off");
      const { routineId } = await createRoutine(db.pool, actor(t), scope(t), { ...base, kind: "compliance_monitor" });
      await runNow(t, routineId, mockRt(new DisabledSourceFetcher(), undefined, [X]));
      expect(Number((await one(db.pool, "select count(*) n from public.compliance_findings where company_id = $1", [t.companyId])).n)).toBe(0);
      expect(Number((await one(db.pool, "select count(*) n from public.compliance_source_checks where source_id = $1", [X])).n)).toBe(0);
      expect((await occurrences(routineId))[0].summary).toMatch(/desligada/);
    });
  });

  describe("isolamento (RLS)", () => {
    it("outro tenant não vê rotinas, ocorrências, tarefas ou achados; fontes oficiais são legíveis", async () => {
      const a = await company("IsoA");
      const b = await company("IsoB");
      const { routineId } = await createRoutine(db.pool, actor(a), scope(a), { ...base, kind: "night_shift" });
      await runNow(a, routineId);
      const counts = await db.asUser(b.owner, async (c) => {
        const n = async (sql: string) => Number((await c.query(sql)).rows[0].n);
        return [await n("select count(*) n from public.routines"), await n("select count(*) n from public.routine_runs"),
          await n("select count(*) n from public.tasks"), await n("select count(*) n from public.compliance_findings"), await n("select count(*) n from public.compliance_sources")];
      });
      expect(counts.slice(0, 4)).toEqual([0, 0, 0, 0]);
      expect(counts[4]).toBeGreaterThan(0);
      const own = await db.asUser(a.owner, async (c) => Number((await c.query("select count(*) n from public.tasks")).rows[0].n));
      expect(own).toBe(1);
      const cross = await pgError(updateRoutine(db.pool, actor(b), scope(b), routineId, { name: "invadida" }));
      expect(cross.message).toBe("routine_not_found");
      const direct = await pgError(db.asUser(a.owner, (c) => c.query("select public.run_routine_now($1, $2, $3, now())", [a.owner, a.tenantId, routineId])));
      expect(direct.code).toBe("42501");
    });
  });
});
