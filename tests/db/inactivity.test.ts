import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SimulatedHosting } from "@/lib/build/deploy";
import { SimulatedMailer, type Email, type Mailer, type SendResult } from "@/lib/email/send";
import { processInactivity } from "@/lib/sites/inactivity";
import { useTestDb } from "../support/db";
import { createTenant, one, pgError, type Tenant } from "../support/fixtures";

// Site gratuito sem uso (fundador, 20/11/2026; migração 041): aviso aos 6 dias, desativação 3 dias depois,
// cancelado se a pessoa voltar. Envio e hospedagem simulados; o modo real exige provedor real.
describe("site gratuito sem uso", () => {
  const db = useTestDb();
  const opts = (mailer: Mailer) => ({ mailer, appOrigin: "https://app.adremai.test", allowSimulated: true, hosting: new SimulatedHosting() });

  async function withSite(name: string, opts: { idleDays?: number; simulated?: boolean } = {}): Promise<Tenant> {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    const c = await db.pool.connect();
    try {
      await c.query("set session_replication_role = replica"); // semeia a implantação sem montar o build inteiro
      await c.query(`insert into public.deployments (tenant_id, company_id, release_id, kind, target, status, idempotency_key, simulated, approval_id, requested_by, url, remote_id)
        values ($1, $2, gen_random_uuid(), 'publicacao', 'producao', 'publicado', $3, $4, gen_random_uuid(), $5, 'https://x.invalid/', 'r1')`,
        [t.tenantId, t.companyId, randomUUID(), opts.simulated ?? true, t.owner]);
    } finally {
      await c.query("set session_replication_role = origin");
      c.release();
    }
    await idle(t, opts.idleDays ?? 7);
    return t;
  }
  async function idle(t: Tenant, days: number) {
    await db.pool.query("update auth.users set created_at = now() - make_interval(days => $2), last_sign_in_at = null where id = $1", [t.owner, days]);
    await db.pool.query(`insert into app_private.user_activity (user_id, last_seen_at) values ($1, now() - make_interval(days => $2))
      on conflict (user_id) do update set last_seen_at = excluded.last_seen_at`, [t.owner, days]);
  }
  const notice = (t: Tenant) => db.pool.query("select * from app_private.inactivity_notices where user_id = $1 order by created_at desc limit 1", [t.owner]).then((r) => r.rows[0]);
  const site = (t: Tenant) => one<{ status: string; retired_reason: string | null }>(db.pool, "select status, retired_reason from public.deployments where company_id = $1", [t.companyId]);
  const expire = (t: Tenant) => db.pool.query(
    "update app_private.inactivity_notices set sent_at = now() - interval '3 days 1 minute', deactivate_after = now() - interval '1 minute' where user_id = $1 and status = 'enviado'", [t.owner]);

  it("6 dias sem uso: um aviso só, com o nome escapado; quem usa, site simulado e workspace compartilhado ficam de fora", async () => {
    const t = await withSite("Inativa");
    await db.pool.query("update public.companies set working_name = $2 where id = $1", [t.companyId, "Loja <b>&</b>"]);
    const ativa = await withSite("Ativa", { idleDays: 2 });
    const compartilhada = await withSite("Compartilhada");
    const outro = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [compartilhada.tenantId, outro]);

    const realOnly = await db.pool.query("select user_id from public.inactivity_notices_due(interval '6 days', 500, false)");
    expect(realOnly.rows.map((r) => r.user_id)).not.toContain(t.owner); // publicação simulada não conta em produção

    const mailer = new SimulatedMailer();
    await processInactivity(db.pool, opts(mailer));
    const mine = mailer.sent.filter((e) => [t, ativa, compartilhada].some((x) => e.to === `${x.owner}@test.local`));
    expect(mine.map((e) => e.to)).toEqual([`${t.owner}@test.local`]);
    expect(mine[0].subject).toBe("O site de Loja <b>&</b> sai do ar em 3 dias");
    expect(mine[0].html).toContain("Loja &lt;b&gt;&amp;&lt;/b&gt;");
    expect(mine[0].html).not.toContain("<b>&</b>");
    expect(mine[0].text).toContain("https://app.adremai.test/entrar");
    expect(await notice(t)).toMatchObject({ status: "enviado", simulated: true });

    await processInactivity(db.pool, opts(mailer));
    expect(mailer.sent.filter((e) => e.to === `${t.owner}@test.local`)).toHaveLength(1);
  });

  it("voltar a usar cancela o aviso e o site continua no ar", async () => {
    const t = await withSite("Volta");
    await processInactivity(db.pool, opts(new SimulatedMailer()));
    expect((await notice(t)).status).toBe("enviado");
    await db.pool.query("select public.touch_user_activity($1)", [t.owner]);
    expect((await notice(t)).status).toBe("cancelado");
    await expire(t);
    await processInactivity(db.pool, opts(new SimulatedMailer()));
    expect((await site(t)).status).toBe("publicado");
  });

  it("3 dias depois do aviso sem volta: o site sai do ar pelo sistema, com motivo e auditoria", async () => {
    const t = await withSite("Some");
    await processInactivity(db.pool, opts(new SimulatedMailer()));
    await processInactivity(db.pool, opts(new SimulatedMailer()));
    expect((await site(t)).status).toBe("publicado"); // prazo ainda correndo
    await expire(t);
    await processInactivity(db.pool, opts(new SimulatedMailer()));
    expect(await site(t)).toEqual({ status: "retirado", retired_reason: "inatividade" });
    expect((await notice(t)).status).toBe("desativado");
    const audit = await db.pool.query("select actor, outcome, detail->>'reason' reason from public.audit_events where tenant_id = $1 and action = 'deployment.unpublish' order by id", [t.tenantId]);
    expect(audit.rows).toEqual([{ actor: "sistema", outcome: "requested", reason: "inatividade" }, { actor: "sistema", outcome: "ok", reason: "inatividade" }]);
  });

  it("sem provedor real nada acontece; aviso simulado nunca desativa em produção", async () => {
    const t = await withSite("SemProvedor");
    const mailer = new SimulatedMailer();
    expect(await processInactivity(db.pool, { mailer, appOrigin: "https://app.adremai.test" })).toEqual({ avisos: 0, avisosFalhos: 0, desativados: 0, erros: 0 });
    expect(await notice(t)).toBeUndefined();
    await processInactivity(db.pool, opts(mailer)); // aviso simulado (só teste)
    await expire(t);
    const due = await db.pool.query("select notice_id from public.inactivity_deactivations_due(200, false) where user_id = $1", [t.owner]);
    expect(due.rows).toEqual([]);
  });

  it("envio sem resposta fica pendente e repete com a mesma chave; recusa do provedor encerra o aviso sem prazo", async () => {
    const t = await withSite("Rede");
    const keys: string[] = [];
    let outcome: SendResult = { ok: false, simulated: true, error: "timeout", unknown: true };
    const flaky: Mailer = { simulated: true, send: async (e: Email) => { if (e.to === `${t.owner}@test.local`) keys.push(e.idempotencyKey); return e.to === `${t.owner}@test.local` ? outcome : { ok: true, simulated: true, id: "x" }; } };
    await processInactivity(db.pool, opts(flaky));
    expect((await notice(t)).status).toBe("enviando");
    outcome = { ok: true, simulated: true, id: "abc" };
    await processInactivity(db.pool, opts(flaky));
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    expect(await notice(t)).toMatchObject({ status: "enviado", provider_id: "abc" });

    const u = await withSite("Recusa");
    const refusing: Mailer = { simulated: true, send: async (e) => (e.to === `${u.owner}@test.local` ? { ok: false, simulated: true, error: "resend_422" } : { ok: true, simulated: true, id: "y" }) };
    await processInactivity(db.pool, opts(refusing));
    expect(await notice(u)).toMatchObject({ status: "falhou", deactivate_after: null });
  });

  it("funções só para o servidor; motivo da retirada pelo sistema é lista fechada; exclusão de conta apaga o último uso", async () => {
    const t = await withSite("Fronteira");
    for (const sql of ["select public.touch_user_activity($1)", "select * from public.inactivity_notices_due(interval '1 day', 1)"]) {
      const args = sql.includes("$1") ? [t.owner] : [];
      expect((await pgError(db.asUser(t.owner, (c) => c.query(sql, args)))).code).toBe("42501");
    }
    expect((await pgError(db.asUser(t.owner, (c) => c.query("select * from app_private.user_activity")))).code).toBe("42501");
    expect((await pgError(db.pool.query("select public.begin_unpublish_by_system($1, $2, 'titular')", [t.tenantId, t.companyId]))).message).toBe("invalid_reason");

    await db.pool.query("update public.deployments set status = 'retirado' where company_id = $1", [t.companyId]);
    await db.pool.query("select public.request_account_erasure($1)", [t.owner]);
    // Pedido de exclusão: token ainda válido não grava mais nada.
    await db.pool.query("delete from app_private.user_activity where user_id = $1", [t.owner]);
    await db.pool.query("select public.touch_user_activity($1)", [t.owner]);
    expect((await db.pool.query("select 1 from app_private.user_activity where user_id = $1", [t.owner])).rowCount).toBe(0);
    await db.pool.query("insert into app_private.user_activity values ($1, now())", [t.owner]);
    await db.pool.query("select public.purge_erased_account($1)", [t.owner]);
    expect((await db.pool.query("select 1 from app_private.user_activity where user_id = $1", [t.owner])).rowCount).toBe(0);
  });
});
