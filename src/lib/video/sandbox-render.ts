import type { SandboxProvider, SandboxSession } from "../build/sandbox";
import type { OverflowReport } from "./brand";
import type { RenderFiles } from "./render-package";

// Render na E2B (design de 11/12/2026): código gerado só roda aqui, sem rede (allowOut vazio) e sem segredos
// (sandboxCreateOptions recusa). Sai só o MP4 e o relatório de estouro. A sandbox morre sempre, no finally.
// O template (e2b/video-render) já traz Remotion, Chrome e ffmpeg em /app; o pacote vai para /app/job.

export const JOB_DIR = "/app/job";

export type SandboxRenderResult =
  | { ok: true; mp4: Buffer; overflow: OverflowReport; seconds: number }
  | { ok: false; reason: "timeout" | "render_falhou" | "sem_saida"; log: string };

const tail = (s: string) => s.slice(-4000);

export async function renderInSandbox(p: SandboxProvider, files: RenderFiles,
  opts: { tenantId: string; runId: string; timeoutMs: number }): Promise<SandboxRenderResult> {
  let s: SandboxSession | null = null;
  const t0 = Date.now();
  try {
    s = await p.create({ tenantId: opts.tenantId, runId: opts.runId, timeoutMs: opts.timeoutMs, allowOut: [] });
    await s.write(files, JOB_DIR);
    const r = await s.exec("node render.mjs", { cwd: JOB_DIR, timeoutMs: Math.max(1000, opts.timeoutMs - 30_000) });
    if (r.exitCode === 124) return { ok: false, reason: "timeout", log: tail(r.stderr) };
    if (r.exitCode !== 0) return { ok: false, reason: "render_falhou", log: tail(`${r.stdout}\n${r.stderr}`) };
    let mp4: Buffer;
    try { mp4 = await s.readFile(`${JOB_DIR}/out.mp4`); } catch { return { ok: false, reason: "sem_saida", log: tail(r.stdout) }; }
    let overflow: OverflowReport;
    try { overflow = JSON.parse((await s.readFile(`${JOB_DIR}/qa.json`)).toString("utf8")) as OverflowReport; }
    catch { return { ok: false, reason: "sem_saida", log: "sem relatório de estouro (qa.json)" }; }
    return { ok: true, mp4, overflow, seconds: (Date.now() - t0) / 1000 };
  } finally {
    await s?.kill().catch(() => undefined);
  }
}
