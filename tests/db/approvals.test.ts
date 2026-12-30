import { beforeAll, describe, expect, it } from "vitest";
import { useTestDb } from "../support/db";
import { createTenant, fakeSha1, one, pgError, sha256, type Tenant } from "../support/fixtures";

// AC09 — sem aprovação, ou com versão alterada, o deploy público fica bloqueado.
describe("AC09 aprovações vinculadas à versão", () => {
  const db = useTestDb();
  let t: Tenant;

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
  });

  const newRelease = async (commit = fakeSha1(), artifact = sha256(commit)) =>
    (await one<{ id: string; commit_sha: string; artifact_hash: string }>(db.pool,
      "insert into public.releases (tenant_id, company_id, commit_sha, artifact_hash, target) values ($1, $2, $3, $4, 'vercel:prod') returning *",
      [t.tenantId, t.companyId, commit, artifact]));
  const requestFor = async (rel: { commit_sha: string; artifact_hash: string }, ttl = 86400) =>
    (await one<{ id: string }>(db.pool,
      "select public.request_approval($1, $2, 'agent:launch', 'publish_release', $3, 'vercel:prod', $4, null, null, 'policy-1', '{}', $5) as id",
      [t.tenantId, t.companyId, rel.artifact_hash, rel.commit_sha, ttl])).id;
  const decide = (id: string, decision = "approved", actor = t.owner) =>
    db.pool.query("select public.decide_approval($1, $2, $3, $4)", [actor, t.tenantId, id, decision]);
  const authorize = (releaseId: string) => db.pool.query("select public.authorize_release($1, $2, 'deployer')", [t.tenantId, releaseId]);

  it("release sem aprovação é bloqueado", async () => {
    const rel = await newRelease();
    expect((await pgError(authorize(rel.id))).message).toBe("approval_required");
    await requestFor(rel);
    expect((await pgError(authorize(rel.id))).message).toBe("approval_required");
  });

  it("aprovação do commit A não vale para o commit B", async () => {
    const relA = await newRelease();
    await decide(await requestFor(relA));
    const relB = await newRelease();
    expect((await pgError(authorize(relB.id))).message).toBe("approval_required");
    await expect(authorize(relA.id)).resolves.toBeTruthy();
  });

  it("mesmo payload com commit diferente exige nova aprovação", async () => {
    const artifact = sha256("mesmo-artefato");
    const relA = await newRelease(fakeSha1(), artifact);
    await decide(await requestFor(relA));
    const relB = await newRelease(fakeSha1(), artifact);
    expect((await pgError(authorize(relB.id))).message).toBe("approval_required");
  });

  it("aprovação é consumida uma única vez", async () => {
    const commit = fakeSha1();
    const rel1 = await newRelease(commit);
    await decide(await requestFor(rel1));
    await authorize(rel1.id);
    const rel2 = await newRelease(commit);
    expect((await pgError(authorize(rel2.id))).message).toBe("approval_required");
  });

  it("consumo concorrente: apenas um vence", async () => {
    const commit = fakeSha1();
    const rels = await Promise.all(Array.from({ length: 8 }, () => newRelease(commit)));
    await decide(await requestFor(rels[0]));
    const results = await Promise.allSettled(rels.map((r) => authorize(r.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("aprovação expirada ou rejeitada não autoriza", async () => {
    const rel = await newRelease();
    const id = await requestFor(rel);
    await decide(id, "rejected");
    expect((await pgError(authorize(rel.id))).message).toBe("approval_required");

    const rel2 = await newRelease();
    const id2 = await requestFor(rel2);
    await decide(id2);
    await db.pool.query("update public.approvals set expires_at = now() - interval '1 second' where id = $1", [id2]);
    expect((await pgError(authorize(rel2.id))).message).toBe("approval_required");
  });

  it("somente owner decide; agente não se autoaprova", async () => {
    const rel = await newRelease();
    const id = await requestFor(rel);
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships values ($1, $2, 'member')", [t.tenantId, member]);
    expect((await pgError(decide(id, "approved", member))).message).toBe("forbidden");
    const outsider = await db.createUser();
    expect((await pgError(decide(id, "approved", outsider))).message).toBe("forbidden");
  });

  it("teto monetário da aprovação é respeitado", async () => {
    const id = (await one<{ id: string }>(db.pool,
      "select public.request_approval($1, $2, 'agent:ads', 'activate_campaign', $3, 'act_1', 'v1', 'BRL', 50000000, 'policy-1', '{}') as id",
      [t.tenantId, t.companyId, sha256("campanha")])).id;
    await decide(id);
    const consume = (currency: string, amount: number) => db.pool.query(
      "select public.consume_approval($1, 'activate_campaign', $2, 'act_1', 'v1', $3, $4, 'ads')",
      [t.tenantId, sha256("campanha"), currency, amount]);
    expect((await pgError(consume("BRL", 50_000_001))).message).toBe("approval_required");
    expect((await pgError(consume("USD", 1))).message).toBe("approval_required");
    await expect(consume("BRL", 50_000_000)).resolves.toBeTruthy();
  });
});
