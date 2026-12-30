import { describe, expect, it } from "vitest";
import { driveBuildRun } from "@/lib/build/driver";
import { publishRelease, SimulatedHosting, type DeployAdapter } from "@/lib/build/deploy";
import { decideApproval, requestPublish } from "@/lib/build/service";
import { drivePipeline } from "@/lib/pipeline/driver";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { loadSiteContent, saveSiteEdit } from "@/lib/site/service";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, one, type Tenant } from "../support/fixtures";

// Editor do site (fundador, 27/11/2026), em Postgres real e construção simulada: o onboarding publica; a
// edição vira versão nova do escopo, construída, testada e publicada; a anterior fica no histórico.
describe("editor do site", () => {
  const db = useTestDb();

  async function published(name: string) {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate", "decision.delegate", "build.auto"] });
    const r = await drivePipeline(db.pool, t, { workerId: `test-${Math.random()}`, maxSteps: 30 });
    expect(r.stopped).toEqual({ kind: "concluido" });
    return t;
  }
  const scope = (t: Tenant, role = "owner") => ({ tenantId: t.tenantId, companyId: t.companyId, role });
  const actor = (t: Tenant) => ({ userId: t.owner, email: null });

  it("edita texto e ordem: versão nova construída e publicada; a anterior fica substituída e o escopo antigo no histórico", async () => {
    const t = await published("Editavel");
    const c = await loadSiteContent(db.pool, scope(t) as never);
    if (!c.available) throw new Error(c.reason);
    const [hero, a, b, ...rest] = c.sections;
    const title = hero.fields.find((f) => f.tag === "h1")!;
    const r = await saveSiteEdit(db.pool, actor(t) as never, scope(t) as never,
      { baseSpecId: c.baseSpecId, order: [hero.id, b.id, a.id, ...rest.map((x) => x.id)], ops: [{ op: "texto", node: title.path, text: "Título novo do titular" }] });
    expect(r.changed).toBe(2);
    // Enquanto constrói, uma segunda edição é recusada.
    const during = await loadSiteContent(db.pool, scope(t) as never);
    expect(during.available && during.busy).toBe(true);
    await driveBuildRun(db.pool, { tenantId: t.tenantId, companyId: t.companyId }, r.runId, { workerId: `test-${Math.random()}` });
    const deps = (await db.pool.query("select status, simulated from public.deployments where company_id = $1 order by created_at", [t.companyId])).rows;
    expect(deps).toEqual([{ status: "substituido", simulated: true }, { status: "publicado", simulated: true }]);
    const specs = (await db.pool.query("select version, status from public.build_specs where company_id = $1 order by version", [t.companyId])).rows;
    expect(specs.at(-1)).toEqual({ version: r.version, status: "aceito" });
    expect(specs.slice(0, -1).every((s) => s.status === "substituido")).toBe(true);
    const now = await loadSiteContent(db.pool, scope(t) as never);
    if (!now.available) throw new Error("sem conteúdo");
    expect(now.sections.map((s) => s.id)).toEqual([hero.id, b.id, a.id, ...rest.map((x) => x.id)]);
    expect(now.sections[0].fields.find((f) => f.path === title.path)!.text).toBe("Título novo do titular");
    const audit = await one<{ n: number }>(db.pool, "select count(*)::int n from public.audit_events where tenant_id = $1 and action in ('site.edit', 'publish.auto_build')", [t.tenantId]);
    expect(audit.n).toBe(2);
    // Edição sobre a versão antiga: conflito, nada novo.
    await expect(saveSiteEdit(db.pool, actor(t) as never, scope(t) as never, { baseSpecId: c.baseSpecId, order: now.sections.map((s) => s.id), ops: [{ op: "texto", node: title.path, text: "x y z" }] }))
      .rejects.toMatchObject({ code: "site_edit_conflict" });
  });

  it("só o titular edita: membro recusado no serviço e usuário de fora recusado no banco", async () => {
    const t = await published("Fechado");
    const c = await loadSiteContent(db.pool, scope(t) as never);
    if (!c.available) throw new Error(c.reason);
    const order = c.sections.map((s) => s.id);
    await expect(saveSiteEdit(db.pool, actor(t) as never, scope(t, "member") as never, { baseSpecId: c.baseSpecId, order }))
      .rejects.toMatchObject({ code: "somente_titular" });
    const stranger = await db.createUser();
    const { rows: [spec] } = await db.pool.query("select spec, spec_hash from public.build_specs where id = $1", [c.baseSpecId]);
    await expect(db.pool.query("select public.record_site_edit($1, $2, $3, $4, $5, $6, 0)", [stranger, t.tenantId, t.companyId, c.baseSpecId, spec.spec, spec.spec_hash]))
      .rejects.toThrow();
    const n = await one<{ n: number }>(db.pool, "select count(*)::int n from public.build_specs where company_id = $1", [t.companyId]);
    expect(n.n).toBe(1);
  });

  it("edição que tira o selo de dados ilustrativos ou deixa texto vazio é recusada sem criar versão", async () => {
    const t = await published("Honesto");
    const c = await loadSiteContent(db.pool, scope(t) as never);
    if (!c.available) throw new Error(c.reason);
    const f = c.sections[0].fields[0];
    await expect(saveSiteEdit(db.pool, actor(t) as never, scope(t) as never, { baseSpecId: c.baseSpecId, order: c.sections.map((s) => s.id), ops: [{ op: "texto", node: f.path, text: "  " }] }))
      .rejects.toMatchObject({ code: "edicao_invalida" });
    const n = await one<{ n: number }>(db.pool, "select count(*)::int n from public.build_specs where company_id = $1", [t.companyId]);
    expect(n.n).toBe(1);
  });

  it("publicação sem confirmação do destino fica “desconhecida” e a repetição reconcilia, sem nova aprovação nem duplicar", async () => {
    const t = await published("Reconcilia");
    const c = await loadSiteContent(db.pool, scope(t) as never);
    if (!c.available) throw new Error(c.reason);
    const f = c.sections[0].fields[0];
    const r = await saveSiteEdit(db.pool, actor(t) as never, scope(t) as never, { baseSpecId: c.baseSpecId, order: c.sections.map((s) => s.id), ops: [{ op: "texto", node: f.path, text: "Texto revisado" }] });
    // Construção sem publicação automática, para publicar à mão com um destino que falha.
    await db.pool.query("update public.runs set input = '{}'::jsonb where id = $1", [r.runId]);
    await driveBuildRun(db.pool, { tenantId: t.tenantId, companyId: t.companyId }, r.runId, { workerId: `test-${Math.random()}` });
    const { rows: [rel] } = await db.pool.query("select x.id from public.releases x join public.builds b on b.id = x.build_id where b.run_id = $1", [r.runId]);
    const req = await requestPublish(db.pool, actor(t) as never, scope(t) as never, rel.id);
    await decideApproval(db.pool, actor(t) as never, scope(t) as never, req.approval_id!, "approved");
    const failing: DeployAdapter = { simulated: true, deploy: async () => { throw new Error("destino não confirmou"); }, remove: async () => {} };
    await expect(publishRelease(db.pool, actor(t) as never, scope(t) as never, rel.id, failing)).rejects.toThrow("destino não confirmou");
    const mid = (await db.pool.query("select status from public.deployments where company_id = $1 order by created_at", [t.companyId])).rows.map((x) => x.status);
    expect(mid).toEqual(["publicado", "desconhecido"]);
    const again = await publishRelease(db.pool, actor(t) as never, scope(t) as never, rel.id, new SimulatedHosting());
    expect(again.replayed).toBe(true);
    const end = (await db.pool.query("select status from public.deployments where company_id = $1 order by created_at", [t.companyId])).rows.map((x) => x.status);
    expect(end).toEqual(["substituido", "publicado"]);
    const audit = await one<{ n: number }>(db.pool, "select count(*)::int n from public.audit_events where tenant_id = $1 and action = 'deployment.reconcile' and outcome = 'publicado'", [t.tenantId]);
    expect(audit.n).toBe(1);
    // Já publicada: repetir não refaz nada.
    expect((await publishRelease(db.pool, actor(t) as never, scope(t) as never, rel.id, new SimulatedHosting())).replayed).toBe(true);
  });
});
