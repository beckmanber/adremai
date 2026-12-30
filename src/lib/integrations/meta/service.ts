import { createHash } from "node:crypto";
import type { ControlDb } from "../../control/db";
import { MetaTimeoutError, type CampaignSpec, type MetaAdsPort } from "./types";

export const specHash = (accountId: string, spec: CampaignSpec) =>
  createHash("sha256").update(JSON.stringify({ accountId, ...spec, dailyBudgetMinor: spec.dailyBudgetMinor.toString() })).digest("hex");

export type Ctx = { tenantId: string; workerId: string };

/**
 * Cria a campanha PAUSADA uma única vez por chave de negócio. Timeout após o
 * envio leva a reconciliação pela referência externa, não a novo POST (AC31).
 */
export async function createPausedCampaign(db: ControlDb, meta: MetaAdsPort, ctx: Ctx, accountId: string, spec: CampaignSpec, version: string) {
  const key = `${ctx.tenantId}:meta:create_paused:${accountId}:${spec.externalRef}:${version}`;
  const begin = await db.rpc<{ decision: string; remote_id?: string }>("begin_external_effect", [ctx.tenantId, key, "meta.create_paused", ctx.workerId, 120]);
  if (begin.decision === "already_done") return { campaignId: begin.remote_id!, reconciled: false };
  if (begin.decision === "busy") throw new Error("efeito em andamento por outro worker");
  if (begin.decision === "failed") throw new Error("criação anterior falhou; exige nova decisão");

  if (begin.decision === "reconcile") {
    const found = await meta.findCampaignByExternalRef(accountId, spec.externalRef);
    if (!found) {
      await db.rpc("complete_external_effect", [ctx.tenantId, key, "effect_unknown", null, { note: "não encontrado na reconciliação" }]);
      throw new Error("estado desconhecido: resolução operacional necessária");
    }
    await db.rpc("complete_external_effect", [ctx.tenantId, key, "succeeded", found.campaignId, { reconciled: true }]);
    return { campaignId: found.campaignId, reconciled: true };
  }

  try {
    const { campaignId } = await meta.createCampaignPaused(accountId, spec);
    await db.rpc("complete_external_effect", [ctx.tenantId, key, "succeeded", campaignId, {}]);
    return { campaignId, reconciled: false };
  } catch (e) {
    if (e instanceof MetaTimeoutError) {
      const found = await meta.findCampaignByExternalRef(accountId, spec.externalRef);
      await db.rpc("complete_external_effect", [ctx.tenantId, key, found ? "succeeded" : "effect_unknown", found?.campaignId ?? null, { timeout: true }]);
      if (found) return { campaignId: found.campaignId, reconciled: true };
      throw new Error("estado desconhecido após timeout");
    }
    await db.rpc("complete_external_effect", [ctx.tenantId, key, "failed", null, { error: String(e) }]);
    throw e;
  }
}

/** Ativação exige aprovação vinculada a conta, payload e teto (AC30). */
export async function activateCampaign(db: ControlDb, meta: MetaAdsPort, ctx: Ctx, args: {
  accountId: string; campaignId: string; spec: CampaignSpec; version: string; budgetMicros: bigint;
}) {
  await db.rpc("consume_approval", [ctx.tenantId, "activate_campaign", specHash(args.accountId, args.spec),
    args.accountId, args.version, args.spec.currency, args.budgetMicros.toString(), `meta:${args.campaignId}`]);
  await meta.setStatus(args.campaignId, "ACTIVE");
  const status = await meta.getStatus(args.campaignId);
  // "Configurada ativa" não é "veiculando": o status efetivo é reportado como veio.
  return { configured: status.configured, effectiveRaw: status.effectiveRaw, delivering: status.effectiveRaw === "ACTIVE" };
}

/** Pausa com confirmação remota; falha nunca vira "pausada" (§9.1). */
export async function pauseCampaign(meta: MetaAdsPort, campaignId: string) {
  try {
    await meta.setStatus(campaignId, "PAUSED");
    const s = await meta.getStatus(campaignId);
    if (s.configured === "PAUSED") return { paused: true as const, readAt: s.readAt };
    return { paused: false as const, message: `Meta retornou ${s.configured}; a campanha pode continuar gastando.` };
  } catch (e) {
    return {
      paused: false as const,
      message: `Não foi possível confirmar a pausa (${e instanceof Error ? e.message : String(e)}). A campanha pode continuar gastando: pause agora no Gerenciador de Anúncios.`,
    };
  }
}
