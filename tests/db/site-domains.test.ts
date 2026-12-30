import { beforeEach, describe, expect, it } from "vitest";
import { changeSiteDomain, loadSiteDomain, TestDomainHosting, type DomainHosting, type HostStatus } from "@/lib/sites/domains";
import { useTestDb } from "../support/db";
import { createTenant, pgError, type Tenant } from "../support/fixtures";

// Endereço dos sites (ADR 0030): rótulo estável, domínio próprio só no plano pago, troca segura e nome reservado
// até a hospedagem confirmar a desassociação. Banco real, hospedagem falsa.

const ENV = { SITES_BASE_DOMAIN: "adremai.site" };

/** Hospedagem controlada pelo teste: registra, responde o estado pedido e pode falhar. */
class FakeHosting implements DomainHosting {
  readonly id = "fake";
  readonly mode = "live" as const;
  next: HostStatus = { ownership: false, dns: false, tls: false, records: [], error: "Registro CNAME não encontrado." };
  failRegister = false;
  failRemove = false;
  registered: string[] = [];
  removed: string[] = [];
  async register(i: { host: string; zone: string }) {
    if (this.failRegister) throw new Error("provedor recusou");
    this.registered.push(i.host);
    return { ref: `ref-${i.host}`, records: [{ purpose: "Apontamento do site", type: i.host === i.zone ? "A" : "CNAME", name: i.host === i.zone ? "@" : "www", value: "sites.exemplo.net", ttl: "3600" }] };
  }
  async status() { return this.next; }
  async remove(i: { host: string }) {
    if (this.failRemove) throw new Error("provedor fora do ar");
    this.removed.push(i.host);
  }
}

