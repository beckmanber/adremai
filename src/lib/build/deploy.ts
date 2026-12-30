import type pg from "pg";
import { callFn } from "../server/db";
import { flyHostingFromEnv } from "./fly";
import { localHostingFromEnv } from "./local-hosting";
import type { Actor } from "../auth/session";
import type { Scope } from "../app/service";

// Publicação (J1-08) e rollback (J1-09). A aprovação é consumida uma única vez pelo banco
// (vinculada a hash, commit e destino); o adaptador só publica o que foi autorizado.

export interface DeployAdapter {
  readonly simulated: boolean;
  deploy(input: { companyId: string; releaseId: string; commit: string; artifactHash: string; target: string }): Promise<{ url: string; remoteId: string }>;
  /** Tira o site do ar no destino. Idempotente: site que já não existe conta como removido. */
  remove(input: { companyId: string; remoteId: string | null; target: string }): Promise<void>;
}

/** Hospedagem SIMULADA: nada sai do Adremai; a URL é inválida por construção (.invalid). */
export class SimulatedHosting implements DeployAdapter {
  readonly simulated = true;
  async deploy(i: { companyId: string; releaseId: string; commit: string }) {
    return { url: `https://${i.commit.slice(0, 12)}.simulado.adremai.invalid/`, remoteId: `simulado-${i.releaseId}` };
  }
  async remove() { /* nada foi publicado de verdade */ }
}

export async function publishRelease(pool: pg.Pool, actor: Actor, s: Scope, releaseId: string, adapter: DeployAdapter, kind: "publicacao" | "rollback" = "publicacao") {
  const begin = await callFn<{ deployment_id: string; replayed: boolean }>(pool, "begin_deployment", [actor.userId, s.tenantId, releaseId, kind, adapter.simulated]);
  if (begin.replayed) {
    // Repetição: só refaz no destino a implantação sem confirmação ("desconhecido"), com o mesmo adaptador. A
    // hospedagem é idempotente (mesma máquina, mesma configuração) e só a confirmação dela conclui.
    const { rows: [d] } = await pool.query<{ status: string; simulated: boolean }>(
      "select status, simulated from public.deployments where tenant_id = $1 and id = $2", [s.tenantId, begin.deployment_id]);
    if (d?.status !== "desconhecido" || d.simulated !== adapter.simulated) return { deploymentId: begin.deployment_id, replayed: true };
  }
  const { rows: [r] } = await pool.query("select commit_sha, artifact_hash, target from public.releases where tenant_id = $1 and id = $2", [s.tenantId, releaseId]);
  try {
    const out = await adapter.deploy({ companyId: s.companyId, releaseId, commit: r.commit_sha, artifactHash: r.artifact_hash, target: r.target });
    await callFn(pool, "complete_deployment", [s.tenantId, begin.deployment_id, "publicado", out.url, out.remoteId]);
    return { deploymentId: begin.deployment_id, url: out.url, replayed: begin.replayed };
  } catch (e) {
    // Sem confirmação remota: estado desconhecido (reconciliar), nunca "publicado" nem retry cego.
    await callFn(pool, "complete_deployment", [s.tenantId, begin.deployment_id, "desconhecido", null, null]);
    throw e;
  }
}

/** Tira do ar o site da empresa. Só marca "retirado" depois de o destino confirmar; falha deixa "retirando" (conta como no ar) e repetir é seguro. */
export async function unpublishSite(pool: pg.Pool, actor: Actor, s: Scope, adapterFor: DeployAdapter | ((simulated: boolean) => DeployAdapter)) {
  const d = await callFn<{ deployment_id: string | null; remote_id?: string | null; target?: string; simulated?: boolean }>(pool, "begin_unpublish", [actor.userId, s.tenantId, s.companyId]);
  if (!d.deployment_id) return { deploymentId: null };
  const adapter = typeof adapterFor === "function" ? adapterFor(!!d.simulated) : adapterFor;
  if (!!d.simulated !== adapter.simulated) throw new Error("adaptador de hospedagem diferente do usado na publicação");
  await adapter.remove({ companyId: s.companyId, remoteId: d.remote_id ?? null, target: d.target ?? "" });
  await callFn(pool, "complete_unpublish", [s.tenantId, d.deployment_id]);
  return { deploymentId: d.deployment_id };
}

/**
 * Adaptador de hospedagem de uma implantação. Real = Fly.io (ADR 0031), só com FLY_API_TOKEN, FLY_ORG, SITES_SECRET e
 * SITES_BASE_DOMAIN no servidor; sem eles, falha fechada.
 */
export function hostingFor(simulated: boolean, pool?: pg.Pool): DeployAdapter {
  if (simulated) return new SimulatedHosting();
  // App local com SITES_LOCAL_HOSTING=1 (nunca em produção): o site roda neste computador em vez do Fly.
  const local = pool ? localHostingFromEnv(pool) : null;
  if (local) return local;
  const fly = pool ? flyHostingFromEnv(pool) : null;
  if (!fly) throw new Error("hospedagem real não configurada");
  return fly;
}

/** Publicação real ligada pelo fundador (SITES_REAL_PUBLISH=1). Desligada, toda publicação continua simulada. */
export const realPublishEnabled = (env: Record<string, string | undefined> = process.env) => env.SITES_REAL_PUBLISH === "1";

/** Retirada pelo sistema (regra do serviço, sem titular clicando). Mesma garantia do unpublishSite. */
export async function unpublishBySystem(pool: pg.Pool, tenantId: string, companyId: string, reason: "inatividade", adapter?: DeployAdapter) {
  const d = await callFn<{ deployment_id: string | null; remote_id?: string | null; target?: string; simulated?: boolean }>(pool, "begin_unpublish_by_system", [tenantId, companyId, reason]);
  if (!d.deployment_id) return { deploymentId: null };
  const a = adapter ?? hostingFor(!!d.simulated, pool);
  if (a.simulated !== !!d.simulated) throw new Error("adaptador de hospedagem diferente do usado na publicação");
  await a.remove({ companyId, remoteId: d.remote_id ?? null, target: d.target ?? "" });
  await callFn(pool, "complete_unpublish", [tenantId, d.deployment_id]);
  return { deploymentId: d.deployment_id };
}
