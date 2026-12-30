import { randomUUID } from "node:crypto";
import type pg from "pg";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";
import { hostingFor, publishRelease, realPublishEnabled, SimulatedHosting, unpublishSite } from "./deploy";
import { previewOffer } from "./preview-offer";
import { PREVIEW_ORIGIN, signTicket } from "./preview-ticket";

// Operações da jornada de construção em nome de um ator verificado (F1).

const owner = (s: Scope) => {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta pode fazer isso.");
};

async function mandateOf(pool: pg.Pool, s: Scope, purpose: "pipeline" | "build") {
  const { rows: [m] } = await pool.query(
    `select id from public.mandates where tenant_id = $1 and company_id = $2 and purpose = $3 and status = 'active' and valid_until > now()
     order by granted_at desc limit 1`, [s.tenantId, s.companyId, purpose]);
  return (m?.id as string | undefined) ?? null;
}

/** Interpretar um pedido: usa a autorização de trabalho da conversa (consumo de modelo). */
export async function requestInterpretation(pool: pg.Pool, actor: Actor, s: Scope, description: string) {
  if (s.role === "viewer") throw new AppError(403, "somente_leitura", "Seu acesso é somente leitura.");
  const mandate = await mandateOf(pool, s, "pipeline");
  if (!mandate) throw new AppError(409, "sem_autorizacao", "Autorize o trabalho na conversa antes de pedir uma construção.");
  const runId = await callFn<string>(pool, "enqueue_build_run", [actor.userId, s.tenantId, s.companyId, mandate, "discovery",
    `interpretar:${randomUUID()}`, { description }]);
  return { runId };
}

/** Aceitar o escopo (com ciência das lacunas) e iniciar a construção. */
export async function acceptAndBuild(pool: pg.Pool, actor: Actor, s: Scope, specId: string, ackGaps: boolean, capMicros: bigint) {
  owner(s);
  const r = await callFn<{ mandate_id: string }>(pool, "accept_build_spec", [actor.userId, s.tenantId, specId, ackGaps, "USD",
    capMicros.toString(), new Date(Date.now() + 7 * 86400_000).toISOString()]);
  const runId = await callFn<string>(pool, "enqueue_build_run", [actor.userId, s.tenantId, s.companyId, r.mandate_id, "building",
    `construir:${specId}`, null]);
  return { runId, mandateId: r.mandate_id };
}

export async function rebuild(pool: pg.Pool, actor: Actor, s: Scope) {
  owner(s);
  const mandate = await mandateOf(pool, s, "build");
  if (!mandate) throw new AppError(409, "sem_escopo_aceito", "Aceite um escopo antes de construir.");
  return { runId: await callFn<string>(pool, "enqueue_build_run", [actor.userId, s.tenantId, s.companyId, mandate, "building", `reconstruir:${randomUUID()}`, null]) };
}

export async function requestPreview(pool: pg.Pool, actor: Actor, s: Scope, buildId: string) {
  owner(s);
  const mandate = await mandateOf(pool, s, "build");
  if (!mandate) throw new AppError(409, "sem_escopo_aceito", "A autorização de construção não está mais válida.");
  const { rows: [b] } = await pool.query("select execution from public.builds where tenant_id = $1 and company_id = $2 and id = $3 and status = 'aprovado_nos_testes'",
    [s.tenantId, s.companyId, buildId]);
  if (!b) throw new AppError(409, "build_sem_previa", "Só builds aprovados nos testes têm prévia.");
  // Site construído na sandbox real só abre na sandbox real: prévia simulada mostraria só um aviso
  // e ficaria registrada como "ativa", um sucesso sem evidência (D37).
  if (!previewOffer(b.execution).available) {
    throw new AppError(409, "previa_real_indisponivel", "Este site foi construído na sandbox real, e este servidor está sem ela agora. A prévia não foi aberta.");
  }
  return { runId: await callFn<string>(pool, "enqueue_build_run", [actor.userId, s.tenantId, s.companyId, mandate, "reviewing",
    `previa:${buildId}:${randomUUID()}`, { buildId }]) };
}

export type PreviewHealth = { state: "disponivel" | "indisponivel" | "encerrada" | "simulada"; expiresAt: string | null; checkedAt: string };

/**
 * Disponibilidade REAL da prévia (D37): consulta o destino uma vez, na hora (sem monitoramento contínuo).
 * "Ativa até X" no banco não basta: a sandbox pode ter caído ou o app pode não estar ouvindo a porta.
 */