describe("domínios dos sites", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const scope = (t: Tenant, role = "owner") => ({ tenantId: t.tenantId, companyId: t.companyId, role });
  let hosting: FakeHosting;

  async function named(name: string) {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    await db.pool.query(`insert into public.decision_records (tenant_id, company_id, topic, version, value, decided_by_kind, decided_by)
      values ($1, $2, 'nome', 1, $3, 'fundador', $4)`, [t.tenantId, t.companyId, name, t.owner]);
    return t;
  }
  const paid = (on: boolean) => db.pool.query(`create or replace function app_private.plan_allows_custom_domain(p_user uuid)
    returns boolean language sql stable security definer set search_path = '' as $$ select ${on ? "true" : "false"}; $$`);
  const load = (t: Tenant, h: DomainHosting | null = hosting) => loadSiteDomain(db.pool, actor(t.owner), scope(t), h, ENV);
  const change = async (t: Tenant, input: Record<string, unknown>, h: DomainHosting | null = hosting) => {
    const cur = await load(t, h);
    return changeSiteDomain(db.pool, actor(t.owner), scope(t), { revision: cur.revision, zone: "", ...input } as never, h, ENV);
  };

  beforeEach(async () => {
    hosting = new FakeHosting();
    await paid(true);
  });

  it("rótulo estável, sem acento, com sufixo na colisão, reservado e mantido ao renomear", async () => {
    const a = await named("Água Viva Logística");
    const b = await named("Agua Viva Logistica");
    expect((await load(a)).standard).toBe("agua-viva-logistica.adremai.site");
    expect((await load(b)).standard).toBe("agua-viva-logistica-2.adremai.site");
    await db.pool.query("update public.decision_records set status = 'substituida' where company_id = $1", [a.companyId]);
    await db.pool.query(`insert into public.decision_records (tenant_id, company_id, topic, version, value, decided_by_kind, decided_by)
      values ($1, $2, 'nome', 2, 'Outro Nome', 'fundador', $3)`, [a.tenantId, a.companyId, a.owner]);
    expect((await load(a)).standard).toBe("agua-viva-logistica.adremai.site");
    const www = await named("WWW");
    expect((await load(www)).standard).toBe("www-2.adremai.site");
  });

  it("empresa sem nome ainda não ganha endereço; domínio-base sem configuração fica só reservado", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Sem Nome");
    expect((await load(t)).standard).toBeNull();
    const n = await named("Lumen");
    const v = await loadSiteDomain(db.pool, actor(n.owner), scope(n), hosting, {});
    expect(v.standard).toBe("lumen.adremai.site");
    expect(v.baseConfigured).toBe(false);
  });

  it("plano gratuito: mantém o endereço padrão e não conecta domínio (no servidor e no banco)", async () => {
    await paid(false);
    const t = await named("Gratis");
    expect((await load(t)).paid).toBe(false);
    await expect(change(t, { action: "add", host: "www.gratis.com.br" })).rejects.toMatchObject({ code: "domain_requires_paid_plan" });
    const e = await pgError(db.pool.query("select public.begin_site_domain($1, $2, $3, 'www.gratis.com.br', 'gratis.com.br', 'fake', 0, '{}')", [t.owner, t.tenantId, t.companyId]));
    expect(e.message).toContain("domain_requires_paid_plan");
    expect(hosting.registered).toEqual([]);
  });

  it("sem hospedagem integrada, adicionar falha fechado", async () => {
    const t = await named("Sem Hospedagem");
    expect((await load(t, null)).available).toBe(false);
    await expect(change(t, { action: "add", host: "www.semhosp.com.br" }, null)).rejects.toMatchObject({ code: "dominio_indisponivel" });
  });

  it("adiciona, mostra os registros, mantém o padrão com DNS errado e TLS pendente, promove só com os três", async () => {
    const t = await named("Rotalog");
    let v = await change(t, { action: "add", host: "WWW.Rotalog.com.br.", zone: "rotalog.com.br" });
    expect(v.pending).toBe("www.rotalog.com.br");
    expect(v.active).toBeNull();
    expect(v.dns?.records[0]).toMatchObject({ type: "CNAME", name: "www" });
    v = await change(t, { action: "check" });
    expect(v.active).toBeNull();
    expect(v.pendingStatus).toMatchObject({ dns: false, error: "Registro CNAME não encontrado." });
    hosting.next = { ownership: true, dns: true, tls: false, records: [], error: "Certificado em emissão." };
    v = await change(t, { action: "check" });
    expect(v.active).toBeNull();
    expect(v.pending).toBe("www.rotalog.com.br");
    hosting.next = { ownership: true, dns: true, tls: true, records: [], error: null };
    v = await change(t, { action: "check" });
    expect(v.active).toBe("www.rotalog.com.br");
    expect(v.pending).toBeNull();
  });

  it("domínio raiz usa A; host inválido, da plataforma ou fora da zona é recusado", async () => {
    const t = await named("Raiz");
    const v = await change(t, { action: "add", host: "raiz.com.br" });
    expect(v.dns).toMatchObject({ zone: "raiz.com.br", records: [{ type: "A", name: "@" }] });
    await change(t, { action: "cancel" });
    for (const host of ["http://x.com/a", "x", "1.2.3.4", "loja.adremai.site", "adremai.com", "*.raiz.com"]) {
      await expect(change(t, { action: "add", host })).rejects.toBeTruthy();
    }
    await expect(change(t, { action: "add", host: "loja.outra.com.br", zone: "raiz.com.br" })).rejects.toMatchObject({ code: "domain_zone_mismatch" });
    expect(await db.pool.query("select 1 from public.site_domains where hostname like '%adremai%'")).toHaveProperty("rowCount", 0);
  });

  it("o mesmo domínio não vai para duas empresas; o nome só é liberado depois de a hospedagem confirmar", async () => {
    const a = await named("Primeira");
    const b = await named("Segunda");
    await change(a, { action: "add", host: "www.disputado.com" });
    await expect(change(b, { action: "add", host: "www.disputado.com" })).rejects.toThrow("domain_taken");
    hosting.failRemove = true;
    await change(a, { action: "cancel" });
    expect((await load(a)).removing).toEqual(["www.disputado.com"]);
    await expect(change(b, { action: "add", host: "www.disputado.com" })).rejects.toThrow("domain_taken");
    hosting.failRemove = false;
    expect((await load(a)).removing).toEqual([]);
    expect((await change(b, { action: "add", host: "www.disputado.com" })).pending).toBe("www.disputado.com");
  });

  it("troca mantém o anterior até o novo ficar pronto; remover volta ao padrão e desassocia no provedor", async () => {
    const t = await named("Troca");
    hosting.next = { ownership: true, dns: true, tls: true, records: [], error: null };
    await change(t, { action: "add", host: "www.antigo.com" });
    expect((await change(t, { action: "check" })).active).toBe("www.antigo.com");
    hosting.next = { ownership: true, dns: false, tls: false, records: [], error: "Aguardando DNS." };
    let v = await change(t, { action: "add", host: "www.novo.com" });
    v = await change(t, { action: "check" });
    expect(v).toMatchObject({ active: "www.antigo.com", pending: "www.novo.com" });
    hosting.next = { ownership: true, dns: true, tls: true, records: [], error: null };
    v = await change(t, { action: "check" });
    expect(v).toMatchObject({ active: "www.novo.com", pending: null, removing: [] });
    expect(hosting.removed).toEqual(["www.antigo.com"]);
    v = await change(t, { action: "remove" });
    expect(v.active).toBeNull();
    expect(v.standard).toBe("troca.adremai.site");
    expect(hosting.removed).toEqual(["www.antigo.com", "www.novo.com"]);
  });

  it("falha do provedor ao registrar libera o nome e mostra erro corrigível", async () => {
    const t = await named("Falha");
    hosting.failRegister = true;
    await expect(change(t, { action: "add", host: "www.falha.com" })).rejects.toMatchObject({ code: "dominio_provedor" });
    hosting.failRegister = false;
    expect((await change(t, { action: "add", host: "www.falha.com" })).pending).toBe("www.falha.com");
  });

  it("revisão antiga é recusada (outra aba mudou o domínio)", async () => {
    const t = await named("Revisao");
    const old = (await load(t)).revision;
    await change(t, { action: "add", host: "www.revisao.com" });
    await expect(changeSiteDomain(db.pool, actor(t.owner), scope(t), { action: "cancel", revision: old }, hosting, ENV)).rejects.toMatchObject({ code: "domain_revision_conflict" });
  });

  it("só o titular muda; membro de outra empresa não lê nem muda; RLS isola as linhas", async () => {
    const a = await named("Dona");
    const b = await named("Outra");
    await change(a, { action: "add", host: "www.dona.com" });
    await expect(changeSiteDomain(db.pool, actor(a.owner), scope(a, "member"), { action: "cancel", revision: 0 }, hosting, ENV)).rejects.toMatchObject({ code: "somente_owner" });
    expect((await pgError(db.pool.query("select public.site_domain_state($1, $2, $3)", [b.owner, a.tenantId, a.companyId]))).message).toContain("forbidden");
    expect((await pgError(db.pool.query("select public.begin_site_domain_detach($1, $2, $3, 'cancel', 1)", [b.owner, a.tenantId, a.companyId]))).message).toContain("forbidden");
    const seen = await db.asUser(b.owner, async (c) => (await c.query("select hostname from public.site_domains")).rows);
    expect(seen).toEqual([]);
    const mine = await db.asUser(a.owner, async (c) => (await c.query("select hostname from public.site_domains")).rows);
    expect(mine).toEqual([{ hostname: "www.dona.com" }]);
  });

  it("simulação só existe na hospedagem de teste", async () => {
    const t = await named("Simula");
    await change(t, { action: "add", host: "www.simula.com" });
    await expect(change(t, { action: "simulate" })).rejects.toMatchObject({ code: "acao_invalida" });
    const test = new TestDomainHosting();
    const u = await named("Teste Local");
    await change(u, { action: "add", host: "loja.teste-local.com", zone: "teste-local.com" }, test);
    expect((await load(u, test)).dns).toMatchObject({ mode: "teste", records: [{ type: "CNAME", name: "loja", value: "sites-teste.adremai.invalid" }, { type: "TXT", name: "_adremai.loja" }] });
    expect((await change(u, { action: "simulate" }, test)).active).toBe("loja.teste-local.com");
  });
});
