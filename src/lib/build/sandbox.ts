import { Sandbox } from "e2b";
import { sandboxCreateOptions } from "../integrations/sandbox/e2b";
import type { Files } from "./package";

// Porta de execução isolada (J1-05). Código do pacote só roda aqui, nunca no servidor
// da plataforma nem na máquina do fundador. Dois adaptadores:
//  - E2B (real): rede negada por padrão, sem segredos, tráfego da prévia exige token;
//  - Simulado: NÃO executa nada; devolve resultados roteirizados (testes e desenvolvimento).

export type ExecResult = { exitCode: number; stdout: string; stderr: string; durationMs: number };

export interface SandboxSession {
  readonly id: string;
  readonly kind: "e2b" | "simulado";
  /** Texto ou bytes (o vídeo leva áudio, fontes e imagens). */
  write(files: Files | Record<string, string | Uint8Array>, root: string): Promise<void>;
  /** Bytes de um arquivo da sandbox (ex.: o MP4 renderizado). Lança se não existir. */
  readFile(path: string): Promise<Buffer>;
  exec(cmd: string, opts: { cwd: string; timeoutMs: number; env?: Record<string, string> }): Promise<ExecResult>;
  startBackground(cmd: string, opts: { cwd: string; env?: Record<string, string> }): Promise<void>;
  /** Origem pública da porta (exige o token de tráfego quando a prévia é privada). */
  host(port: number): string | null;
  trafficToken(): string | null;
  kill(): Promise<void>;
}

export interface SandboxProvider {
  readonly kind: "e2b" | "simulado";
  create(opts: { tenantId: string; runId: string; timeoutMs: number; allowOut: string[] }): Promise<SandboxSession>;
  killById(id: string): Promise<void>;
}

/** Tarifa pública E2B (26/10/2026): US$ 0,000046/s para 2 vCPU + 4 GiB = 46 micros/s. */
export { E2B_MICROS_PER_SECOND } from "./preview-offer";

// Template E2B com Node 24 (o T1 exige Node ≥ 22.5). Construído só com autorização:
// `Template().fromNodeImage("24")` + `Template.build(template, { alias: E2B_TEMPLATE })`.
const E2B_TEMPLATE = process.env.ADREMAI_E2B_TEMPLATE || undefined;

export class E2BSandboxProvider implements SandboxProvider {
  readonly kind = "e2b" as const;
  /** `template`: alias de outro template (ex.: o de render de vídeo); sem ele, o do T1. */
  constructor(private readonly template: string | undefined = E2B_TEMPLATE) {}

  async create(opts: { tenantId: string; runId: string; timeoutMs: number; allowOut: string[] }): Promise<SandboxSession> {
    const base = sandboxCreateOptions({ tenantId: opts.tenantId, runId: opts.runId, timeoutMs: opts.timeoutMs, allowOut: opts.allowOut });
    const createOpts = { ...base, network: { ...base.network, allowPublicTraffic: false } };
    const sbx = this.template ? await Sandbox.create(this.template, createOpts) : await Sandbox.create(createOpts);
    return {
      id: sbx.sandboxId,
      kind: "e2b",
      async write(files, root) {
        await sbx.files.write(Object.entries(files).map(([path, data]) => ({ path: `${root}/${path}`,
          data: typeof data === "string" ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer })));
      },
      async readFile(path) {
        return Buffer.from(await sbx.files.read(path, { format: "bytes" }));
      },
      async exec(cmd, o) {
        const t0 = Date.now();
        try {
          const r = await sbx.commands.run(cmd, { cwd: o.cwd, timeoutMs: o.timeoutMs, envs: o.env });
          return { exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr, durationMs: Date.now() - t0 };
        } catch (e) {
          const x = e as { exitCode?: number; stdout?: string; stderr?: string; message?: string };
          if (typeof x.exitCode === "number") return { exitCode: x.exitCode, stdout: x.stdout ?? "", stderr: x.stderr ?? "", durationMs: Date.now() - t0 };
          return { exitCode: 124, stdout: "", stderr: `falha de execução: ${x.message ?? String(e)}`, durationMs: Date.now() - t0 };
        }
      },
      async startBackground(cmd, o) {
        await sbx.commands.run(cmd, { cwd: o.cwd, envs: o.env, background: true });
      },
      host: (port) => sbx.getHost(port),
      trafficToken: () => sbx.trafficAccessToken ?? null,
      kill: async () => {
        await sbx.kill();
      },
    };
  }

  async killById(id: string) {
    const sbx = await Sandbox.connect(id).catch(() => null);
    await sbx?.kill();
  }
}

/** Roteiro do adaptador simulado: comando (regex) → resultados em ordem (o último se repete). */
export type Script = { match: RegExp; results: Partial<ExecResult>[] }[];

export class SimulatedSandboxProvider implements SandboxProvider {
  readonly kind = "simulado" as const;
  readonly log: { id: string; event: string; detail?: string }[] = [];
  readonly live = new Set<string>();
  private n = 0;
  /** Contagem por regra do roteiro, compartilhada entre sandboxes (tentativas sucessivas). */
  private readonly counters = new Map<number, number>();
  /** `outputs`: arquivos que a sandbox simulada "produziu" (caminho absoluto → bytes), lidos por readFile. */
  constructor(readonly script: Script = [], readonly outputs: Record<string, Buffer> = {}) {}

  async create(opts: { tenantId: string; runId: string; timeoutMs: number; allowOut: string[] }): Promise<SandboxSession> {
    const id = `sim-${++this.n}`;
    this.live.add(id);
    this.log.push({ id, event: "create", detail: JSON.stringify({ allowOut: opts.allowOut, timeoutMs: opts.timeoutMs }) });
    const { counters, live, log, script, outputs } = this;
    return {
      id, kind: "simulado",
      async write(files, root) {
        log.push({ id, event: "write", detail: `${Object.keys(files).length} arquivos em ${root}` });
      },
      async readFile(path) {
        log.push({ id, event: "read", detail: path });
        const b = outputs[path];
        if (!b) throw new Error(`arquivo inexistente na sandbox simulada: ${path}`);
        return b;
      },
      async exec(cmd, o) {
        log.push({ id, event: "exec", detail: cmd });
        if (!live.has(id)) return { exitCode: 137, stdout: "", stderr: "sandbox encerrada", durationMs: 0 };
        const i = script.findIndex((s) => s.match.test(cmd));
        if (i < 0) return { exitCode: 0, stdout: "", stderr: "", durationMs: 1 };
        const k = counters.get(i) ?? 0;
        counters.set(i, k + 1);
        const r = script[i].results[Math.min(k, script[i].results.length - 1)];
        void o;
        return { exitCode: r.exitCode ?? 0, stdout: r.stdout ?? "", stderr: r.stderr ?? "", durationMs: r.durationMs ?? 1 };
      },
      async startBackground(cmd) {
        log.push({ id, event: "background", detail: cmd });
      },
      host: () => null,
      trafficToken: () => null,
      kill: async () => {
        live.delete(id);
        log.push({ id, event: "kill" });
      },
    };
  }

  async killById(id: string) {
    this.live.delete(id);
    this.log.push({ id, event: "kill" });
  }
}

/** Relatório de verificação aprovado (forma do verify.mjs), para roteiros simulados. */
export function simulatedVerifyOk(): string {
  return JSON.stringify({ passed: true, total: 2, failed: [], simulated: true,
    checks: [{ id: "F-HOME", rule: "funcional", ok: true, detail: "simulado" }, { id: "C-HEADERS", rule: "LGPD-SEG", ok: true, detail: "simulado" }] });
}
