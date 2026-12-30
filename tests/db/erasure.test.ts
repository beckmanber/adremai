import { randomUUID } from "node:crypto";
import type pg from "pg";
import { describe, expect, it } from "vitest";
import { listCompanies } from "@/lib/app/state";
import { drivePipeline } from "@/lib/pipeline/driver";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { isErased, processErasure, processPendingErasures, requestErasure } from "@/lib/privacy/erasure";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, pgError, setBudget, startRun, type Tenant } from "../support/fixtures";

// R16 (exclusão de conta) e R17 (registros de acesso), ADR 0027.
describe("R16: exclusão de conta", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });

  /** Tabelas com tenant_id que a exclusão precisa esvaziar (todas, menos os registros que ficam de propósito). */
  const KEPT = new Set(["usage_ledger", "reservations", "audit_events"]);
  async function tenantTables(pool: pg.Pool) {
    const { rows } = await pool.query<{ t: string }>(`select table_name t from information_schema.columns
      where table_schema = 'public' and column_name = 'tenant_id' and table_name in
        (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')`);
    return rows.map((r) => r.t).filter((t) => !KEPT.has(t));
  }
  async function leftovers(pool: pg.Pool, tenantId: string) {
    const out: Record<string, number> = {};
    for (const t of await tenantTables(pool)) {
      const { rows: [r] } = await pool.query(`select count(*)::int n from public.${t} where tenant_id = $1`, [tenantId]);
      if (r.n) out[t] = r.n;
    }
    const { rows: [w] } = await pool.query("select count(*)::int n from public.workspaces where id = $1", [tenantId]);
    if (w.n) out.workspaces = w.n;
    return out;
  }

  /** Conta com dados de verdade: conversa, fluxo simulado (mensagens, execuções, eventos, entregas), reserva aberta, tweet. */
  async function populated(name: string): Promise<Tenant & { runId: string }> {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate", "decision.delegate"] });
    await drivePipeline(db.pool, t, { workerId: `w-${randomUUID()}` });
    await setBudget(db.pool, t, 1_000_000_000, 5_000_000);
    const mandate = await grantAutonomous(db.pool, t, { tools: ["model.generate"] });
    const runId = await startRun(db.pool, t, mandate, "research", "w-res");
    const res = (await db.pool.query("select public.reserve_budget($1, $2, 'w-res', $3, 'model', 'anthropic', 'v1', 'USD', 1000) r",
      [t.tenantId, runId, `k-${randomUUID()}`])).rows[0].r;
    expect(res.status).toBe("reserved");
    await db.pool.query(`insert into app_private.social_posts (automation, status, idempotency_key, text, text_sha256, data, x_post_id, published_at)
      values ('tweets_negocios', 'publicado', $1, 'Conheça a empresa', $2, $3, $4, now())`,
      [`negocio:${randomUUID()}:x`, randomUUID(), JSON.stringify({ tenant_id: t.tenantId, company_id: t.companyId }), String(Date.now())]);
    await db.pool.query("insert into public.legal_acceptances (user_id, document, version, context) values ($1, 'termos', '1.0', 'inicio_empresa')", [t.owner]);
    await db.pool.query("insert into public.user_profiles (user_id, full_name) values ($1, 'Fulana de Tal')", [t.owner]);
    return { ...t, runId };
  }

  it("pedido corta o acesso na hora; expurgo espera a execução em andamento e apaga o workspace inteiro", async () => {
    const t = await populated("Excluir");
    const other = await populated("Outra");
    const otherBefore = await leftovers(db.pool, other.tenantId);
    const { rows: [plat0] } = await db.pool.query("select reserved_micros from public.budget_accounts where scope = 'platform' and currency = 'USD'");
    const ledgerBefore = (await db.pool.query("select count(*)::int n from public.usage_ledger where tenant_id = $1", [t.tenantId])).rows[0].n;
    expect(ledgerBefore).toBeGreaterThan(0);
    expect((await db.pool.query("select count(*)::int n from public.messages where tenant_id = $1", [t.tenantId])).rows[0].n).toBeGreaterThan(0);

    const req = (await db.pool.query("select public.request_account_erasure($1) r", [t.owner])).rows[0].r;
    expect(req).toEqual({ replayed: false, workspaces: 1 });
    expect((await db.pool.query("select public.request_account_erasure($1) r", [t.owner])).rows[0].r).toMatchObject({ replayed: true });
    expect((await db.pool.query("select public.is_account_erased($1) e", [t.owner])).rows[0].e).toBe(true);
    // Sem membership: nada mais é visível nem acionável pela conta.
    expect(await listCompanies(db.pool, actor(t.owner))).toEqual([]);
    expect((await pgError(db.pool.query("select public.create_company($1, $2, 'Nova', 'sem_ideia', 'dado')", [t.owner, t.tenantId]))).message).toBe("forbidden");
    expect((await db.pool.query("select active from public.kill_switches where tenant_id = $1", [t.tenantId])).rows).toEqual([{ active: true }]);

    // Execução com lease válido: aguarda (nunca apaga trabalho em voo).
    expect((await db.pool.query("select public.purge_erased_account($1) r", [t.owner])).rows[0].r).toBe("aguardando");
    await db.pool.query("update public.runs set lease_expires_at = now() - interval '1 second' where id = $1", [t.runId]);
    expect((await db.pool.query("select public.purge_erased_account($1) r", [t.owner])).rows[0].r).toBe("ok");
    expect((await db.pool.query("select public.purge_erased_account($1) r", [t.owner])).rows[0].r).toBe("ok");

    expect(await leftovers(db.pool, t.tenantId)).toEqual({});
    // Ficam: custos (com a liquidação da reserva aberta), reservas sem a execução, auditoria e aceites.
    const ledger = (await db.pool.query("select kind from public.usage_ledger where tenant_id = $1", [t.tenantId])).rows.map((r) => r.kind);
    expect(ledger.length).toBe(ledgerBefore + 1);
    expect(ledger).toContain("settle");
    expect((await db.pool.query("select status, run_id from public.reservations where tenant_id = $1", [t.tenantId])).rows)
      .toEqual([{ status: "settled", run_id: null }]);
    expect((await db.pool.query("select count(*)::int n from public.audit_events where tenant_id = $1", [t.tenantId])).rows[0].n).toBeGreaterThan(0);
    expect((await db.pool.query("select count(*)::int n from public.legal_acceptances where user_id = $1", [t.owner])).rows[0].n).toBe(1);
    // A conta da plataforma não fica com reserva presa.
    const { rows: [plat1] } = await db.pool.query("select reserved_micros from public.budget_accounts where scope = 'platform' and currency = 'USD'");
    expect(BigInt(plat1.reserved_micros)).toBe(BigInt(plat0.reserved_micros) - 1000n);
    // Outra conta intacta.
    expect(await leftovers(db.pool, other.tenantId)).toEqual(otherBefore);

    // Tweet: o texto sai já; o post no X fica para o worker, e só então a etapa fecha.
    const { rows: posts } = await db.pool.query("select text, data from app_private.social_posts where data ->> 'tenant_id' = $1", [t.tenantId]);
    expect(posts).toEqual([{ text: null, data: { tenant_id: t.tenantId, apagar_no_x: true } }]);
    const pending = (await db.pool.query("select * from public.erasure_pending_tweets($1)", [t.owner])).rows;
    expect(pending).toHaveLength(1);
    expect((await pgError(db.pool.query("select public.mark_erasure_step($1, 'tweets')", [t.owner]))).message).toBe("erasure_tweets_pending");
    await db.pool.query("select public.mark_erasure_tweet_deleted($1)", [pending[0].post_id]);
    expect((await db.pool.query("select * from public.erasure_pending_tweets($1)", [t.owner])).rows).toEqual([]);
    expect((await db.pool.query("select public.mark_erasure_step($1, 'tweets') r", [t.owner])).rows[0].r).toEqual({ completed: false });
    expect((await db.pool.query("select * from public.erasure_pending_tweets($1)", [other.owner])).rows).toEqual([]);

    // Login: sem nada apontando para o usuário, o registro de autenticação sai (perfil em cascata).
    await db.pool.query("delete from auth.users where id = $1", [t.owner]);
    expect((await db.pool.query("select count(*)::int n from public.user_profiles where user_id = $1", [t.owner])).rows[0].n).toBe(0);
    expect((await db.pool.query("select public.mark_erasure_step($1, 'auth') r", [t.owner])).rows[0].r).toEqual({ completed: true });
    expect((await db.pool.query("select * from public.pending_account_erasures()")).rows.some((r) => r.user_id === t.owner)).toBe(false);
  });

  it("append-only continua valendo: nem a marca de expurgo libera remoção direta, e custos/auditoria nunca saem", async () => {
    const t = await populated("Trava");
    const c = await db.pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('adremai.erasure', 'on', true)");
      expect((await pgError(c.query("delete from public.messages where tenant_id = $1", [t.tenantId]))).message).toMatch(/append_only/);
      await c.query("rollback");
      await c.query("begin");
      await c.query("select set_config('adremai.erasure', 'on', true)");
      expect((await pgError(c.query("delete from public.usage_ledger where tenant_id = $1", [t.tenantId]))).message).toMatch(/append_only/);
      await c.query("rollback");
      await c.query("begin");
      await c.query("select set_config('adremai.erasure', 'on', true)");
      expect((await pgError(c.query("delete from public.audit_events where tenant_id = $1", [t.tenantId]))).message).toMatch(/append_only/);
      await c.query("rollback");
    } finally {
      c.release();
    }
    // Sem pedido de exclusão, apagar o workspace ou a conversa continua barrado (registros financeiros e append-only).
    expect((await pgError(db.pool.query("delete from public.workspaces where id = $1", [t.tenantId]))).message).toMatch(/foreign key|append_only/);
    expect((await pgError(db.pool.query("delete from public.conversation_threads where tenant_id = $1", [t.tenantId]))).message).toMatch(/append_only/);
    expect((await pgError(db.pool.query("select public.purge_erased_account($1)", [t.owner]))).message).toBe("erasure_not_found");
  });

  it("recusa o que ainda não tem caminho seguro: operador, workspace compartilhado e etapa fora de ordem", async () => {
    const op = await createTenant(db.pool, () => db.createUser(), "Operador");
    await db.pool.query("insert into app_private.platform_operators (user_id) values ($1)", [op.owner]);
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [op.owner]))).message).toBe("erasure_operator");

    const shared = await createTenant(db.pool, () => db.createUser(), "Compartilhado");
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [shared.tenantId, member]);
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [shared.owner]))).message).toBe("erasure_shared_workspace");
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [member]))).message).toBe("erasure_shared_workspace");
    // Nada mudou com a recusa.
    expect((await db.pool.query("select count(*)::int n from public.memberships where tenant_id = $1", [shared.tenantId])).rows[0].n).toBe(2);
    expect((await db.pool.query("select public.is_account_erased($1) e", [shared.owner])).rows[0].e).toBe(false);

    const t = await createTenant(db.pool, () => db.createUser(), "Ordem");
    await db.pool.query("select public.request_account_erasure($1)", [t.owner]);
    expect((await pgError(db.pool.query("select public.mark_erasure_step($1, 'auth')", [t.owner]))).message).toBe("erasure_db_first");
    expect((await pgError(db.pool.query("select public.mark_erasure_step($1, 'outra')", [t.owner]))).message).toBe("invalid_step");
  });

  it("site publicado de verdade, ou ainda saindo do ar, bloqueia a exclusão (tire do ar antes)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Publicado");
    const c = await db.pool.connect();
    try {
      await c.query("set session_replication_role = replica"); // só para semear sem montar release inteira
      await c.query(`insert into public.deployments (tenant_id, company_id, release_id, kind, target, status, idempotency_key, simulated, approval_id, requested_by)
        values ($1, $2, gen_random_uuid(), 'publicacao', 'producao', 'publicado', $3, false, gen_random_uuid(), $4)`, [t.tenantId, t.companyId, randomUUID(), t.owner]);
    } finally {
      await c.query("set session_replication_role = origin");
      c.release();
    }
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [t.owner]))).message).toBe("erasure_published_site");
    // Retirada sem confirmação do destino: o site ainda pode estar no ar.
    await db.pool.query("update public.deployments set status = 'retirando' where company_id = $1", [t.companyId]);
    expect((await pgError(db.pool.query("select public.request_account_erasure($1)", [t.owner]))).message).toBe("erasure_published_site");
    await db.pool.query("update public.deployments set status = 'retirado' where company_id = $1", [t.companyId]);
    await db.pool.query("select public.request_account_erasure($1)", [t.owner]);
  });

  it("processErasure: confirmação pelo e-mail, expurgo, login e tweets; falha no X fica registrada e o próximo ciclo conclui", async () => {
    const t = await populated("Processo");
    const email = (await db.pool.query("select email from auth.users where id = $1", [t.owner])).rows[0].email as string;
    await expect(requestErasure(db.pool, { userId: t.owner, email }, "outro@exemplo.com")).rejects.toMatchObject({ code: "confirmacao_invalida" });
    await expect(requestErasure(db.pool, { userId: t.owner, email: null }, "")).rejects.toMatchObject({ code: "confirmacao_invalida" });
    expect(await isErased(db.pool, t.owner)).toBe(false);
    expect(await requestErasure(db.pool, { userId: t.owner, email }, `  ${email.toUpperCase()} `)).toEqual({ replayed: false, workspaces: 1 });
    expect(await isErased(db.pool, t.owner)).toBe(true);
    await db.pool.query("update public.runs set lease_expires_at = now() - interval '1 second' where tenant_id = $1", [t.tenantId]);

    const auth = { deleted: [] as string[], async deleteUser(id: string) {
      await db.pool.query("delete from auth.users where id = $1", [id]);
      this.deleted.push(id);
      return "apagado" as const;
    } };
    const posts: string[] = [];
    let failX = true;
    const x = { async deletePost(id: string) {
      if (failX) throw new Error("503 Service Unavailable");
      posts.push(id);
      return "apagado" as const;
    } };

    // Sem chave do X (app web): banco e login andam; a etapa do X fica para o worker.
    expect(await processErasure(db.pool, t.owner, { auth })).toEqual({ userId: t.owner, status: "em_andamento" });
    expect(auth.deleted).toEqual([t.owner]);
    // Worker com o X fora do ar: erro registrado, nada marcado como apagado.
    const failed = await processErasure(db.pool, t.owner, { auth, x });
    expect(failed).toMatchObject({ status: "em_andamento", error: expect.stringMatching(/503/) });
    expect((await db.pool.query("select last_error from app_private.account_erasures where user_id = $1", [t.owner])).rows[0].last_error).toMatch(/503/);
    expect((await db.pool.query("select * from public.erasure_pending_tweets($1)", [t.owner])).rows).toHaveLength(1);
    // Próximo ciclo: conclui; e o login não é apagado de novo.
    failX = false;
    // (O banco do arquivo tem pedidos de outros testes: filtra o deste.)
    const done = (await processPendingErasures(db.pool, { auth, x })).find((r) => r.userId === t.owner);
    expect(done).toMatchObject({ userId: t.owner, status: "concluida", overdueDays: 0 });
    expect(posts).toHaveLength(1);
    expect(auth.deleted.filter((id) => id === t.owner)).toHaveLength(1);
    expect((await db.pool.query("select completed_at is not null c from app_private.account_erasures where user_id = $1", [t.owner])).rows[0].c).toBe(true);
    expect((await processPendingErasures(db.pool, { auth, x })).some((r) => r.userId === t.owner)).toBe(false);
  });

  it("conta sem workspace: pedido registrado e expurgo imediato", async () => {
    const u = await db.createUser();
    expect((await db.pool.query("select public.request_account_erasure($1) r", [u])).rows[0].r).toEqual({ replayed: false, workspaces: 0 });
    expect((await db.pool.query("select public.purge_erased_account($1) r", [u])).rows[0].r).toBe("ok");
  });
});

