import { randomUUID } from "node:crypto";
import { MetaTimeoutError, type CampaignSpec, type Insights, type MetaAdsPort, type RemoteStatus } from "./types";

type Obj = { id: string; accountId: string; spec: CampaignSpec; configured: RemoteStatus["configured"]; effectiveRaw: string };

/**
 * Simulação local da Meta para testes. Permite injetar timeout após o efeito
 * (o objeto é criado, mas a resposta se perde) e falha de pausa.
 */
export class MockMetaAds implements MetaAdsPort {
  readonly transport = "mock" as const;
  readonly objects = new Map<string, Obj>();
  createCalls = 0;
  failNext: { createTimeoutAfterEffect?: boolean; pauseFails?: boolean } = {};

  async createCampaignPaused(accountId: string, spec: CampaignSpec) {
    this.createCalls++;
    const id = `mock_cmp_${randomUUID().slice(0, 8)}`;
    this.objects.set(id, { id, accountId, spec, configured: "PAUSED", effectiveRaw: "PAUSED" });
    if (this.failNext.createTimeoutAfterEffect) {
      this.failNext.createTimeoutAfterEffect = false;
      throw new MetaTimeoutError("timeout após envio");
    }
    return { campaignId: id };
  }

  async findCampaignByExternalRef(accountId: string, externalRef: string) {
    const o = [...this.objects.values()].find((x) => x.accountId === accountId && x.spec.externalRef === externalRef);
    return o ? { campaignId: o.id } : null;
  }

  async setStatus(objectId: string, status: "ACTIVE" | "PAUSED") {
    const o = this.objects.get(objectId);
    if (!o) throw new Error("objeto inexistente");
    if (status === "PAUSED" && this.failNext.pauseFails) {
      this.failNext.pauseFails = false;
      throw new Error("token revogado");
    }
    o.configured = status;
    // Configurar ACTIVE não significa veicular: a Meta passa por revisão.
    o.effectiveRaw = status === "ACTIVE" ? "IN_PROCESS" : "PAUSED";
  }

  async getStatus(objectId: string): Promise<RemoteStatus> {
    const o = this.objects.get(objectId);
    if (!o) throw new Error("objeto inexistente");
    return { objectId, configured: o.configured, effectiveRaw: o.effectiveRaw, readAt: new Date().toISOString() };
  }

  async getInsights(accountId: string, since: string, until: string): Promise<Insights> {
    void until;
    return {
      accountId, currency: "BRL", timezone: "America/Sao_Paulo", attributionSetting: null,
      fetchedAt: new Date().toISOString(),
      rows: [{ date: since, spendMinor: null, impressions: null, clicks: null }],
    };
  }
}
