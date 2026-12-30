import type pg from "pg";
import type { Renderer } from "../design/render";
import type { GatewayDeps } from "../ai/gateway";
import { defaultGateway } from "../ai/providers";
import { runCoordinator, type RunOutcome } from "../control/coordinator";
import { PgControlDb } from "../control/db";
import { makeHandlers } from "./handlers";
import { computeNext, failedAttempts, MAX_AUTO_RETRIES, type NextStep, type Snapshot } from "./plan";
import { driveBuildRun } from "../build/driver";

// Driver do fluxo de criação. Executa no processo (após a resposta HTTP) enquanto o
// despacho pelo Trigger.dev não estiver ligado; a lógica é a mesma nos dois casos:
// enqueue idempotente → coordenador com lease/checkpoint → recalcular o próximo passo.

export type Target = { tenantId: string; companyId: string };

/**
 * Retrato do estado da empresa numa ÚNICA instrução SQL: uma instrução enxerga um só
 * instante do banco. Leituras soltas em conexões diferentes podiam misturar "fase ainda
 * sem entrega" com "fase já concluída" e repetir a fase com outra chave. Uma ida e volta
 * também mantém o driver rápido quando o banco está longe.
 */
export async function loadSnapshot(pool: pg.Pool, t: Target): Promise<Snapshot> {
  const { rows: [r] } = await pool.query(
    `select
       (select coalesce(json_agg(json_build_object('id', a.id, 'kind', a.kind, 'status', a.status,
          'created_at', extract(epoch from a.created_at) * 1000)), '[]')
        from public.artifacts a where a.tenant_id = $1 and a.company_id = $2) as artifacts,
       (select coalesce(json_agg(json_build_object('id', d.id, 'topic', d.topic, 'status', d.status)), '[]')
        from public.decision_records d where d.tenant_id = $1 and d.company_id = $2) as decisions,
       (select coalesce(json_agg(json_build_object('id', x.id, 'phase', x.phase, 'state', x.state,
          'created_at', extract(epoch from x.created_at) * 1000, 'updated_at', extract(epoch from x.updated_at) * 1000,
          'idempotency_key', x.idempotency_key, 'purpose', x.purpose)), '[]')
        from public.runs x where x.tenant_id = $1 and x.company_id = $2 and x.purpose not in ('routine', 'agent')) as runs,
       (select json_build_object('id', m.id, 'scope', m.scope, 'granted_by', m.granted_by)
        from public.mandates m where m.tenant_id = $1 and m.company_id = $2 and m.purpose = 'pipeline' and m.status = 'active' and m.valid_until > now()
        order by m.granted_at desc limit 1) as mandate,
       (select c.work_hold from public.companies c where c.tenant_id = $1 and c.id = $2) as on_hold`,
    [t.tenantId, t.companyId]);
  return { artifacts: r.artifacts, decisions: r.decisions, runs: r.runs, mandate: r.mandate, onHold: r.on_hold === true };
}

export type DriveResult = { stopped: NextStep | { kind: "parado"; runId: string; state: string; reason?: string } | { kind: "bloqueado"; reason: string }; executed: number };

