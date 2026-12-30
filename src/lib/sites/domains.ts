import { createHmac } from "node:crypto";
import { resolveCname } from "node:dns/promises";
import type pg from "pg";
import { z } from "zod";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import type { DnsRecord, SiteDomain } from "../app/site-domain";
import { callFn } from "../server/db";

// Endereço dos sites dos clientes (ADR 0030, sobre D45/ADR 0026). O banco guarda o rótulo estável da empresa e os
// domínios próprios; o domínio-base vem do ambiente do servidor; a hospedagem que serve os sites entra por um
// adaptador (DomainHosting). Sem adaptador configurado, conectar domínio próprio falha fechado.

/** Domínio-base dos sites: adremai.site (comprado em 25/11/2026). Sem SITES_BASE_DOMAIN no ambiente, só reservado. */
const INTENDED_BASE = "adremai.site";

export function sitesBaseDomain(env: Record<string, string | undefined> = process.env): string | null {
  const v = env.SITES_BASE_DOMAIN?.trim().toLowerCase().replace(/\.$/, "");
  return v && /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v) ? v : null;
}

/** Domínios que nunca são de cliente: o dos sites, o da plataforma e o da prévia privada. */
export function reservedSuffixes(env: Record<string, string | undefined> = process.env): string[] {
  const out = new Set([INTENDED_BASE, "adremai.com", "invalid", "localhost", "example", "test"]);
  const base = sitesBaseDomain(env);
  if (base) out.add(base);
  for (const u of [env.PREVIEW_ORIGIN, env.APP_ORIGIN]) {
    try { if (u) out.add(new URL(u).hostname); } catch { /* ignora */ }
  }
  return [...out];
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Host digitado pelo fundador → hostname normalizado (minúsculas, punycode, sem ponto final). Lança AppError. */
export function normalizeHost(raw: string, what: "domínio" | "zona" = "domínio"): string {
  const v = raw.trim().toLowerCase().replace(/\.$/, "");
  const bad = () => new AppError(400, "dominio_invalido", what === "zona" ? "Informe o nome da zona DNS, como suaempresa.com.br." : "Digite apenas o domínio, como www.suaempresa.com.br.");
  if (!v || v.length > 253 || /[\s/:@?#%\\*]/.test(v)) throw bad();
  let host: string;
  try { host = new URL(`https://${v}`).hostname; } catch { throw bad(); }
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !/^[a-z]/.test(labels.at(-1)!) || /^\d+$/.test(labels.at(-1)!)) throw bad();
  return host;
}

export type HostStatus = { ownership: boolean; dns: boolean; tls: boolean; records: DnsRecord[]; error: string | null };

/** Hospedagem dos sites, do ponto de vista dos domínios próprios. */
export interface DomainHosting {
  readonly id: string;
  /** "teste": valores fictícios, só fora de produção. */
  readonly mode: "live" | "teste";
  /** Associa o host ao serviço e devolve os registros exigidos para ESTE host. Idempotente. */
  register(i: { host: string; zone: string }): Promise<{ ref: string; records: DnsRecord[] }>;
  /** Estado no provedor: propriedade, apontamento e certificado. */
  status(i: { host: string; zone: string; ref: string | null }): Promise<HostStatus>;
  /** Desassocia. Idempotente: host que já não existe no provedor conta como removido. */
  remove(i: { host: string; ref: string | null }): Promise<void>;
}

/** Nome do registro relativo à zona ("@" para a própria zona). */
export function relativeName(host: string, zone: string): string {
  return host === zone ? "@" : host.slice(0, -(zone.length + 1));
}

/**
 * Hospedagem de TESTE: registros com destinos reservados para documentação (192.0.2.0/24, RFC 5737; .invalid, RFC 2606)
 * e prova de propriedade determinística. Nunca confirma sozinha: a confirmação só vem pela ação "simular", que o
 * serviço aceita apenas neste modo, e este modo não existe em produção.
 */
export class TestDomainHosting implements DomainHosting {
  readonly id = "teste";
  readonly mode = "teste" as const;
  private records(host: string, zone: string): DnsRecord[] {
    const name = relativeName(host, zone);
    const token = createHmac("sha256", "adremai-dominio-teste").update(host).digest("hex").slice(0, 32);
    return [
      { purpose: "Apontamento do site", type: name === "@" ? "A" : "CNAME", name, value: name === "@" ? "192.0.2.10" : "sites-teste.adremai.invalid", ttl: "Automático" },
      { purpose: "Confirmação de propriedade", type: "TXT", name: name === "@" ? "_adremai" : `_adremai.${name}`, value: `adremai-teste=${token}`, ttl: "Automático" },
    ];
  }
  async register(i: { host: string; zone: string }) { return { ref: `teste:${i.host}`, records: this.records(i.host, i.zone) }; }
  async status(i: { host: string; zone: string }): Promise<HostStatus> {
    return { ownership: false, dns: false, tls: false, records: this.records(i.host, i.zone), error: null };
  }
  async remove() { /* nada foi registrado fora do Adremai */ }
}

type CfFetch = (url: string, init?: RequestInit) => Promise<Response>;
type CfHostname = {
  id: string; hostname: string; status: string;
  ownership_verification?: { type?: string; name?: string; value?: string };
  ssl?: { status?: string; validation_records?: { txt_name?: string; txt_value?: string }[]; validation_errors?: { message?: string }[] };
  verification_errors?: string[];
};

/**
 * Cloudflare for SaaS (zona adremai.site): cada domínio de cliente vira um "custom hostname" com certificado DV
 * validado por TXT. O cliente aponta um CNAME para SITES_CNAME_TARGET (registro proxied na zona, que aponta para a
 * origem dos sites). Domínio raiz: a Cloudflare não aceita registro A para o alvo; o provedor do cliente precisa
 * de CNAME na raiz (CNAME flattening/ALIAS). Documentação oficial consultada em 25/11/2026.
 */
export class CloudflareSaasHosting implements DomainHosting {
  readonly id = "cloudflare";
  readonly mode = "live" as const;
  constructor(private o: { token: string; zoneId: string; target: string; fetch?: CfFetch; resolve?: (h: string) => Promise<string[]> }) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<{ status: number; result: T | null; error: string | null }> {
    const f = this.o.fetch ?? fetch;
    const r = await f(`https://api.cloudflare.com/client/v4/zones/${this.o.zoneId}/custom_hostnames${path}`, {
      ...init, headers: { authorization: `Bearer ${this.o.token}`, "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
    });
    const j = (await r.json().catch(() => ({}))) as { success?: boolean; result?: T; errors?: { message?: string }[] };
    return { status: r.status, result: j.success ? (j.result ?? null) : null, error: j.success ? null : (j.errors?.[0]?.message ?? `HTTP ${r.status}`) };
  }

  private records(h: CfHostname, zone: string): DnsRecord[] {
    const rel = (abs: string) => relativeName(abs.replace(/\.$/, "").toLowerCase(), zone);
    const name = relativeName(h.hostname, zone);
    const out: DnsRecord[] = [{ purpose: name === "@" ? "Apontamento do site (na raiz, use CNAME flattening ou ALIAS do seu provedor)" : "Apontamento do site",
      type: "CNAME", name, value: this.o.target, ttl: "Automático" }];
    const ov = h.ownership_verification;
    if (ov?.name && ov.value) out.push({ purpose: "Confirmação de propriedade", type: "TXT", name: rel(ov.name), value: ov.value, ttl: "Automático" });
    for (const v of h.ssl?.validation_records ?? []) {
      if (v.txt_name && v.txt_value) out.push({ purpose: "Certificado HTTPS", type: "TXT", name: rel(v.txt_name), value: v.txt_value, ttl: "Automático" });
    }
    return out;
  }

  private async find(host: string): Promise<CfHostname | null> {
    const r = await this.call<CfHostname[]>(`?hostname=${encodeURIComponent(host)}`);
    if (r.error) throw new Error(r.error);
    return r.result?.find((x) => x.hostname === host) ?? null;
  }

  async register(i: { host: string; zone: string }) {
    // Idempotente: se o host já existe nesta zona (repetição depois de falha), reaproveita.
    let h = await this.find(i.host);
    if (!h) {
      const r = await this.call<CfHostname>("", { method: "POST", body: JSON.stringify({ hostname: i.host, ssl: { method: "txt", type: "dv", settings: { min_tls_version: "1.2" } } }) });
      if (!r.result) throw new Error(r.error ?? "falha ao registrar");
      h = r.result;
    }
    return { ref: h.id, records: this.records(h, i.zone) };
  }

  async status(i: { host: string; zone: string; ref: string | null }): Promise<HostStatus> {
    const r = i.ref ? await this.call<CfHostname>(`/${encodeURIComponent(i.ref)}`) : null;
    const h = r?.result ?? (await this.find(i.host));
    if (!h) return { ownership: false, dns: false, tls: false, records: [], error: "A hospedagem não encontrou este domínio. Cancele a conexão e adicione de novo." };
    let dns = false;
    try { dns = (await (this.o.resolve ?? resolveCname)(i.host)).some((c) => c.replace(/\.$/, "").toLowerCase() === this.o.target); } catch { dns = false; }
    const err = h.verification_errors?.[0] ?? h.ssl?.validation_errors?.[0]?.message ?? (!dns ? `O registro CNAME de ${i.host} ainda não aponta para ${this.o.target}.` : null);
    return { ownership: h.status === "active", dns, tls: h.ssl?.status === "active", records: this.records(h, i.zone), error: err };
  }

  async remove(i: { host: string; ref: string | null }) {
    const id = i.ref ?? (await this.find(i.host))?.id;
    if (!id) return;
    const r = await this.call<unknown>(`/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (r.error && r.status !== 404) throw new Error(r.error);
  }
}

/**
 * Adaptador configurado. "cloudflare" (Cloudflare for SaaS) só com token, zona e alvo do CNAME; sem nenhum, domínio
 * próprio fica indisponível (falha fechada). SITES_DOMAIN_PROVIDER=teste liga o de
 * teste, e só fora de produção.
 */
export function domainHostingFor(env: Record<string, string | undefined> = process.env): DomainHosting | null {
  if (env.SITES_DOMAIN_PROVIDER === "teste" && env.NODE_ENV !== "production") return new TestDomainHosting();
  const target = env.SITES_CNAME_TARGET?.trim().toLowerCase().replace(/\.$/, "");
  if (env.SITES_DOMAIN_PROVIDER === "cloudflare" && env.CLOUDFLARE_SITES_API_TOKEN && env.CLOUDFLARE_SITES_ZONE_ID && target) {
    return new CloudflareSaasHosting({ token: env.CLOUDFLARE_SITES_API_TOKEN, zoneId: env.CLOUDFLARE_SITES_ZONE_ID, target });
  }
  return null;
}

type DbState = {
  slug: string | null; revision: number; paid: boolean;
  active: { id: string; hostname: string; zone: string; provider: string; providerRef: string | null } | null;
  pending: { id: string; hostname: string; zone: string; status: "registrando" | "pendente"; provider: string; providerRef: string | null;
    records: DnsRecord[]; ownership: boolean; dns: boolean; tls: boolean; error: string | null; checkedAt: string | null } | null;
  removing: { id: string; hostname: string; provider: string; providerRef: string | null }[];
};

type Detach = { id: string; hostname: string; provider: string; providerRef: string | null };

/** Pede a desassociação no provedor e só então libera o nome. Falha deixa 'removendo' (repetir é seguro). */
async function detach(pool: pg.Pool, s: Scope, list: Detach[], hosting: DomainHosting | null): Promise<string | null> {
  let failed: string | null = null;
  for (const d of list) {
    if (!hosting || hosting.id !== d.provider) { failed = d.hostname; continue; }
    try {
      await hosting.remove({ host: d.hostname, ref: d.providerRef });
      await callFn(pool, "finish_site_domain_detach", [s.tenantId, s.companyId, d.id]);
    } catch {
      failed = d.hostname;
    }
  }
  return failed;
}

function view(st: DbState, hosting: DomainHosting | null, env: Record<string, string | undefined>): SiteDomain {
  const base = sitesBaseDomain(env);
  const p = st.pending;
  return {
    standard: st.slug ? `${st.slug}.${base ?? INTENDED_BASE}` : null,
    baseConfigured: base !== null,
    active: st.active?.hostname ?? null,
    pending: p?.hostname ?? null,
    pendingStatus: p ? { registered: p.status === "pendente", ownership: p.ownership, dns: p.dns, tls: p.tls, error: p.error, checkedAt: p.checkedAt } : null,
    dns: p && p.status === "pendente" ? { mode: p.provider === "teste" ? "teste" : "live", zone: p.zone, records: p.records } : undefined,
    paid: st.paid,
    available: hosting !== null,
    removing: st.removing.map((r) => r.hostname),
    revision: st.revision,
  };
}

async function state(pool: pg.Pool, actor: Actor, s: Scope) {
  return callFn<DbState>(pool, "site_domain_state", [actor.userId, s.tenantId, s.companyId]);
}

export async function loadSiteDomain(pool: pg.Pool, actor: Actor, s: Scope, hosting = domainHostingFor(), env: Record<string, string | undefined> = process.env): Promise<SiteDomain> {
  let st = await state(pool, actor, s);
  // Desassociação que não terminou (provedor fora do ar na hora): o titular, ao abrir, termina.
  if (st.removing.length && s.role === "owner" && hosting) {
    await detach(pool, s, st.removing, hosting);
    st = await state(pool, actor, s);
  }
  return view(st, hosting, env);
}

export const DomainInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), host: z.string().max(260), zone: z.string().max(260).optional().default(""), revision: z.number().int().min(0) }),
  z.object({ action: z.enum(["check", "simulate", "cancel", "remove"]), revision: z.number().int().min(0) }),
]);
export type DomainInputT = z.infer<typeof DomainInput>;

export async function changeSiteDomain(pool: pg.Pool, actor: Actor, s: Scope, input: DomainInputT, hosting = domainHostingFor(), env: Record<string, string | undefined> = process.env): Promise<SiteDomain> {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta muda o domínio do site.");
  const st = await state(pool, actor, s);
  if (input.revision !== st.revision) throw new AppError(409, "domain_revision_conflict", "O domínio mudou enquanto você agia. Atualizamos a tela; confira e tente de novo.");

  if (input.action === "add") {
    if (!st.paid) throw new AppError(403, "domain_requires_paid_plan", "Domínio próprio está disponível nos planos pagos. Seu site continua no endereço padrão.");
    if (!hosting) throw new AppError(503, "dominio_indisponivel", "A conexão de domínio próprio ainda não está disponível: a hospedagem dos sites está em integração.");
    if (!st.slug) throw new AppError(409, "site_slug_missing", "O endereço do site é reservado quando o nome da empresa estiver definido.");
    const host = normalizeHost(input.host);
    const zone = input.zone.trim() ? normalizeHost(input.zone, "zona") : host.replace(/^www\./, "");
    if (!(host === zone || host.endsWith(`.${zone}`))) throw new AppError(400, "domain_zone_mismatch", "O endereço precisa pertencer à zona DNS informada.");
    const id = await callFn<string>(pool, "begin_site_domain", [actor.userId, s.tenantId, s.companyId, host, zone, hosting.id, input.revision, reservedSuffixes(env)]);
    try {
      const r = await hosting.register({ host, zone });
      await callFn(pool, "record_site_domain_registration", [s.tenantId, s.companyId, id, true, r.ref, JSON.stringify(r.records), null]);
    } catch (e) {
      // Sem confirmação do provedor: o nome volta a ficar livre e a tela mostra o erro corrigível.
      await callFn(pool, "record_site_domain_registration", [s.tenantId, s.companyId, id, false, null, "[]", e instanceof Error ? e.message : "falha no provedor"]);
      throw new AppError(502, "dominio_provedor", "A hospedagem não aceitou esse domínio agora. Confira o endereço e tente de novo.");
    }
    return loadSiteDomain(pool, actor, s, hosting, env);
  }

  if (input.action === "check" || input.action === "simulate") {
    const p = st.pending;
    if (!p || p.status !== "pendente") throw new AppError(409, "domain_not_pending", "Não há conexão aguardando verificação.");
    if (!hosting || hosting.id !== p.provider) throw new AppError(503, "dominio_indisponivel", "A hospedagem deste domínio não está disponível agora. Tente mais tarde.");
    let r: HostStatus;
    if (input.action === "simulate") {
      // Só a hospedagem de teste, que não existe em produção (domainHostingFor).
      if (hosting.mode !== "teste") throw new AppError(400, "acao_invalida", "Ação inválida.");
      r = { ownership: true, dns: true, tls: true, records: p.records, error: null };
    } else {
      try {
        r = await hosting.status({ host: p.hostname, zone: p.zone, ref: p.providerRef });
      } catch {
        throw new AppError(502, "dominio_provedor", "Não foi possível consultar a hospedagem agora. O endereço atual continua no ar; verifique de novo em instantes.");
      }
    }
    const out = await callFn<{ promoted: boolean; detach: Detach[] }>(pool, "record_site_domain_check",
      [actor.userId, s.tenantId, s.companyId, p.id, r.ownership, r.dns, r.tls, JSON.stringify(r.records), r.error]);
    if (out.detach.length) await detach(pool, s, out.detach, hosting);
    return loadSiteDomain(pool, actor, s, hosting, env);
  }

  const list = await callFn<Detach[]>(pool, "begin_site_domain_detach", [actor.userId, s.tenantId, s.companyId, input.action, input.revision]);
  await detach(pool, s, list, hosting);
  return loadSiteDomain(pool, actor, s, hosting, env);
}
