// Política de sandbox (§12.1). Evidência do spike: e2b@2.61.0 expõe
// allowInternetAccess e network.{allowOut, denyOut, dnsServers}; filtragem por
// domínio só vale para HTTP:80/TLS:443. Ver docs/spikes/e2b.md.

export type SandboxPolicy = {
  tenantId: string;
  runId: string;
  timeoutMs: number;
  /** Destinos permitidos (ex.: registro npm). Vazio = sem internet. */
  allowOut: string[];
  env?: Record<string, string>;
};

const SECRET_KEY = /(SECRET|TOKEN|PASSWORD|PRIVATE|API_?KEY|SERVICE_?ROLE|DATABASE_URL|SUPABASE|E2B|OPENAI|ANTHROPIC|META|GITHUB|VERCEL|TRIGGER)/i;
const SECRET_VALUE = /(sk-[A-Za-z0-9]|sk_live|eyJhbGciOi|ghp_|github_pat_|EAA[A-Za-z0-9]{10})/;
const MAX_TIMEOUT_MS = 30 * 60 * 1000;

export class SandboxPolicyError extends Error {}

/** Opções para Sandbox.create. Nega toda saída por padrão; nunca leva segredos. */
export function sandboxCreateOptions(p: SandboxPolicy) {
  for (const [k, v] of Object.entries(p.env ?? {})) {
    if (SECRET_KEY.test(k) || SECRET_VALUE.test(v)) throw new SandboxPolicyError(`variável proibida na sandbox: ${k}`);
  }
  for (const d of p.allowOut) {
    if (d === "*" || /^(\*\.)?[a-z]{2,}$/i.test(d)) throw new SandboxPolicyError(`allowOut amplo demais: ${d}`);
    if (/^(10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.0\.0\.0)/.test(d)) throw new SandboxPolicyError(`destino privado/metadata: ${d}`);
  }
  if (p.timeoutMs <= 0 || p.timeoutMs > MAX_TIMEOUT_MS) throw new SandboxPolicyError("timeout fora do limite");
  return {
    timeoutMs: p.timeoutMs,
    envs: p.env ?? {},
    metadata: { tenantId: p.tenantId, runId: p.runId },
    allowInternetAccess: p.allowOut.length > 0,
    network: p.allowOut.length > 0
      ? { allowOut: p.allowOut, denyOut: ["0.0.0.0/0"] }
      : { denyOut: ["0.0.0.0/0"] },
  };
}