export async function previewHealth(pool: pg.Pool, s: Scope, previewId: string, fetchImpl: typeof fetch = fetch): Promise<PreviewHealth> {
  const checkedAt = new Date().toISOString();
  const { rows: [p] } = await pool.query("select id, expires_at from public.previews where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, previewId]);
  if (!p) throw new AppError(404, "previa_indisponivel", "Prévia não encontrada.");
  const { rows: [r] } = await pool.query("select public.preview_upstream($1) as u", [previewId]);
  const up = r?.u as { execution: string; upstream: string | null; traffic_token: string; expires_at: string } | null;
  if (!up) return { state: "encerrada", expiresAt: new Date(p.expires_at).toISOString(), checkedAt };
  if (up.execution === "simulado" || !up.upstream) return { state: "simulada", expiresAt: up.expires_at, checkedAt };
  try {
    const res = await fetchImpl(new URL("/", up.upstream), { headers: { "e2b-traffic-access-token": up.traffic_token }, redirect: "manual", signal: AbortSignal.timeout(6000) });
    // Erro da infraestrutura da sandbox (JSON com sandboxId) = o site não está respondendo.
    const infra = res.status >= 500 && (res.headers.get("content-type") ?? "").includes("json");
    return { state: infra || res.status >= 500 ? "indisponivel" : "disponivel", expiresAt: up.expires_at, checkedAt };
  } catch {
    return { state: "indisponivel", expiresAt: up.expires_at, checkedAt };
  }
}

/** Ticket curto (5 min) para entrar na prévia pela origem isolada. */
export async function previewTicket(pool: pg.Pool, actor: Actor, s: Scope, previewId: string) {
  const { rows: [p] } = await pool.query(
    "select id, expires_at from public.previews where tenant_id = $1 and company_id = $2 and id = $3 and status = 'ativa' and expires_at > now()",
    [s.tenantId, s.companyId, previewId]);
  if (!p) throw new AppError(404, "previa_indisponivel", "Prévia expirada ou inexistente.");
  const ticket = signTicket({ pid: p.id, uid: actor.userId, exp: Date.now() + 5 * 60_000 });
  return { url: `${PREVIEW_ORIGIN}/__adremai/entrar?t=${encodeURIComponent(ticket)}`, expiresAt: new Date(p.expires_at).toISOString() };
}

export async function previewSetupLink(pool: pg.Pool, actor: Actor, s: Scope, previewId: string) {
  owner(s);
  const token = await callFn<string | null>(pool, "preview_setup_link", [actor.userId, s.tenantId, previewId]);
  if (!token) throw new AppError(404, "previa_indisponivel", "Prévia expirada ou inexistente.");
  return { path: `/painel/configurar?token=${encodeURIComponent(token)}` };
}

export async function acknowledge(pool: pg.Pool, actor: Actor, s: Scope, assessmentId: string) {
  owner(s);
  return callFn(pool, "acknowledge_compliance", [actor.userId, s.tenantId, assessmentId]);
}

export async function requestPublish(pool: pg.Pool, actor: Actor, s: Scope, releaseId: string) {
  owner(s);
  await ensureRelease(pool, s, releaseId);
  return callFn<{ approval_id: string | null; gate: unknown }>(pool, "request_publish", [actor.userId, s.tenantId, releaseId]);
}

export async function decideApproval(pool: pg.Pool, actor: Actor, s: Scope, approvalId: string, decision: "approved" | "rejected") {
  owner(s);
  const { rows: [a] } = await pool.query("select 1 from public.approvals where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, approvalId]);
  if (!a) throw new AppError(404, "aprovacao_nao_encontrada", "Aprovação não encontrada.");
  await callFn(pool, "decide_approval", [actor.userId, s.tenantId, approvalId, decision]);
  return { decision };
}

export async function publish(pool: pg.Pool, actor: Actor, s: Scope, releaseId: string) {
  owner(s);
  const { rows: [r] } = await ensureRelease(pool, s, releaseId);
  const kind = (await pool.query("select 1 from public.releases x where x.tenant_id = $1 and x.company_id = $2 and x.id <> $3 and x.commit_sha = $4 and x.status in ('published', 'rolled_back', 'withdrawn')",
    [s.tenantId, s.companyId, releaseId, r.commit_sha])).rowCount ? "rollback" : "publicacao";
  // Build executado de verdade (E2B) vai para a hospedagem real quando o fundador ligou a publicação real; o resto, simulado.
  const { rows: [b] } = await pool.query<{ execution: string }>(
    "select b.execution from public.releases x join public.builds b on b.tenant_id = x.tenant_id and b.id = x.build_id where x.tenant_id = $1 and x.company_id = $2 and x.id = $3",
    [s.tenantId, s.companyId, releaseId]);
  const real = realPublishEnabled() && b?.execution === "e2b";
  return publishRelease(pool, actor, s, releaseId, real ? hostingFor(false, pool) : new SimulatedHosting(), kind);
}

export async function unpublish(pool: pg.Pool, actor: Actor, s: Scope) {
  owner(s);
  const out = await unpublishSite(pool, actor, s, (simulated) => hostingFor(simulated, pool));
  if (!out.deploymentId) throw new AppError(409, "nada_publicado", "Esta empresa não tem site no ar.");
  return out;
}

/**
 * Reativa o site tirado do ar por falta de uso: a mesma versão volta, pelo gate de sempre. O clique do titular
 * é a autorização: o pedido e a aprovação ficam registrados em nome dele, vinculados ao hash e ao destino.
 */
export async function reactivate(pool: pg.Pool, actor: Actor, s: Scope) {
  owner(s);
  const { rows: [d] } = await pool.query<{ release_id: string; simulated: boolean }>(
    `select d.release_id, d.simulated from public.deployments d
      where d.tenant_id = $1 and d.company_id = $2 and d.status = 'retirado' and d.retired_reason = 'inatividade'
        and not exists (select 1 from public.deployments x where x.tenant_id = d.tenant_id and x.company_id = d.company_id
                        and x.status in ('publicando', 'publicado', 'desconhecido', 'retirando'))
      order by d.retired_at desc limit 1`, [s.tenantId, s.companyId]);
  if (!d) throw new AppError(409, "nada_para_reativar", "Não há site desativado por falta de uso nesta empresa.");
  const releaseId = await callFn<string>(pool, "prepare_rollback", [actor.userId, s.tenantId, d.release_id]);
  const req = await callFn<{ approval_id: string | null; gate: unknown }>(pool, "request_publish", [actor.userId, s.tenantId, releaseId]);
  if (!req.approval_id) throw new AppError(409, "compliance_blocked", "A conformidade bloqueia a publicação: veja as pendências.");
  await callFn(pool, "decide_approval", [actor.userId, s.tenantId, req.approval_id, "approved"]);
  return publishRelease(pool, actor, s, releaseId, hostingFor(d.simulated, pool), "rollback");
}

export async function prepareRollback(pool: pg.Pool, actor: Actor, s: Scope, releaseId: string) {
  owner(s);
  await ensureRelease(pool, s, releaseId);
  return { releaseId: await callFn<string>(pool, "prepare_rollback", [actor.userId, s.tenantId, releaseId]) };
}

async function ensureRelease(pool: pg.Pool, s: Scope, releaseId: string) {
  const res = await pool.query("select commit_sha from public.releases where tenant_id = $1 and company_id = $2 and id = $3", [s.tenantId, s.companyId, releaseId]);
  if (!res.rows[0]) throw new AppError(404, "release_nao_encontrado", "Versão não encontrada.");
  return res;
}

/** Estado da construção para a tela, lido com a RLS do usuário. */
export async function loadBuildState(pool: pg.Pool, actor: Actor, companyId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const q = async (sql: string) => (await c.query(sql, [companyId])).rows;
    const specs = await q(`select s.id, s.version, s.status, s.description, s.spec, s.gaps, s.simulated, s.created_at, a.id as assessment_id,
        a.requirements, a.blockers, a.pending, a.data_matrix, a.rules_version,
        exists (select 1 from public.compliance_acknowledgments k where k.assessment_id = a.id and k.assessment_hash = a.assessment_hash) as acknowledged
      from public.build_specs s left join public.compliance_assessments a on a.spec_id = s.id where s.company_id = $1 order by s.version desc limit 5`);
    const builds = await q(`select id, version, status, execution, simulated_content, commit_sha, artifact_hash, iterations, failure, release_id, created_at, finished_at,
        report -> 'verify' as verify from public.builds where company_id = $1 order by version desc limit 10`);
    const releases = await q("select id, build_id, commit_sha, artifact_hash, target, status, created_at from public.releases where company_id = $1 and build_id is not null order by created_at desc limit 20");
    const approvals = await q(`select id, status, payload_hash, resource_version, target, expires_at, created_at, summary -> 'release_id' as release_id
      from public.approvals where company_id = $1 and action = 'publish_release' order by created_at desc limit 20`);
    const previews = await q("select id, build_id, execution, status, expires_at, created_at from public.previews where company_id = $1 order by created_at desc limit 5");
    const deployments = await q("select id, release_id, kind, target, status, simulated, url, created_at, verified_at, retired_reason from public.deployments where company_id = $1 order by created_at desc limit 20");
    const runs = await q("select id, phase, state, created_at, updated_at from public.runs where company_id = $1 and purpose = 'build' order by created_at desc limit 10");
    const gates: Record<string, unknown> = {};
    for (const r of releases.filter((x) => x.status === "built")) gates[r.id] = (await c.query("select public.compliance_gate($1) g", [r.id])).rows[0].g;
    return { specs, builds, releases, approvals, previews, deployments, runs, gates };
  });
}

export async function exportBuildFiles(pool: pg.Pool, actor: Actor, companyId: string, buildId: string) {
  return withUserRls(pool, actor.userId, async (c) => {
    const { rows: [b] } = await c.query("select id, version, commit_sha, artifact_hash, status, execution from public.builds where company_id = $1 and id = $2", [companyId, buildId]);
    if (!b) return null;
    const { rows } = await c.query("select path, sha256, size, content from public.build_files where build_id = $1 order by path", [buildId]);
    return { build: b, files: rows };
  });
}
