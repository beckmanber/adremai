import { beforeAll, describe, expect, it } from "vitest";
import { PgControlDb } from "@/lib/control/db";
import { MockMetaAds } from "@/lib/integrations/meta/mock";
import { activateCampaign, createPausedCampaign, pauseCampaign, specHash } from "@/lib/integrations/meta/service";
import type { CampaignSpec } from "@/lib/integrations/meta/types";
import { useTestDb } from "../support/db";
import { createTenant, pgError, type Tenant } from "../support/fixtures";

// AC30/AC31/AC32 com transporte simulado. Não comprova integração real com a Meta.
describe("Meta Ads (mock)", () => {
  const db = useTestDb();
  let t: Tenant;
  let control: PgControlDb;
  const spec = (ref: string): CampaignSpec => ({
    externalRef: ref, name: `Adremai ${ref}`, objective: "OUTCOME_TRAFFIC", currency: "BRL", dailyBudgetMinor: 5000n,
  });

  beforeAll(async () => {
    t = await createTenant(db.pool, () => db.createUser());
    control = new PgControlDb(db.pool);
  });

  it("timeout após o efeito reconcilia sem duplicar (AC31)", async () => {
    const meta = new MockMetaAds();
    meta.failNext.createTimeoutAfterEffect = true;
    const ctx = { tenantId: t.tenantId, workerId: "w1" };
    const r1 = await createPausedCampaign(control, meta, ctx, "act_1", spec("c1"), "v1");
    expect(r1.reconciled).toBe(true);
    const r2 = await createPausedCampaign(control, meta, ctx, "act_1", spec("c1"), "v1");
    expect(r2.campaignId).toBe(r1.campaignId);
    expect(meta.createCalls).toBe(1);
    expect((await meta.getStatus(r1.campaignId)).configured).toBe("PAUSED");
  });

  it("ativação sem aprovação, ou aprovada para outra conta, é negada (AC30)", async () => {
    const meta = new MockMetaAds();
    const ctx = { tenantId: t.tenantId, workerId: "w1" };
    const s = spec("c2");
    const { campaignId } = await createPausedCampaign(control, meta, ctx, "act_1", s, "v1");
    const args = { accountId: "act_1", campaignId, spec: s, version: "v1", budgetMicros: 50_000_000n };
    expect((await pgError(activateCampaign(control, meta, ctx, args))).message).toBe("approval_required");

    const req = await db.pool.query(
      "select public.request_approval($1, $2, 'agent:ads', 'activate_campaign', $3, 'act_OUTRA', 'v1', 'BRL', 50000000, 'p1', '{}') as id",
      [t.tenantId, t.companyId, specHash("act_OUTRA", s)]);
    await db.pool.query("select public.decide_approval($1, $2, $3, 'approved')", [t.owner, t.tenantId, req.rows[0].id]);
    expect((await pgError(activateCampaign(control, meta, ctx, args))).message).toBe("approval_required");
    expect((await meta.getStatus(campaignId)).configured).toBe("PAUSED");
  });

  it("ativada na configuração não é reportada como veiculando", async () => {
    const meta = new MockMetaAds();
    const ctx = { tenantId: t.tenantId, workerId: "w1" };
    const s = spec("c3");
    const { campaignId } = await createPausedCampaign(control, meta, ctx, "act_1", s, "v1");
    const req = await db.pool.query(
      "select public.request_approval($1, $2, 'agent:ads', 'activate_campaign', $3, 'act_1', 'v1', 'BRL', 50000000, 'p1', '{}') as id",
      [t.tenantId, t.companyId, specHash("act_1", s)]);
    await db.pool.query("select public.decide_approval($1, $2, $3, 'approved')", [t.owner, t.tenantId, req.rows[0].id]);
    const r = await activateCampaign(control, meta, ctx, { accountId: "act_1", campaignId, spec: s, version: "v1", budgetMicros: 50_000_000n });
    expect(r).toEqual({ configured: "ACTIVE", effectiveRaw: "IN_PROCESS", delivering: false });
  });

  it("pausa sem confirmação remota é informada como não concluída", async () => {
    const meta = new MockMetaAds();
    const { campaignId } = await meta.createCampaignPaused("act_1", spec("c4"));
    await meta.setStatus(campaignId, "ACTIVE");
    meta.failNext.pauseFails = true;
    const r = await pauseCampaign(meta, campaignId);
    expect(r.paused).toBe(false);
    expect(r).toHaveProperty("message", expect.stringContaining("Gerenciador de Anúncios"));
    expect((await pauseCampaign(meta, campaignId)).paused).toBe(true);
  });

  it("métrica ausente permanece nula (AC32)", async () => {
    const ins = await new MockMetaAds().getInsights("act_1", "2026-10-01", "2026-10-07");
    expect(ins.rows[0].spendMinor).toBeNull();
    expect(ins).toMatchObject({ currency: "BRL", timezone: "America/Sao_Paulo" });
  });
});
