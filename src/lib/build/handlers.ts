import { randomBytes } from "node:crypto";
import type pg from "pg";
import { generate, type GatewayDeps } from "../ai/gateway";
import type { PhaseHandler, PhaseStep } from "../control/coordinator";
import type { ControlDb } from "../control/db";
import { requireStep, StepDeniedError, type StepContext } from "../control/gate";
import { assess, type Assessment } from "../compliance/rules";
import { APP_ROOT, executePackage, type ExecutionReport } from "./executor";
import { computeCommit } from "./git";
import { interpret, INTERPRET_MODEL } from "./interpret";
import { artifactHash, buildPackage, manifest, sha256, validatePackage, type Files } from "./package";
import { SandboxPolicyError } from "../integrations/sandbox/e2b";
import { E2B_MICROS_PER_SECOND, type SandboxProvider } from "./sandbox";
import { BuildSpecSchema, detectGaps, specHash, type BuildSpec } from "./spec";
import { hostingFor, publishRelease, realPublishEnabled, SimulatedHosting } from "./deploy";
import type { Actor } from "../auth/session";
import type { Scope } from "../app/service";

// Handlers das execuções de construção (purpose = 'build'). Cada passo começa pelo gate
// do banco (pausa, cancelamento, mandato, kill switch). Resultados e status vêm do
// executor e do banco, nunca da narrativa do modelo.

export type BuildDeps = {
  pool: pg.Pool; db: ControlDb; gateway: GatewayDeps; sandbox: SandboxProvider;
  /** Destino de publicação registrado no release (ex.: "hospedagem-simulada:producao"). */
  target: string;
  previewTtlMs?: number;
  maxFixes?: number;
};
type Target = { tenantId: string; companyId: string };

const AUTHOR = { name: "Adremai", email: "build@adremai.invalid" };
const FIXABLE = /^config\/site\.json$/;

async function runInput(pool: pg.Pool, ctx: StepContext) {
  const { rows: [r] } = await pool.query("select input from public.runs where tenant_id = $1 and id = $2", [ctx.tenantId, ctx.runId]);
  return (r?.input ?? {}) as Record<string, unknown>;
}

async function companyContext(pool: pg.Pool, t: Target) {
  const { rows: [c] } = await pool.query(
    `select coalesce((select value from public.decision_records d where d.company_id = c.id and d.topic = 'nome' and d.status = 'vigente'), c.working_name) as name,
            (select value from public.decision_records d where d.company_id = c.id and d.topic = 'ideia' and d.status = 'vigente') as idea,
            (select value from public.decision_records d where d.company_id = c.id and d.topic = 'publico' and d.status = 'vigente') as audience,
            (select value from public.decision_records d where d.company_id = c.id and d.topic = 'oferta' and d.status = 'vigente') as offer
     from public.companies c where c.tenant_id = $1 and c.id = $2`, [t.tenantId, t.companyId]);
  return { name: c.name as string, idea: c.idea ?? undefined, audience: c.audience ?? undefined, offer: c.offer ?? undefined };
}

async function acceptedSpec(pool: pg.Pool, t: Target) {
  const { rows: [s] } = await pool.query(
    `select s.id, s.spec, s.simulated, a.requirements, a.data_matrix, a.documents, a.blockers, a.pending, a.rules_version, a.jurisdiction, a.assessment_hash
     from public.build_specs s join public.compliance_assessments a on a.spec_id = s.id
     where s.tenant_id = $1 and s.company_id = $2 and s.status = 'aceito'`, [t.tenantId, t.companyId]);
  if (!s) throw new Error("no_accepted_spec");
  const spec = BuildSpecSchema.parse(s.spec);
  const assessment: Assessment = { rulesVersion: s.rules_version, jurisdiction: s.jurisdiction, requirements: s.requirements, dataMatrix: s.data_matrix,
    documents: s.documents, blockers: s.blockers, pending: s.pending, hash: s.assessment_hash };
  return { specId: s.id as string, spec, assessment, simulated: s.simulated as boolean };
}

/** Pacote = template + configuração do spec + correções aceitas (só config/site.json). */
function packageFor(spec: BuildSpec, assessment: Assessment, simulated: boolean, patches: Record<string, string>): Files {
  return { ...buildPackage(spec, assessment, { simulatedContent: simulated }), ...patches };
}

/** Custo da E2B no pior caso: `ms` de sandbox ligada. */
const e2bMicros = (ms: number) => BigInt(Math.ceil(ms / 1000)) * E2B_MICROS_PER_SECOND;

