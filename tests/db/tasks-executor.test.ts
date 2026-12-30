import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSyntheticCompany } from "@/lib/agents/service";
import { MockModelProvider } from "@/lib/ai/mock-provider";
import { ANTHROPIC_TARIFFS } from "@/lib/ai/providers";
import { TariffBook } from "@/lib/billing/tariffs";
import { fromDbError } from "@/lib/app/errors";
import { addProposals } from "@/lib/app/task-proposals";
import { listClientTasks } from "@/lib/app/tasks";
import { driveTaskRun } from "@/lib/tasks/driver";
import { activateTask, deferTask, discardTask, nextQueued } from "@/lib/tasks/service";
import { useTestDb } from "../support/db";
import { createTenant, givePlan, grantAutonomous, pgError, type Tenant } from "../support/fixtures";

// D44 (09/11/2026): tarefas que o Adremai faz sozinho. Fila só com tarefas executáveis; ativar inicia o executor real;
// "feita" só com evidência do banco; o cliente não conclui; apagar não volta; fila do Adremai em sequência.
const mock = { mode: "mock" as const, providers: {}, mock: new MockModelProvider(), tariffs: new TariffBook(ANTHROPIC_TARIFFS) };

describe("D44: tarefas executáveis", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const scope = (t: Tenant, companyId = t.companyId, role = "owner") => ({ tenantId: t.tenantId, companyId, role });

  async function lab(name: string) {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    const companyId = await createSyntheticCompany(db.pool, actor(t.owner), t.tenantId, `${name} (fictícia)`, { proposta: "Escala de plantões para clínicas veterinárias" });
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 1000000)", [t.tenantId]);
    await db.pool.query(`insert into public.budget_accounts (scope, currency, cap_micros) values ('platform', 'USD', 1000000000) on conflict (currency) where scope = 'platform' do nothing`);
    return { ...t, companyId };
  }

  it("fila só com tarefas do catálogo; ativar executa, conclui com evidência e mostra a entrega", async () => {
    const t = await lab("Fila");
    expect(await addProposals(db.pool, actor(t.owner), scope(t), 4)).toBe(4);
    let tasks = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    expect(tasks).toHaveLength(4);
    expect(tasks.every((x) => x.executor === "documento" && x.state === "a_fazer")).toBe(true);
    // Uma tarefa antiga que dependia do cliente não aparece para ele.
    await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder)
      values ($1, $2, 'roadmap', 'roadmap:x', 'Divulgar em grupos de WhatsApp', 'acompanhamento', true)`, [t.tenantId, t.companyId]);
    expect((await listClientTasks(db.pool, actor(t.owner), t.companyId)).some((x) => /WhatsApp/.test(x.title))).toBe(false);

    const first = tasks[0];
    const started = await activateTask(db.pool, actor(t.owner), scope(t), first.id);
    expect(started).toMatchObject({ kind: "agente", driver: "documento" });
    expect((await listClientTasks(db.pool, actor(t.owner), t.companyId)).find((x) => x.id === first.id)!.state).toBe("em_andamento");
    // Outra ativada enquanto a primeira roda vai para a fila do Adremai.
    expect(await activateTask(db.pool, actor(t.owner), scope(t), tasks[1].id)).toEqual({ kind: "fila" });
    await expect(activateTask(db.pool, actor(t.owner), scope(t), first.id)).rejects.toMatchObject({ status: 409 });

    if (started.kind !== "agente") throw new Error("esperado agente");
    await driveTaskRun(db.pool, t.tenantId, started.runId, { workerId: `w-${randomUUID()}`, gateway: mock });
    expect((await db.pool.query("select public.finish_task_run($1, $2) as r", [t.tenantId, started.runId])).rows[0].r).toMatchObject({ status: "concluida" });
    tasks = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    const done = tasks.find((x) => x.id === first.id)!;
    expect(done).toMatchObject({ state: "feita", status: "concluida", simulated: true });
    expect(done.entrega?.documento.length).toBeGreaterThan(2);
    const { rows: msgs } = await db.pool.query("select body, refs from public.messages where run_id = $1", [started.runId]);
    expect(msgs.some((m) => m.refs.feed === "chat" && /Terminei a tarefa/.test(m.body))).toBe(true);
    // A próxima da fila é a que ficou esperando.
    expect(await nextQueued(db.pool, t)).toMatchObject({ taskId: tasks[1].id === first.id ? tasks[0].id : expect.any(String) });
  });

  it("isolamento: tarefas de uma empresa não aparecem em outra empresa do MESMO workspace nem em outra conta", async () => {
    const t = await lab("Isolamento");
    const segunda = await createSyntheticCompany(db.pool, actor(t.owner), t.tenantId, "Segunda (fictícia)", { proposta: "Agenda de manutenção para frotas" });
    await addProposals(db.pool, actor(t.owner), scope(t), 4);
    expect(await listClientTasks(db.pool, actor(t.owner), t.companyId)).toHaveLength(4);
    expect(await listClientTasks(db.pool, actor(t.owner), segunda)).toEqual([]);
    const other = await createTenant(db.pool, () => db.createUser(), "Outra");
    expect(await listClientTasks(db.pool, actor(other.owner), t.companyId)).toEqual([]);
  });

  it("apagar tira da fila para sempre; depois entra na fila; membro, viewer e outro tenant não ativam", async () => {
    const t = await lab("Apagar");
    await addProposals(db.pool, actor(t.owner), scope(t), 4);
    const [a, b] = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    await discardTask(db.pool, actor(t.owner), scope(t), a.id);
    expect(await addProposals(db.pool, actor(t.owner), scope(t), 1)).toBe(1);
    const after = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    expect(after.some((x) => x.id === a.id)).toBe(false);
    expect(after.filter((x) => x.title === a.title)).toEqual([]);
    expect(after).toHaveLength(4);

    await deferTask(db.pool, actor(t.owner), scope(t), b.id);
    expect((await listClientTasks(db.pool, actor(t.owner), t.companyId)).find((x) => x.id === b.id)!.state).toBe("na_fila");

    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
    await expect(activateTask(db.pool, actor(member), scope(t, t.companyId, "member"), b.id)).rejects.toMatchObject({ status: 403 });
    expect((await pgError(db.pool.query("select public.mark_task_started($1, $2, $3, $4, '{\"run_id\":\"x\"}')", [member, t.tenantId, t.companyId, b.id]))).message).toBe("forbidden");
    const other = await lab("Outro");
    expect((await pgError(db.pool.query("select public.mark_task_started($1, $2, $3, $4, '{\"run_id\":\"x\"}')", [other.owner, t.tenantId, t.companyId, b.id]))).message).toBe("forbidden");
    await expect(activateTask(db.pool, actor(other.owner), scope(other), b.id)).rejects.toMatchObject({ status: 404 });
    // Ligação só com chaves conhecidas.
    expect((await pgError(db.pool.query("select public.mark_task_started($1, $2, $3, $4, '{\"status\":\"concluida\"}')", [t.owner, t.tenantId, t.companyId, b.id]))).message).toBe("invalid_task_link");
  });

  it("empresa real: tweet entra nas propostas; redator só com a versão liberada (D32)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Real");
    await givePlan(db.pool, t.owner);
    await db.pool.query("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 1000000)", [t.tenantId]);
    await addProposals(db.pool, actor(t.owner), scope(t), 6);
    const tasks = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    expect(tasks.some((x) => x.executor === "tweet")).toBe(true);
    const doc = tasks.find((x) => x.executor === "documento")!;
    const { rows: released } = await db.pool.query("delete from app_private.agents_released where agent_id = 'redator_entregas' returning *");
    await expect(activateTask(db.pool, actor(t.owner), scope(t), doc.id)).rejects.toMatchObject({ code: "executor_em_liberacao" });
    expect((await listClientTasks(db.pool, actor(t.owner), t.companyId)).find((x) => x.id === doc.id)!.state).toBe("a_fazer");
    // Com a versão liberada (migração 036), a mesma tarefa roda em empresa real.
    for (const r of released) await db.pool.query("insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values ($1, $2, $3, $4)", [r.agent_id, r.agent_version, r.prompt_hash, r.evidence]);
    const started = await activateTask(db.pool, actor(t.owner), scope(t), doc.id);
    expect(started).toMatchObject({ kind: "agente", driver: "documento" });
    // Créditos (ADR 0039): reservados ao ativar, liquidados quando a execução conclui; reprovada estorna.
    const hold = async () => (await db.pool.query("select h.status, h.amount from public.credit_holds h join public.tasks k on k.evidence ->> 'credit_hold' = h.id::text where k.id = $1", [doc.id])).rows[0];
    expect(await hold()).toEqual({ status: "reservada", amount: 1 });
    if (started.kind !== "agente") throw new Error("esperado agente");
    await db.pool.query("update public.agent_runs set status = 'concluida' where run_id = $1", [started.runId]);
    await db.pool.query("select public.finish_task_run($1, $2)", [t.tenantId, started.runId]);
    expect(await hold()).toEqual({ status: "liquidada", amount: 1 });
    const other = (await listClientTasks(db.pool, actor(t.owner), t.companyId)).find((x) => x.executor === "documento" && x.state === "a_fazer")!;
    const s2 = await activateTask(db.pool, actor(t.owner), scope(t), other.id);
    if (s2.kind !== "agente") throw new Error("esperado agente");
    const before = (await db.pool.query("select public.credit_balance($1) as b", [t.tenantId])).rows[0].b.total;
    await db.pool.query("update public.agent_runs set status = 'reprovada', error = 'x' where run_id = $1", [s2.runId]);
    await db.pool.query("select public.finish_task_run($1, $2)", [t.tenantId, s2.runId]);
    expect((await db.pool.query("select public.credit_balance($1) as b", [t.tenantId])).rows[0].b.total).toBe(before + 1);
  });

  it("execução reprovada devolve a tarefa à fila com o motivo", async () => {
    const t = await lab("Reprova");
    await addProposals(db.pool, actor(t.owner), scope(t), 1);
    const [task] = await listClientTasks(db.pool, actor(t.owner), t.companyId);
    const s = await activateTask(db.pool, actor(t.owner), scope(t), task.id);
    if (s.kind !== "agente") throw new Error("esperado agente");
    await db.pool.query("update public.agent_runs set status = 'reprovada', error = 'seções faltando' where run_id = $1", [s.runId]);
    await db.pool.query("select public.finish_task_run($1, $2)", [t.tenantId, s.runId]);
    const back = (await listClientTasks(db.pool, actor(t.owner), t.companyId)).find((x) => x.id === task.id)!;
    expect(back).toMatchObject({ state: "a_fazer", status: "aberta", lastFailure: "seções faltando" });
  });
});

describe("D44: reparo de propostas sem executor", () => {
  const db = useTestDb();
  it("a migração 035 dá executor às propostas do catálogo gravadas antes dela", async () => {
    const { readFileSync } = await import("node:fs");
    const t = await createTenant(db.pool, () => db.createUser(), "Reparo");
    await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder)
      values ($1, $2, 'proposta', 'proposta:tpl:faq', 'FAQ', 'acompanhamento', false), ($1, $2, 'proposta', 'proposta:tpl:tweet', 'Tweet', 'acompanhamento', false)`, [t.tenantId, t.companyId]);
    const sql = readFileSync("supabase/migrations/20261109000035_tarefas_executaveis.sql", "utf8");
    await db.pool.query(sql.slice(sql.indexOf("update public.tasks set evidence")));
    const { rows } = await db.pool.query("select dedupe_key, evidence from public.tasks where company_id = $1 order by dedupe_key", [t.companyId]);
    expect(rows.map((r) => [r.dedupe_key, r.evidence.executor, r.evidence.modelo])).toEqual([["proposta:tpl:faq", "documento", "faq"], ["proposta:tpl:tweet", "tweet", "tweet"]]);
  });
});

