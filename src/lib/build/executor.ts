import { randomBytes } from "node:crypto";
import type { Files } from "./package";
import type { SandboxProvider, SandboxSession } from "./sandbox";

// Executor do build (J1-05): roda o pacote numa sandbox isolada e devolve evidências
// vindas do executor (códigos de saída, contagens de testes, relatório de verificação),
// nunca da narrativa do modelo. A sandbox é SEMPRE encerrada aqui.

export const APP_ROOT = "/home/user/app";
const MIN_NODE = [22, 5];

export type StepReport = { name: string; exitCode: number; durationMs: number; output: string };
export type VerifyCheck = { id: string; rule: string; ok: boolean; detail: string };
export type ExecutionReport = {
  sandboxKind: "e2b" | "simulado";
  sandboxId: string;
  node: string | null;
  steps: StepReport[];
  tests: { passed: number; failed: number } | null;
  verify: { passed: boolean; checks: VerifyCheck[]; failed: string[] } | null;
  passed: boolean;
  failure: string | null;
  seconds: number;
};

const tail = (s: string, n = 4000) => (s.length > n ? `…${s.slice(-n)}` : s);

function parseNodeTest(out: string) {
  const pass = out.match(/ℹ pass (\d+)/) ?? out.match(/# pass (\d+)/);
  const fail = out.match(/ℹ fail (\d+)/) ?? out.match(/# fail (\d+)/);
  return pass && fail ? { passed: Number(pass[1]), failed: Number(fail[1]) } : null;
}

function parseVerify(out: string) {
  const last = out.trim().split("\n").pop() ?? "";
  try {
    const r = JSON.parse(last);
    if (typeof r.passed !== "boolean" || !Array.isArray(r.checks)) return null;
    return { passed: r.passed, checks: r.checks as VerifyCheck[], failed: (r.failed ?? []) as string[] };
  } catch {
    return null;
  }
}

/** Dependências a instalar: se houver, a rede libera só o registro npm (allowOut). */
function dependencyHosts(files: Files): string[] {
  const pkg = JSON.parse(files["package.json"] ?? "{}");
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length ? ["registry.npmjs.org"] : [];
}

export async function executePackage(provider: SandboxProvider, files: Files, opts: {
  tenantId: string; runId: string; timeoutMs?: number; onSession?: (s: SandboxSession) => Promise<void>;
}): Promise<ExecutionReport> {
  const t0 = Date.now();
  const steps: StepReport[] = [];
  const report: ExecutionReport = { sandboxKind: provider.kind, sandboxId: "", node: null, steps, tests: null, verify: null, passed: false, failure: null, seconds: 0 };
  let session: SandboxSession | null = null;
  try {
    session = await provider.create({ tenantId: opts.tenantId, runId: opts.runId, timeoutMs: opts.timeoutMs ?? 600_000, allowOut: dependencyHosts(files) });
    report.sandboxId = session.id;
    await opts.onSession?.(session);
    const run = async (name: string, cmd: string, timeoutMs: number, env?: Record<string, string>) => {
      const r = await session!.exec(cmd, { cwd: APP_ROOT, timeoutMs, env });
      steps.push({ name, exitCode: r.exitCode, durationMs: r.durationMs, output: tail(`${r.stdout}\n${r.stderr}`.trim()) });
      return r;
    };

    await session.write(files, APP_ROOT);

    const v = await run("runtime", "node --version", 15_000);
    report.node = v.stdout.trim() || null;
    const [maj, min] = (report.node ?? "").replace(/^v/, "").split(".").map(Number);
    if (v.exitCode !== 0 || !(maj > MIN_NODE[0] || (maj === MIN_NODE[0] && min >= MIN_NODE[1]))) {
      report.failure = `runtime incompatível: Node ${report.node ?? "ausente"} (o T1 exige ≥ ${MIN_NODE.join(".")}; usar o template E2B com Node 24)`;
      return report;
    }

    if (dependencyHosts(files).length) {
      // Sem scripts de instalação (postinstall etc.): só código das dependências permitidas.
      const i = await run("install", "npm ci --ignore-scripts --no-audit --no-fund", 300_000);
      if (i.exitCode !== 0) {
        report.failure = "instalação de dependências falhou";
        return report;
      }
    } else {
      steps.push({ name: "install", exitCode: 0, durationMs: 0, output: "sem dependências: nada a instalar" });
    }

    const t = await run("test", "npm test", 180_000);
    report.tests = parseNodeTest(`${t.stdout}\n${t.stderr}`);
    if (t.exitCode !== 0 || !report.tests || report.tests.failed > 0) {
      report.failure = `testes falharam (${report.tests ? `${report.tests.failed} falha(s)` : `saída ${t.exitCode}`})`;
      return report;
    }

    const setupToken = randomBytes(24).toString("base64url");
    const env = { PORT: "3000", DATA_DIR: `${APP_ROOT}/data`, ADMIN_SETUP_TOKEN: setupToken, APP_SECRET: randomBytes(32).toString("hex") };
    await session.startBackground("node server.mjs", { cwd: APP_ROOT, env });
    const ver = await run("verify", "node scripts/verify.mjs", 120_000, { BASE_URL: "http://127.0.0.1:3000", ADMIN_SETUP_TOKEN: setupToken });
    report.verify = parseVerify(ver.stdout);
    if (!report.verify) {
      report.failure = "relatório de verificação ausente ou inválido";
      return report;
    }
    if (!report.verify.passed || ver.exitCode !== 0) {
      report.failure = `verificações falharam: ${report.verify.failed.join(", ") || `saída ${ver.exitCode}`}`;
      return report;
    }
    report.passed = true;
    return report;
  } catch (e) {
    report.failure = `erro do executor: ${e instanceof Error ? e.message : String(e)}`;
    return report;
  } finally {
    report.seconds = Math.ceil((Date.now() - t0) / 1000);
    if (session) await session.kill().catch(() => {});
  }
}
