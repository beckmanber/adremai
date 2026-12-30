import { createHmac } from "node:crypto";
import type pg from "pg";
import type { DeployAdapter } from "./deploy";

// Hospedagem real dos sites no Fly.io (ADR 0031; proteções no ADR 0032). Um app por site (adremai-s-<rótulo>), sem IP público: o tráfego
// chega só pelo roteador adremai-sites (certificado *.adremai.site), por fly-replay. Cada app tem uma máquina
// shared-cpu-1x/256 MB em São Paulo com um volume de 1 GB para o SQLite, desligada sem visita (autostop) e ligada
// pelo proxy quando alguém abre o site (autostart). Os arquivos da versão aprovada vão na configuração da máquina.
// Só servidor: usa FLY_API_TOKEN (organização) e SITES_SECRET (deriva o segredo de cada site).

const API = "https://api.machines.dev/v1";
const SITE_APP_PREFIX = "adremai-s-";
const IMAGE = "node:24-alpine";
const ROOT = "/app";

type FlyFetch = (url: string, init?: RequestInit) => Promise<Response>;
export type FlyOptions = {
  token: string; org: string; region: string; baseDomain: string; secret: string;
  /** Origens do painel que podem mostrar o site na aba Site (FRAME_ANCESTORS do T1; o T1 valida de novo). */
  embedOrigins?: string[];
  /** Arquivos da versão (caminho → conteúdo de texto). */
  files: (releaseId: string) => Promise<Record<string, string>>;
  /** Rótulo estável do site da empresa (company_sites.slug). */
  slug: (companyId: string) => Promise<string>;
  fetch?: FlyFetch;
  /** Espera entre consultas de estado (testes usam 0). */
  pollMs?: number;
};