describe("R17: registros de acesso", () => {
  const db = useTestDb();
  const rows = async (u: string) => (await db.pool.query("select host(ip) ip, port from app_private.access_logs where user_id = $1 order by id", [u])).rows;

  it("um registro por usuário, IP, porta e minuto; IP inválido é ignorado", async () => {
    const u = randomUUID();
    await db.pool.query("select public.record_access($1, '203.0.113.7', null)", [u]);
    await db.pool.query("select public.record_access($1, '203.0.113.7', null)", [u]);
    await db.pool.query("select public.record_access($1, '203.0.113.7', 51234)", [u]);
    await db.pool.query("select public.record_access($1, '2001:db8::1', 70000)", [u]);
    await db.pool.query("select public.record_access($1, 'não é ip', null)", [u]);
    expect(await rows(u)).toEqual([
      { ip: "203.0.113.7", port: null }, { ip: "203.0.113.7", port: 51234 }, { ip: "2001:db8::1", port: null },
    ]);
  });

  it("guarda 6 meses: o expurgo só apaga o que passou do prazo", async () => {
    const u = randomUUID();
    await db.pool.query(`insert into app_private.access_logs (user_id, ip, minute) values
      ($1, '198.51.100.1', now() - interval '6 months 2 days'), ($1, '198.51.100.2', now() - interval '6 months' + interval '1 day'),
      ($1, '198.51.100.3', now())`, [u]);
    expect((await db.pool.query("select public.purge_access_logs() n")).rows[0].n).toBe(1);
    expect((await rows(u)).map((r) => r.ip)).toEqual(["198.51.100.2", "198.51.100.3"]);
  });

  it("a exclusão da conta não apaga os registros de acesso (guarda obrigatória)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Guarda");
    await db.pool.query("select public.record_access($1, '192.0.2.10', 443)", [t.owner]);
    await db.pool.query("select public.request_account_erasure($1)", [t.owner]);
    await db.pool.query("select public.purge_erased_account($1)", [t.owner]);
    await db.pool.query("delete from auth.users where id = $1", [t.owner]);
    expect(await rows(t.owner)).toEqual([{ ip: "192.0.2.10", port: 443 }]);
  });

  it("usuário logado não lê nem grava registros de acesso", async () => {
    const u = await db.createUser();
    await db.pool.query("select public.record_access($1, '192.0.2.20', null)", [u]);
    expect((await pgError(db.asUser(u, (c) => c.query("select * from app_private.access_logs")))).message).toMatch(/permission denied/);
    expect((await pgError(db.asUser(u, (c) => c.query("select public.record_access($1, '192.0.2.21', null)", [u])))).message).toMatch(/permission denied/);
  });
});
