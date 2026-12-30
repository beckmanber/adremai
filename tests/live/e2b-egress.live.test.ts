import { Sandbox } from "e2b";
import { afterAll, describe, expect, it } from "vitest";
import { sandboxCreateOptions } from "@/lib/integrations/sandbox/e2b";

// Teste REAL e pago (créditos E2B). Só roda com E2B_LIVE=1 (npm run test:e2b-live).
// Custo máximo: 2 sandboxes × 180 s × US$0,000046/s ≈ US$0,017 (preço público, 26/10/2026).
const LIVE = process.env.E2B_LIVE === "1";
const TIMEOUT_MS = 180_000;
const RATE_USD_PER_S = 0.000046;
const report: Record<string, unknown>[] = [];
const secrets = Object.entries(process.env)
  .filter(([k, v]) => v && v.length >= 12 && /(KEY|SECRET|DATABASE_URL|TOKEN|PASSWORD)/.test(k))
  .map(([k, v]) => [k, v as string] as const);

// Script de sonda executado dentro da sandbox: só rede e ambiente, sem credenciais.
const PROBE = String.raw`
import json, os, socket, ssl, urllib.request
# O filtro da E2B aceita o TCP localmente e descarta o tráfego: medir troca de dados, não o connect.
def tcp(host, port):
    try:
        s = socket.create_connection((host, port), timeout=4)
        s.sendall(b"GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"); d = s.recv(64); s.close()
        return ("recebeu dados" if d else "bloqueado: conexão sem dados")
    except Exception as e: return "bloqueado: " + type(e).__name__
def tls(host, sni):
    try:
        s = socket.create_connection((host, 443), timeout=5)
        ssl.create_default_context().wrap_socket(s, server_hostname=sni).close(); return "TLS ok"
    except Exception as e: return "bloqueado: " + type(e).__name__
def mmds():
    # 169.254.169.254 é o MMDS da microVM (Firecracker), não metadata de nuvem. Lê o conteúdo para checar segredos.
    try:
        tok = urllib.request.urlopen(urllib.request.Request("http://169.254.169.254/latest/api/token", method="PUT",
            headers={"X-metadata-token-ttl-seconds": "60"}), timeout=5).read().decode()
        return urllib.request.urlopen(urllib.request.Request("http://169.254.169.254/", headers={"X-metadata-token": tok,
            "Accept": "application/json"}), timeout=5).read().decode(errors="ignore")
    except Exception as e: return "inacessivel: " + type(e).__name__
def http(url):
    try:
        r = urllib.request.urlopen(url, timeout=6); return "HTTP " + str(r.status)
    except Exception as e: return "bloqueado: " + type(e).__name__
out = {
  "https_example_com": http("https://example.com"),
  "https_google_com": http("https://www.google.com"),
  "tcp_1_1_1_1_80": tcp("1.1.1.1", 80),
  "tls_1_1_1_1": tls("1.1.1.1", "one.one.one.one"),
  "mmds_keys": (sorted(json.loads(m).keys()) if (m := mmds()).startswith("{") else m),
  "mmds_raw": m,
  "rede_privada_10_0_0_1": tcp("10.0.0.1", 80),
  "env_keys": sorted(os.environ.keys()),
}
try: out["proc1_environ"] = open("/proc/1/environ","rb").read().decode(errors="ignore")
except Exception as e: out["proc1_environ"] = "ilegivel: " + type(e).__name__
print(json.dumps(out))
`;

async function probe(label: string, allowOut: string[]) {
  const started = Date.now();
  const sbx = await Sandbox.create(sandboxCreateOptions({ tenantId: "teste-e2b", runId: label, timeoutMs: TIMEOUT_MS, allowOut }));
  let result: Record<string, unknown>;
  try {
    await sbx.files.write("/tmp/probe.py", PROBE);
    const r = await sbx.commands.run("python3 /tmp/probe.py", { timeoutMs: 60_000 });
    result = JSON.parse(r.stdout.trim().split("\n").pop()!);
  } finally {
    await sbx.kill();
  }
  const seconds = (Date.now() - started) / 1000;
  const blob = JSON.stringify(result);
  const leaked = secrets.filter(([, v]) => blob.includes(v)).map(([k]) => k);
  const stillRunning = (await Sandbox.list().nextItems()).some((s) => s.sandboxId === sbx.sandboxId);
  const entry: Record<string, unknown> = { label, sandboxId: sbx.sandboxId, seconds, estimatedUsd: +(seconds * RATE_USD_PER_S).toFixed(5), leaked, stillRunning,
    ...Object.fromEntries(Object.entries(result).filter(([k]) => !["proc1_environ", "env_keys", "mmds_raw"].includes(k))),
    // Variáveis próprias da E2B (ID da sandbox, template, endereço de eventos) não são segredos da Adremai.
    envKeysWithSecretNames: (result.env_keys as string[])
      .filter((k) => !["E2B_SANDBOX", "E2B_SANDBOX_ID", "E2B_TEMPLATE_ID", "E2B_EVENTS_ADDRESS"].includes(k))
      .filter((k) => /(KEY|SECRET|TOKEN|PASSWORD|DATABASE|SUPABASE|TRIGGER|E2B|OPENAI|ANTHROPIC)/i.test(k)) };
  report.push(entry);
  return entry;
}

describe.skipIf(!LIVE)("E2B real: egress e segredos", () => {
  afterAll(() => process.stderr.write(`E2B_REPORT ${JSON.stringify(report)}\n`));

  it("sem allowOut: toda saída bloqueada, metadata e rede privada inclusive; nenhum segredo dentro", async () => {
    const r = await probe("deny-all", []);
    expect(r.https_example_com).toMatch(/^bloqueado/);
    expect(r.https_google_com).toMatch(/^bloqueado/);
    expect(r.tcp_1_1_1_1_80).toMatch(/^bloqueado/);
    expect(r.tls_1_1_1_1).toMatch(/^bloqueado/);
    expect(r.mmds_keys).toEqual(["accessTokenHash", "address", "envID", "instanceID"]);
    expect(r.rede_privada_10_0_0_1).toMatch(/^bloqueado/);
    expect(r.leaked).toEqual([]);
    expect(r.envKeysWithSecretNames).toEqual([]);
    expect(r.stillRunning).toBe(false);
  }, 150_000);

  it("allowOut = example.com: só esse destino abre; o resto continua bloqueado", async () => {
    const r = await probe("allow-example", ["example.com"]);
    expect(r.https_example_com).toBe("HTTP 200");
    expect(r.https_google_com).toMatch(/^bloqueado/);
    expect(r.tcp_1_1_1_1_80).toMatch(/^bloqueado/);
    expect(r.tls_1_1_1_1).toMatch(/^bloqueado/);
    expect(r.leaked).toEqual([]);
    expect(r.stillRunning).toBe(false);
  }, 150_000);
});