export async function drivePipeline(pool: pg.Pool, t: Target, opts: {
  workerId: string; delayMs?: number; retryNonce?: string; maxSteps?: number;
  /** Provedores: padrão do ambiente (simulado, salvo ADREMAI_PROVIDER_MODE=real com chave e teto). */
  gateway?: Omit<GatewayDeps, "db">;
  /** Renderizador da crítica visual do site (D41); ausente = crítica "não realizada". */
  renderer?: Renderer | null;
}): Promise<DriveResult> {
  // Modo real: cada fase exige agente liberado para a empresa (ou empresa fictícia), verba no
  // mandato e ferramentas de pesquisa no escopo; sem isso o banco recusa e a fase para visível.
  const db = new PgControlDb(pool);
  const handlers = makeHandlers({ pool, db, delayMs: opts.delayMs ?? 0, gateway: { ...(opts.gateway ?? defaultGateway()), db }, renderer: opts.renderer ?? null }, t);
  const dispatch = (runId: string, phase: string): Promise<RunOutcome> =>
    runCoordinator(db, { tenantId: t.tenantId, runId, workerId: opts.workerId, phase, leaseSeconds: 120 }, handlers);

  let executed = 0;
  const baseline = new Map<string, number>();
  for (let i = 0; i < (opts.maxSteps ?? 20); i++) {
    const snap = await loadSnapshot(pool, t);
    const next = computeNext(snap);

    if (next.kind === "execucao_ativa") {
      // Construção (F1) em andamento: despachada pelo driver próprio; o fluxo da conversa espera.
      if (snap.runs.find((r) => r.id === next.runId)?.purpose === "build") {
        if (next.state === "queued") {
          await driveBuildRun(pool, t, next.runId, { workerId: opts.workerId });
          continue;
        }
        if (next.state === "cancel_requested") {
          const { rows } = await pool.query("select public.finalize_abandoned_cancel($1, $2) as done", [t.tenantId, next.runId]);
          if (rows[0].done) {
            await pool.query("select public.settle_build_for_run($1, $2)", [t.tenantId, next.runId]);
            continue;
          }
        }
        return { stopped: next, executed };
      }
      if (next.state === "cancel_requested") {
        const { rows } = await pool.query("select public.finalize_abandoned_cancel($1, $2) as done", [t.tenantId, next.runId]);
        if (rows[0].done) continue;
        return { stopped: next, executed };
      }
      if (next.state === "queued" || next.state === "running") {
        // queued: retomada (inclusive após pausa). running: só reivindica se o lease expirou.
        const out = await dispatch(next.runId, next.phase);
        // Motivo do coordenador preservado (verba, mandato, erro de passo) para quem acompanha.
        if (out.kind === "stopped") return { stopped: { kind: "parado", runId: next.runId, state: "stopped", reason: out.reason }, executed };
        if (out.kind === "not_claimed") return { stopped: next, executed };
        executed++;
        continue;
      }
      return { stopped: next, executed };
    }
    if (next.kind !== "executar") return { stopped: next, executed };

    // Falhou antes nesta etapa: nova tentativa automática com chave nova, até o limite (sem clique do cliente).
    const failures = failedAttempts(snap.runs, next.phase);
    // "Tentar de novo" manual (operador) dá mais MAX_AUTO_RETRIES a partir das falhas que já havia.
    if (opts.retryNonce && !baseline.has(next.phase)) baseline.set(next.phase, failures);
    if (failures > (baseline.get(next.phase) ?? 0) + MAX_AUTO_RETRIES) return { stopped: { kind: "bloqueado", reason: "tentativas_automaticas_esgotadas" }, executed };
    const key = `pipe:${t.companyId}:${next.phase}:${next.inputsKey}${opts.retryNonce ? `:retry:${opts.retryNonce}` : ""}${failures ? `:auto:${failures}` : ""}`;
    let runId: string;
    try {
      const { rows } = await pool.query("select public.enqueue_run($1, $2, $3, $4, $5, $6) as id",
        [snap.mandate!.granted_by, t.tenantId, t.companyId, snap.mandate!.id, next.phase, key]);
      runId = rows[0].id;
    } catch (e) {
      return { stopped: { kind: "bloqueado", reason: e instanceof Error ? e.message : "enqueue_falhou" }, executed };
    }
    const existing = snap.runs.find((r) => r.id === runId);
    if (existing && ["succeeded", "failed", "cancelled"].includes(existing.state)) {
      // Mesmas entradas já executadas sem efeito: parar em vez de repetir em loop.
      return { stopped: { kind: "parado", runId, state: existing.state }, executed };
    }
    const out = await dispatch(runId, next.phase);
    if (out.kind === "stopped" || out.kind === "not_claimed") return { stopped: { kind: "parado", runId, state: out.kind, ...(out.kind === "stopped" ? { reason: out.reason } : {}) }, executed };
    executed++;
    // Falha: o laço recalcula e tenta de novo sozinho enquanto houver tentativas (o limite acima encerra).
    if (out.kind === "finished" && out.to === "failed") continue;
  }
  return { stopped: { kind: "bloqueado", reason: "limite_de_passos" }, executed };
}