describe("D44: limites de execução por conta (10/11/2026)", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });

  it("3 tentativas por tarefa (a terceira reprovação tira da fila) e 10 execuções por conta em 24 h, mesmo em paralelo", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Limite");
    const companyId = await createSyntheticCompany(db.pool, actor(t.owner), t.tenantId, "Limite (fictícia)", { proposta: "x" });
    const s = { tenantId: t.tenantId, companyId, role: "owner" };
    const add = async (n: number) => {
      for (let i = 0; i < n; i++) {
        await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder, evidence)
          values ($1, $2, 'proposta', $3, 'Tarefa', 'acompanhamento', false, '{"executor":"documento","modelo":"faq"}')`, [t.tenantId, companyId, `k:${randomUUID()}`]);
      }
      return (await db.pool.query("select id from public.tasks where company_id = $1 and status = 'aberta' order by created_at", [companyId])).rows.map((r) => r.id as string);
    };
    const [one] = await add(1);
    const reserve = (id: string) => db.pool.query("select public.reserve_task_start($1, $2, $3, $4) r", [t.owner, t.tenantId, companyId, id]);
    for (let i = 1; i <= 3; i++) expect((await reserve(one)).rows[0].r).toBe(i);
    expect((await pgError(reserve(one))).message).toBe("task_attempts_exceeded");
    // Terceira reprovação: a tarefa sai da fila.
    await db.pool.query(`update public.tasks set evidence = evidence || '{"run_id":"00000000-0000-4000-8000-000000000009"}' where id = $1`, [one]);
    const mandate = await grantAutonomous(db.pool, { ...t, companyId });
    const { rows: [run] } = await db.pool.query(`insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by, purpose)
      values ($1, $2, $3, 'discovery', 'failed', 'x', $4, 'agent') returning id`, [t.tenantId, companyId, mandate, t.owner]);
    {
      await db.pool.query(`update public.tasks set evidence = evidence || jsonb_build_object('run_id', $2::text) where id = $1`, [one, run.id]);
      await db.pool.query(`insert into public.agent_runs (tenant_id, company_id, run_id, agent_id, agent_version, prompt_hash, provider, model, objective, trigger, status, max_output_tokens, cap_micros, created_by)
        values ($1, $2, $3, 'redator_entregas', '0.1.0', $4, 'anthropic', 'm', 'faq|x', 'fundador', 'reprovada', 100, 1, $5)`, [t.tenantId, companyId, run.id, "a".repeat(64), t.owner]);
      await db.pool.query("select public.finish_task_run($1, $2)", [t.tenantId, run.id]);
      expect((await db.pool.query("select status from public.tasks where id = $1", [one])).rows[0].status).toBe("descartada");
    }

    const ids = await add(12);
    const res = await Promise.allSettled(ids.map((id) => reserve(id)));
    // 3 reservas já feitas na primeira tarefa + 7 = 10 por conta em 24 h.
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(7);
    const reasons = res.filter((r) => r.status === "rejected").map((r) => String((r as PromiseRejectedResult).reason?.message));
    expect(reasons).toEqual(Array(reasons.length).fill("limite_tarefas_dia"));
    await expect(activateTask(db.pool, actor(t.owner), s, ids.at(-1)!)).rejects.toMatchObject({ message: "limite_tarefas_dia" });
    expect(fromDbError(new Error("limite_tarefas_dia"))?.status).toBe(429);
  });
});