export class FlyHosting implements DeployAdapter {
  readonly simulated = false;
  constructor(private o: FlyOptions) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T | null; error: string | null }> {
    const r = await (this.o.fetch ?? fetch)(`${API}${path}`, {
      method, headers: { authorization: `Bearer ${this.o.token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000),
    });
    const text = await r.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    const err = r.ok ? null : ((data as { error?: string } | null)?.error ?? `HTTP ${r.status}`);
    return { status: r.status, data: r.ok ? (data as T) : null, error: err };
  }

  private must<T>(r: { data: T | null; error: string | null }, what: string): T {
    if (r.error || r.data === null) throw new Error(`fly ${what}: ${r.error ?? "sem resposta"}`);
    return r.data;
  }

  appName(slug: string) { return `${SITE_APP_PREFIX}${slug}`; }

  /** Segredo estável do site (sessões do painel do titular sobrevivem a novas versões). */
  appSecret(companyId: string) { return createHmac("sha256", this.o.secret).update(`app-secret:${companyId}`).digest("hex"); }

  async deploy(i: { companyId: string; releaseId: string; commit: string; artifactHash: string }) {
    const slug = await this.o.slug(i.companyId);
    const app = this.appName(slug);
    // App: cria; se já existe (repetição), confere que é da nossa organização.
    const created = await this.call("POST", "/apps", { app_name: app, org_slug: this.o.org });
    if (created.error) {
      const got = this.must(await this.call<{ organization?: { slug?: string } }>("GET", `/apps/${app}`), "app");
      if (got.organization?.slug && got.organization.slug !== this.o.org) throw new Error("fly app: nome em uso por outra organização");
    }
    // Volume dos dados (um só, reaproveitado entre versões).
    const vols = this.must(await this.call<{ id: string; name: string; state: string }[]>("GET", `/apps/${app}/volumes`), "volumes")
      .filter((v) => v.name === "dados" && v.state !== "destroyed");
    const volume = vols[0]?.id ?? this.must(await this.call<{ id: string }>("POST", `/apps/${app}/volumes`, { name: "dados", region: this.o.region, size_gb: 1 }), "volume").id;

    const files = await this.o.files(i.releaseId);
    if (!files["server.mjs"]) throw new Error("pacote sem server.mjs");
    const config = {
      image: IMAGE,
      init: { cmd: ["node", `${ROOT}/server.mjs`] },
      env: { PORT: "3000", DATA_DIR: "/data", HTTPS: "1", NODE_ENV: "production", TRUSTED_CLIENT_IP_HEADER: "x-adremai-client-ip", SITE_HOSTS: `${slug}.${this.o.baseDomain}`, APP_SECRET: this.appSecret(i.companyId), ADREMAI_RELEASE: i.releaseId,
        ...(this.o.embedOrigins?.length ? { FRAME_ANCESTORS: this.o.embedOrigins.join(" ") } : {}) },
      files: Object.entries(files).map(([path, content]) => ({ guest_path: `${ROOT}/${path}`, raw_value: Buffer.from(content, "utf8").toString("base64") })),
      mounts: [{ volume, path: "/data" }],
      // Teto de requisições simultâneas por máquina: acima do suave o proxy segura a fila; acima do rígido, recusa.
      services: [{ protocol: "tcp", internal_port: 3000, autostop: "stop", autostart: true, min_machines_running: 0,
        concurrency: { type: "requests", soft_limit: 40, hard_limit: 60 },
        ports: [{ port: 80, handlers: ["http"] }, { port: 443, handlers: ["tls", "http"] }] }],
      guest: { cpu_kind: "shared", cpus: 1, memory_mb: 256 },
      restart: { policy: "on-failure", max_retries: 3 },
      metadata: { adremai_company: i.companyId, adremai_release: i.releaseId },
    };
    const machines = this.must(await this.call<{ id: string; name: string }[]>("GET", `/apps/${app}/machines`), "máquinas");
    const current = machines.find((m) => m.name === "site");
    const m = current
      ? this.must(await this.call<{ id: string; instance_id: string }>("POST", `/apps/${app}/machines/${current.id}`, { config, region: this.o.region }), "atualizar máquina")
      : this.must(await this.call<{ id: string; instance_id: string }>("POST", `/apps/${app}/machines`, { name: "site", region: this.o.region, config }), "criar máquina");
    // Confirmação do destino: a máquina precisa iniciar com esta configuração.
    let waited = await this.call("GET", `/apps/${app}/machines/${m.id}/wait?state=started&timeout=60${m.instance_id ? `&instance_id=${m.instance_id}` : ""}`);
    if (waited.error) {
      // Máquina desligada pelo autostop continua desligada depois da atualização (visto em 27/11/2026: "currently
      // stopped"): liga a mesma máquina, já com a configuração nova, e espera de novo.
      const st = await this.call<{ state?: string }>("GET", `/apps/${app}/machines/${m.id}`);
      if (st.data?.state === "stopped" || st.data?.state === "suspended") {
        const started = await this.call("POST", `/apps/${app}/machines/${m.id}/start`);
        if (!started.error) waited = await this.call("GET", `/apps/${app}/machines/${m.id}/wait?state=started&timeout=60`);
      }
    }
    if (waited.error) throw new Error(`fly máquina não iniciou: ${waited.error}`);
    return { url: `https://${slug}.${this.o.baseDomain}/`, remoteId: app };
  }

  async remove(i: { remoteId: string | null }) {
    if (!i.remoteId || !i.remoteId.startsWith(SITE_APP_PREFIX)) return;
    const r = await this.call("DELETE", `/apps/${i.remoteId}?force=true`);
    if (r.error && r.status !== 404) throw new Error(`fly remover: ${r.error}`);
  }
}

/** Hospedagem real configurada no servidor, ou null (publicação real indisponível). */
export function flyHostingFromEnv(pool: pg.Pool, env: Record<string, string | undefined> = process.env): FlyHosting | null {
  const { FLY_API_TOKEN: token, FLY_ORG: org, SITES_SECRET: secret, SITES_BASE_DOMAIN: base } = env;
  if (!token || !org || !secret || secret.length < 32 || !base) return null;
  return new FlyHosting({
    token, org, secret, baseDomain: base, region: env.SITES_REGION ?? "gru", embedOrigins: embedOriginsFromEnv(env),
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

/**
 * Origens do painel do Adremai que podem emoldurar os sites (SITES_EMBED_ORIGINS, separadas por espaço ou
 * vírgula). Mesma regra do T1: só https sem caminho, ou localhost/127.0.0.1 com porta (painel local).
 */
export function embedOriginsFromEnv(env: Record<string, string | undefined> = process.env): string[] {
  return String(env.SITES_EMBED_ORIGINS ?? "").split(/[\s,]+/).filter(Boolean)
    .filter((o) => /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?$/i.test(o)
      || /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(o))
    .slice(0, 5);
}
