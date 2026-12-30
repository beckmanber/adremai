// Porta do módulo Meta Ads (§4.6, §9.1). O transporte real (MCP oficial
// mcp.facebook.com/ads ou Marketing API direta) será escolhido em M6; ver
// docs/spikes/meta-ads.md. Esta porta separa estado configurado de efetivo e
// nunca recebe tokens do modelo: credenciais ficam no adaptador do servidor.

export type ConfiguredStatus = "ACTIVE" | "PAUSED" | "ARCHIVED" | "DELETED";

export type RemoteStatus = {
  objectId: string;
  configured: ConfiguredStatus;
  /** Status efetivo bruto retornado pela Meta (ex.: IN_PROCESS, WITH_ISSUES, DISAPPROVED). */
  effectiveRaw: string;
  readAt: string;
};

export type CampaignSpec = {
  /** Referência externa estável para reconciliação após timeout. */
  externalRef: string;
  name: string;
  objective: string;
  currency: string;
  /** Orçamento na unidade mínima exigida pelo endpoint, já convertida e validada. */
  dailyBudgetMinor: bigint;
};

export type InsightRow = {
  date: string;
  /** null = dado ausente/indisponível; nunca converter em zero (AC32). */
  spendMinor: bigint | null;
  impressions: number | null;
  clicks: number | null;
};

export type Insights = {
  accountId: string;
  currency: string;
  timezone: string;
  attributionSetting: string | null;
  fetchedAt: string;
  rows: InsightRow[];
};

export interface MetaAdsPort {
  readonly transport: "mock" | "mcp" | "marketing_api";
  createCampaignPaused(accountId: string, spec: CampaignSpec): Promise<{ campaignId: string }>;
  findCampaignByExternalRef(accountId: string, externalRef: string): Promise<{ campaignId: string } | null>;
  setStatus(objectId: string, status: "ACTIVE" | "PAUSED"): Promise<void>;
  getStatus(objectId: string): Promise<RemoteStatus>;
  getInsights(accountId: string, since: string, until: string): Promise<Insights>;
}

export class MetaTimeoutError extends Error {}
