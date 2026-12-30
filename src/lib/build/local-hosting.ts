import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import type pg from "pg";
import type { DeployAdapter } from "./deploy";

// Hospedagem LOCAL dos sites (fundador, 11/12/2026: "deixar o site local como se fosse publicado" enquanto o Fly
// não tem cartão). Só no app de desenvolvimento, com SITES_LOCAL_HOSTING=1; em produção nunca é escolhida.
// Mesmo pacote e mesmo servidor T1 que iriam para o Fly, rodando em http://localhost:<porta>/ como processo
// próprio (sobrevive a reinícios do app, não a reinícios do computador). Arquivos em .sites-local/ (fora do git).

const ROOT = resolve(process.cwd(), ".sites-local");
const PORTS = join(ROOT, "ports.json");

export const localHostingEnabled = (env: Record<string, string | undefined> = process.env) =>
  env.NODE_ENV !== "production" && env.SITES_LOCAL_HOSTING === "1";

function readPorts(): Record<string, number> {
  try { return JSON.parse(readFileSync(PORTS, "utf8")); } catch { return {}; }
}

function portFor(slug: string, base: number): number {
  const ports = readPorts();
  if (ports[slug]) return ports[slug];
  const used = new Set(Object.values(ports));
  let p = base;
  while (used.has(p)) p++;
  ports[slug] = p;
  writeFileSync(PORTS, JSON.stringify(ports, null, 1));
  return p;
}

function stop(pidFile: string) {
  if (!existsSync(pidFile)) return;
  const pid = Number(readFileSync(pidFile, "utf8"));
  if (Number.isInteger(pid) && pid > 0) { try { process.kill(pid, "SIGTERM"); } catch { /* já parado */ } }
  rmSync(pidFile, { force: true });
}

async function waitHealthy(url: string, ms = 20_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { if ((await fetch(`${url}healthz`, { signal: AbortSignal.timeout(2_000) })).ok) return; } catch { /* subindo */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("hospedagem local: o site não respondeu /healthz");
}

export class LocalHosting implements DeployAdapter {
  // Conta como publicação de verdade no painel (o site está de fato servindo), mas só neste computador.
  readonly simulated = false;
  constructor(private o: { secret: string; basePort: number; panelOrigin: string;
    files: (releaseId: string) => Promise<Record<string, string>>; slug: (companyId: string) => Promise<string> }) {}

  async deploy(i: { companyId: string; releaseId: string }) {
    const slug = await this.o.slug(i.companyId);
    if (!/^[a-z0-9-]{1,63}$/.test(slug)) throw new Error("hospedagem local: rótulo inválido");
    mkdirSync(ROOT, { recursive: true });
    const port = portFor(slug, this.o.basePort);
    const appDir = join(ROOT, slug, "app");
    const dataDir = join(ROOT, slug, "dados");
    const pidFile = join(ROOT, slug, "pid");
    stop(pidFile);
    rmSync(appDir, { recursive: true, force: true });
    const files = await this.o.files(i.releaseId);
    if (!files["server.mjs"]) throw new Error("pacote sem server.mjs");
    for (const [path, content] of Object.entries(files)) {
      const dest = resolve(appDir, path);
      if (!dest.startsWith(appDir + sep)) throw new Error("hospedagem local: caminho fora do pacote");
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, content, "utf8");
    }
    mkdirSync(dataDir, { recursive: true });
    const log = openSync(join(ROOT, slug, "site.log"), "a");
    const child = spawn(process.execPath, ["server.mjs"], {
      cwd: appDir, detached: true, stdio: ["ignore", log, log],
      // Ambiente mínimo: nenhum segredo da plataforma passa para o site.
      env: { PATH: process.env.PATH ?? "", PORT: String(port), DATA_DIR: dataDir, HTTPS: "0", NODE_ENV: "production",
        SITE_HOSTS: "localhost,127.0.0.1", ADREMAI_RELEASE: i.releaseId, FRAME_ANCESTORS: this.o.panelOrigin,
        APP_SECRET: createHmac("sha256", this.o.secret).update(`app-secret:${i.companyId}`).digest("hex") },
    });
    child.unref();
    closeSync(log);
    if (!child.pid) throw new Error("hospedagem local: o processo não iniciou");
    writeFileSync(pidFile, String(child.pid));
    const url = `http://localhost:${port}/`;
    await waitHealthy(url);
    return { url, remoteId: `local:${slug}` };
  }

  async remove(i: { remoteId: string | null }) {
    // Site publicado em outro lugar (Fly): não é desta hospedagem; falhar evita marcar "retirado" sem ter retirado.
    const slug = i.remoteId?.startsWith("local:") ? i.remoteId.slice(6) : null;
    if (!slug || !/^[a-z0-9-]{1,63}$/.test(slug)) throw new Error("hospedagem local: site não publicado aqui");
    stop(join(ROOT, slug, "pid"));
    rmSync(join(ROOT, slug, "app"), { recursive: true, force: true });
  }
}

export function localHostingFromEnv(pool: pg.Pool, env: Record<string, string | undefined> = process.env): LocalHosting | null {
  if (!localHostingEnabled(env)) return null;
  const secret = env.SITES_SECRET;
  if (!secret || secret.length < 32) return null;
  return new LocalHosting({
    secret, basePort: Number(env.SITES_LOCAL_PORT ?? 4100), panelOrigin: env.SITES_LOCAL_PANEL_ORIGIN ?? "http://localhost:3000",
    files: async (releaseId) => {
      const { rows } = await pool.query<{ path: string; content: string }>(
        "select f.path, f.content from public.releases r join public.build_files f on f.build_id = r.build_id and f.tenant_id = r.tenant_id where r.id = $1", [releaseId]);
      return Object.fromEntries(rows.map((r) => [r.path, r.content]));
    },
    slug: async (companyId) => {
      const { rows: [r] } = await pool.query<{ slug: string | null }>(
        "select app_private.ensure_site_slug(c.tenant_id, c.id) as slug from public.companies c where c.id = $1", [companyId]);
      if (!r?.slug) throw new Error("empresa sem rótulo de site (nome ainda não definido)");
      return r.slug;
    },
  });
}
