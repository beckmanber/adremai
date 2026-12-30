import type pg from "pg";
import { MockModelProvider } from "../ai/mock-provider";
import type { ModelProvider } from "../ai/types";
import { TariffBook } from "../billing/tariffs";
import { providerMode } from "../config";
import { failIfDefinitive, runCoordinator, type RunOutcome } from "../control/coordinator";
import { PgControlDb } from "../control/db";
import { makeBuildHandlers } from "./handlers";
import { previewTtlMs } from "./preview-offer";
import { E2BSandboxProvider, SimulatedSandboxProvider, simulatedVerifyOk, type SandboxProvider } from "./sandbox";

// Despacho das execuções de construção (purpose = 'build'): uma execução por chamada,
// com lease e checkpoint do coordenador. Sem navegador: roda no servidor (after())
// ou no worker do Trigger.dev, com a mesma lógica.

export type BuildRuntime = { sandbox: SandboxProvider; mock?: ModelProvider; target: string };

/** Sandbox padrão: simulada. E2B real só com ADREMAI_SANDBOX_MODE=e2b E verba no mandato (reserva). */
function defaultBuildRuntime(): BuildRuntime {
  const sandbox: SandboxProvider = process.env.ADREMAI_SANDBOX_MODE === "e2b" ? new E2BSandboxProvider() : new SimulatedSandboxProvider([
    { match: /^node --version/, results: [{ stdout: "v24.0.0 (simulado)" }] },
    { match: /^npm test/, results: [{ stdout: "ℹ pass 17\nℹ fail 0\n(simulado: nenhum teste foi executado)" }] },
    { match: /^node scripts\/verify\.mjs/, results: [{ stdout: simulatedVerifyOk() }] },
  ]);
  return { sandbox, target: process.env.ADREMAI_DEPLOY_TARGET ?? "hospedagem-simulada:producao" };
}

export async function driveBuildRun(pool: pg.Pool, t: { tenantId: string; companyId: string }, runId: string,
  opts: { workerId: string; runtime?: BuildRuntime }): Promise<RunOutcome | { kind: "bloqueado"; reason: string }> {
  const runtime = opts.runtime ?? defaultBuildRuntime();
  const db = new PgControlDb(pool);
  const { rows: [run] } = await pool.query("select phase, purpose from public.runs where tenant_id = $1 and id = $2", [t.tenantId, runId]);
  if (!run || run.purpose !== "build") return { kind: "bloqueado", reason: "execucao_nao_e_de_construcao" };
  // Só a interpretação (descrição livre → escopo) chama modelo; construção e prévia não. No modo real,
  // a interpretação segue bloqueada até ter tarifa e teto próprios; o escopo do fluxo de criação vem montado.
  if (providerMode() !== "mock" && run.phase === "discovery") return { kind: "bloqueado", reason: "modo_real_sem_teto_e_tarifas_homologados" };
  const handlers = makeBuildHandlers({
    pool, db, sandbox: runtime.sandbox, target: runtime.target, previewTtlMs: previewTtlMs(),
    gateway: { db, mode: "mock", providers: {}, mock: runtime.mock ?? new MockModelProvider(), tariffs: new TariffBook([]) },
  }, t);
  const out = await runCoordinator(db, { tenantId: t.tenantId, runId, workerId: opts.workerId, phase: run.phase, leaseSeconds: 900 }, handlers);
  // Construção: só verba, mandato e ferramenta encerram (kill switch e perda de acesso só param).
  await failIfDefinitive(pool, db, { tenantId: t.tenantId, runId, workerId: opts.workerId }, out,
    { pattern: /^budget:|^tool_not_allowed|^mandate_|^phase_out/, states: ["running"] });
  await pool.query("select public.settle_build_for_run($1, $2)", [t.tenantId, runId]);
  return out;
}