/** Verba antes do consumo: a E2B real reserva o pior caso e liquida depois; a sandbox simulada não reserva. */
async function reserveSandbox(db: ControlDb, sandbox: SandboxProvider, ctx: StepContext, key: string, ms: number): Promise<string | null> {
  if (sandbox.kind !== "e2b") return null;
  const res = await db.rpc<{ status: string; reservation_id?: string; reason?: string }>("reserve_budget", [ctx.tenantId, ctx.runId,
    ctx.workerId, key, "sandbox", "e2b", "e2b-2026-10-26", "USD", String(e2bMicros(ms))]);
  if (res.status !== "reserved") throw new StepDeniedError(`budget:${res.reason ?? res.status}`);
  return res.reservation_id!;
}

const step = (db: ControlDb, tools: [string, string?][], fn: PhaseStep): PhaseStep => async (ctx, state) => {
  for (const [tool, integration] of tools) await requireStep(db, ctx, tool, integration);
  return fn(ctx, state);
};

export function makeBuildHandlers(deps: BuildDeps, t: Target): Record<string, PhaseHandler> {
  const { pool, db, sandbox } = deps;
  const maxFixes = deps.maxFixes ?? 2;
  const sbxTool: [string, string] = ["sandbox.exec", sandbox.kind];

  // --- Interpretação: pedido → spec, lacunas e avaliação de compliance -----------
  const interpretStep: PhaseStep = step(db, [["model.generate", INTERPRET_MODEL.provider]], async (ctx, state) => {
    const input = await runInput(pool, ctx);
    const description = String(input.description ?? "").slice(0, 4000);
    if (description.length < 10) throw new Error("descrição ausente");
    const company = await companyContext(pool, t);
    const { spec, simulated } = await interpret(deps.gateway, ctx, { description, company });
    const gaps = detectGaps(description, spec);
    const assessment = assess(spec, gaps.map((g) => g.capability));
    const r = await db.rpc<{ spec_id: string; version: number }>("record_build_spec",
      // Arrays vão como JSON explícito: o driver pg converteria em array do Postgres, não em jsonb.
      [ctx.tenantId, ctx.runId, ctx.workerId, description, spec, specHash(spec), JSON.stringify(gaps), simulated, assessment]);
    return { ...state, specId: r.spec_id, specVersion: r.version, gaps: gaps.length, blockers: assessment.blockers.length };
  });

  // --- Construção: executar, corrigir (≤ maxFixes), selar ---------------------------
  const start: PhaseStep = step(db, [sbxTool], async (ctx, state) => {
    const { simulated } = await acceptedSpec(pool, t);
    const b = await db.rpc<{ build_id: string; version: number; spec_id: string }>("start_build",
      [ctx.tenantId, ctx.runId, ctx.workerId, sandbox.kind, simulated]);
    return { ...state, buildId: b.build_id, version: b.version, startedAt: Date.now(), patches: {}, iteration: 0, passed: false };
  });

  const execute: PhaseStep = step(db, [sbxTool], async (ctx, state) => {
    if (state.passed) return state;
    const { spec, assessment, simulated } = await acceptedSpec(pool, t);
    const patches = state.patches as Record<string, string>;
    const files = packageFor(spec, assessment, simulated, patches);
    const iteration = (state.iteration as number) + 1;
    const issues = validatePackage(files, { productType: "T1", extraSecrets: platformSecrets() });
    let report: ExecutionReport | null = null;
    let failure: string | null = null;
    let costMicros = 0n;
    if (issues.length) {
      failure = `pacote inválido: ${issues.map((i) => `${i.path}: ${i.problem}`).join("; ").slice(0, 600)}`;
    } else {
      // Reserva o pior caso (timeout) e liquida pelo tempo usado.
      const timeoutMs = 600_000;
      const reservation = await reserveSandbox(db, sandbox, ctx, `${ctx.runId}:sandbox:${iteration}`, timeoutMs);
      report = await executePackage(sandbox, files, { tenantId: ctx.tenantId, runId: ctx.runId, timeoutMs });
      costMicros = BigInt(report.seconds) * (sandbox.kind === "e2b" ? E2B_MICROS_PER_SECOND : 0n);
      if (reservation) {
        await db.rpc("settle_reservation", [ctx.tenantId, reservation, costMicros.toString(), { seconds: report.seconds, sandbox_id: report.sandboxId }]);
      } else {
        await db.rpc("record_simulated_usage", [ctx.tenantId, ctx.runId, "simulado:sandbox", { seconds: report.seconds, sandbox_id: report.sandboxId }]);
      }
      failure = report.passed ? null : report.failure;
    }
    const commit = computeCommit({ files, parent: null, message: `build iteração ${iteration}`, author: AUTHOR, timestamp: state.startedAt as number });
    await db.rpc("record_build_iteration", [ctx.tenantId, ctx.runId, ctx.workerId, state.buildId, {
      n: iteration, artifactHash: artifactHash(files), commit: commit.commitSha, sandboxId: report?.sandboxId ?? null, sandboxKind: sandbox.kind,
      node: report?.node ?? null, tests: report?.tests ?? null, verifyFailed: report?.verify?.failed ?? null, passed: !failure,
      failure, seconds: report?.seconds ?? 0, costMicros: costMicros.toString(), patchedPaths: Object.keys(patches),
    }]);
    return { ...state, iteration, passed: !failure, lastFailure: failure, lastReport: report };
  });

  const fix: PhaseStep = step(db, [["model.generate", INTERPRET_MODEL.provider]], async (ctx, state) => {
    if (state.passed) return state;
    const { spec, assessment, simulated } = await acceptedSpec(pool, t);
    const files = packageFor(spec, assessment, simulated, state.patches as Record<string, string>);
    const report = state.lastReport as ExecutionReport | null;
    const prompt = JSON.stringify({
      falha: state.lastFailure, etapas: report?.steps.map((s) => ({ nome: s.name, saida: s.exitCode, log: s.output.slice(-1500) })) ?? [],
      verificacoes_falhas: report?.verify?.checks.filter((c) => !c.ok) ?? [],
      arquivo_editavel: { "config/site.json": files["config/site.json"] },
    });
    const r = await generate(deps.gateway, ctx, {
      stepKey: `build.fix:${state.iteration}`, purpose: "build.fix", model: INTERPRET_MODEL,
      system: "Corrija a configuração do site T1 para que os testes e verificações passem. Só config/site.json pode mudar. Responda SOMENTE com JSON {\"patches\":[{\"path\":\"config/site.json\",\"content\":\"...\"}]}. Não invente dados, preços ou provas.",
      prompt, maxOutputTokens: 16000, inputTokensEstimate: Math.ceil(prompt.length / 3),
    });
    const patches = { ...(state.patches as Record<string, string>) };
    let accepted = 0;
    let proposed: { path?: unknown; content?: unknown }[] = [];
    try {
      const parsed = JSON.parse(r.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, ""));
      proposed = Array.isArray(parsed?.patches) ? parsed.patches : [];
    } catch {
      proposed = [];
    }
    for (const p of proposed) {
      // O modelo propõe; o código decide, patch a patch: só caminhos editáveis e JSON válido.
      if (typeof p.path !== "string" || typeof p.content !== "string" || !FIXABLE.test(p.path)) continue;
      try {
        JSON.parse(p.content);
      } catch {
        continue;
      }
      patches[p.path] = p.content;
      accepted++;
    }
    return { ...state, patches, fixesAccepted: ((state.fixesAccepted as number) ?? 0) + accepted };
  });

  const seal: PhaseStep = step(db, [sbxTool], async (ctx, state) => {
    const { spec, assessment, simulated } = await acceptedSpec(pool, t);
    const files = packageFor(spec, assessment, simulated, state.patches as Record<string, string>);
    const { rows: [prev] } = await pool.query(
      `select commit_sha from public.builds where tenant_id = $1 and company_id = $2 and status = 'aprovado_nos_testes' and id <> $3
       order by version desc limit 1`, [ctx.tenantId, t.companyId, state.buildId]);
    const commit = computeCommit({ files, parent: prev?.commit_sha ?? null, message: `build v${state.version}`, author: AUTHOR, timestamp: state.startedAt as number });
    const man = manifest(files);
    if (state.passed) {
      await db.rpc("record_build_files", [ctx.tenantId, ctx.runId, ctx.workerId, state.buildId,
        JSON.stringify(man.map((m) => ({ ...m, content: files[m.path] })))]);
    }
    const report = state.lastReport as ExecutionReport | null;
    const r = await db.rpc<{ release_id: string | null }>("finish_build", [ctx.tenantId, ctx.runId, ctx.workerId, state.buildId,
      state.passed ? "aprovado_nos_testes" : "falhou", commit.commitSha, prev?.commit_sha ?? null, artifactHash(files), JSON.stringify(man),
      { final: report, iterations: state.iteration, fixesAccepted: state.fixesAccepted ?? 0, specHash: specHash(spec), assessmentHash: assessment.hash,
        verify: report?.verify ?? null },
      state.passed ? null : String(state.lastFailure ?? "falha"), deps.target]);
    if (state.passed) {
      // A versão construída mantém as pendências e lacunas do escopo (D36): o site testado não resolve publicação, marca ou e-mail.
      const { rows: [scope] } = await pool.query(`select content from public.artifacts where tenant_id = $1 and company_id = $2 and kind = 'produto'
        and status = 'valido' order by version desc limit 1`, [t.tenantId, t.companyId]);
      const carried = scope?.content?.contrato === "site@1" || scope?.content?.pendencias
        ? { contrato: "site@1", pendencias: scope.content.pendencias ?? [], lacunas: scope.content.lacunas ?? [], spec_id: scope.content.spec_id ?? null } : {};
      const v = report?.verify ? { total: report.verify.checks.length, passed: report.verify.checks.length - report.verify.failed.length } : undefined;
      await db.rpc("record_artifact", [ctx.tenantId, ctx.runId, ctx.workerId, "produto", `Site T1 v${state.version}`,
        `Commit ${commit.commitSha.slice(0, 12)}, ${man.length} arquivos; testes e verificações ${sandbox.kind === "e2b" ? "executados na E2B" : "SIMULADOS (sem execução real)"}.`,
        { ...carried, build_id: state.buildId, commit: commit.commitSha, artifact_hash: artifactHash(files), execution: sandbox.kind,
          documento: [
            { t: "h", text: "Site construído" },
            { t: "p", text: `Versão ${state.version}, commit ${commit.commitSha.slice(0, 12)}, ${man.length} arquivos. ${sandbox.kind === "e2b" ? "Testes e verificações executados na sandbox E2B." : "Execução SIMULADA: nenhum teste foi executado de verdade."}` },
            ...(v?.total ? [{ t: "fields", items: [{ label: "Verificações de conformidade", value: `${v.passed ?? 0} de ${v.total}` }] }] : []),
            ...((carried as { pendencias?: string[] }).pendencias?.length ? [{ t: "h", text: "Pendências antes de publicar" }, { t: "list", items: (carried as { pendencias: string[] }).pendencias }] : []),
          ] },
        sandbox.kind !== "e2b" || simulated, [], []]);
    }
    return { ...state, releaseId: r.release_id, commit: commit.commitSha };
  });

  const buildSteps: PhaseStep[] = [start];
  for (let i = 0; i <= maxFixes; i++) {
    buildSteps.push(execute);
    if (i < maxFixes) buildSteps.push(fix);
  }
  buildSteps.push(seal);

  // Edição do titular (input.publicar): aprovada nos testes, a versão nova vai ao ar pelo mesmo caminho do
  // botão; a anterior fica no ar até aqui e continua no histórico. Falha na hospedagem: implantação
  // "desconhecida" (reconciliar), nunca "no ar"; a construção continua aprovada.
  const publishStep: PhaseStep = step(db, [sbxTool], async (ctx, state) => {
    if (!state.passed || state.publish) return state;
    const pub = await db.rpc<{ status: string; release_id?: string; actor?: string; execution?: string }>("auto_publish_build", [ctx.tenantId, ctx.runId, ctx.workerId]);
    if (pub.status !== "autorizada" || !pub.release_id || !pub.actor) return { ...state, publish: pub.status };
    const real = realPublishEnabled() && pub.execution === "e2b";
    try {
      const out = await publishRelease(pool, { userId: pub.actor, email: null } as Actor, { tenantId: t.tenantId, companyId: t.companyId, role: "owner" } as Scope,
        pub.release_id, real ? hostingFor(false, pool) : new SimulatedHosting());
      return { ...state, publish: "publicado", url: "url" in out ? out.url ?? null : null };
    } catch (e) {
      return { ...state, publish: "falhou", publishError: e instanceof Error ? e.message.slice(0, 300) : "erro" };
    }
  });
  buildSteps.push(publishStep);

  // --- Prévia: reconstrói do pacote selado (hash conferido) com validade ------------
  const preview: PhaseStep = step(db, [sbxTool], async (ctx, state) => {
    const input = await runInput(pool, ctx);
    const buildId = String(input.buildId ?? "");
    const { rows: [b] } = await pool.query(
      "select id, artifact_hash, execution from public.builds where tenant_id = $1 and company_id = $2 and id = $3 and status = 'aprovado_nos_testes'",
      [ctx.tenantId, t.companyId, buildId]);
    if (!b) throw new Error("build_not_previewable");
    // Build da E2B nunca vira prévia simulada (aviso no lugar do site, registrado como ativa).
    if (b.execution === "e2b" && sandbox.kind !== "e2b") throw new Error("previa_real_indisponivel");
    const { rows } = await pool.query("select path, sha256, content from public.build_files where tenant_id = $1 and build_id = $2", [ctx.tenantId, buildId]);
    const files: Files = Object.fromEntries(rows.map((r) => [r.path, r.content]));
    if (rows.some((r) => sha256(r.content) !== r.sha256) || artifactHash(files) !== b.artifact_hash) throw new Error("integridade_do_pacote");
    const ttl = deps.previewTtlMs ?? 30 * 60_000;
    const reservation = await reserveSandbox(db, sandbox, ctx, `${ctx.runId}:preview`, ttl);
    let session: Awaited<ReturnType<typeof sandbox.create>>;
    try {
      session = await sandbox.create({ tenantId: ctx.tenantId, runId: ctx.runId, timeoutMs: ttl, allowOut: [] });
    } catch (e) {
      // Recusa ANTES de criar a sandbox (política, por exemplo): sem consumo; a reserva volta.
      if (reservation && e instanceof SandboxPolicyError) {
        await db.rpc("release_reservation", [ctx.tenantId, reservation, `sandbox_recusada: ${e.message}`]).catch(() => {});
      } else if (reservation) {
        await db.rpc("mark_reservation_unknown", [ctx.tenantId, reservation, { error: String(e).slice(0, 300) }]).catch(() => {});
      }
      throw e;
    }
    const setupToken = randomBytes(24).toString("base64url");
    try {
      await session.write(files, APP_ROOT);
      // Servidor desligado da conexão de quem o iniciou (nohup): o processo de comando em segundo plano da E2B
      // morria quando o worker que criou a prévia terminava (achado no teste real de 02/11/2026).
      await session.exec("mkdir -p data && nohup node server.mjs > data/server.log 2>&1 < /dev/null & echo iniciado", { cwd: APP_ROOT, timeoutMs: 15_000,
        env: { PORT: "3000", DATA_DIR: `${APP_ROOT}/data`, ADMIN_SETUP_TOKEN: setupToken, APP_SECRET: randomBytes(32).toString("hex"), HTTPS: "1" } });
      // Nada de sucesso sem evidência: a prévia só é registrada depois que o site responde dentro da sandbox.
      const health = await session.exec(`for i in $(seq 1 40); do node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && exit 0; sleep 0.25; done; exit 1`,
        { cwd: APP_ROOT, timeoutMs: 20_000 });
      if (health.exitCode !== 0) throw new Error("previa_sem_resposta: o site não respondeu na sandbox");
      const id = await db.rpc<string>("record_preview", [ctx.tenantId, ctx.runId, ctx.workerId, buildId, sandbox.kind, session.id,
        new Date(Date.now() + ttl).toISOString(), session.host(3000) ? `https://${session.host(3000)}` : null, session.trafficToken(), setupToken]);
      // A prévia fica no ar até a validade (a sandbox expira sozinha); conta-se o pior caso.
      if (reservation) await db.rpc("settle_reservation", [ctx.tenantId, reservation, String(e2bMicros(ttl)), { preview_id: id }]);
      else await db.rpc("record_simulated_usage", [ctx.tenantId, ctx.runId, "simulado:preview", { ttl_ms: ttl }]);
      // Aviso na conversa (D37): a entrega acessível tem link direto no painel.
      await db.rpc("post_agent_message", [ctx.tenantId, ctx.runId, ctx.workerId, "status",
        sandbox.kind === "e2b" ? `A prévia do site está disponível por ${Math.round(ttl / 60_000)} minutos. Abra em Site, no painel.`
          : "A prévia desta versão é simulada: não há servidor real para mostrar.",
        { preview_id: id, audience: "cliente" }, sandbox.kind !== "e2b", `preview:${id}`]).catch(() => {});
      return { ...state, previewId: id };
    } catch (e) {
      await session.kill().catch(() => {});
      throw e;
    }
  });

  return { discovery: { steps: [interpretStep] }, building: { steps: buildSteps }, reviewing: { steps: [preview] } };
}

/** Valores de segredos da plataforma que nunca podem aparecer num pacote. */
function platformSecrets(): string[] {
  return ["SUPABASE_SECRET_KEY", "DATABASE_URL", "E2B_API_KEY", "TRIGGER_SECRET_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]
    .map((k) => process.env[k] ?? "").filter((v) => v.length >= 12);
}
