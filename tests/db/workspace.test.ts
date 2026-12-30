import { describe, expect, it } from "vitest";
import { createSyntheticCompany } from "@/lib/agents/service";
import { authorizeStart } from "@/lib/app/service";
import { listCompanies, loadCompanyState } from "@/lib/app/state";
import { drivePipeline } from "@/lib/pipeline/driver";
import { INTERNAL_PHASES } from "@/lib/pipeline/plan";
import { useTestDb } from "../support/db";
import { createTenant, grantAutonomous, pgError, type Tenant } from "../support/fixtures";

// Workspace empresarial (D29): tarefas criadas fora do chat, isolamento por empresa e por conta,
// e a correção da mistura "Silubel" (fluxo de criação simulado em empresa fictícia e nome simulado
// exibido como identidade).

describe("W1: workspace empresarial", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const scope = (t: Tenant, companyId = t.companyId, role = "owner") => ({ tenantId: t.tenantId, companyId, role });

  it("create_founder_task (banco): titular e membro criam; leitor, outra conta e tipo inválido não", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Tarefas");
    const create = (u: string, kind = "pesquisa") => db.pool.query("select public.create_founder_task($1, $2, $3, 'Revisar preço', '', $4, 1)", [u, t.tenantId, t.companyId, kind]);
    await create(t.owner);
    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
    await create(member);
    const { rows } = await db.pool.query("select origin, kind, status, requires_founder from public.tasks where company_id = $1", [t.companyId]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ origin: "fundador", kind: "pesquisa", status: "aberta", requires_founder: true });

    const viewer = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [t.tenantId, viewer]);
    expect((await pgError(create(viewer))).message).toBe("forbidden");
    const other = await createTenant(db.pool, () => db.createUser(), "Outra");
    expect((await pgError(create(other.owner))).message).toBe("forbidden");
    expect((await pgError(create(t.owner, "aprovacao"))).message).toBe("invalid_task_kind");
    // Outra conta não enxerga as tarefas (RLS).
    expect(await db.asUser(other.owner, async (c) => (await c.query("select 1 from public.tasks where company_id = $1", [t.companyId])).rows)).toEqual([]);
  });

  it("'Silubel': fluxo de criação simulado NÃO roda em empresa fictícia (serviço e banco)", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Lab");
    const lab = await createSyntheticCompany(db.pool, actor(t.owner), t.tenantId, "Padaria (fictícia)", { nome: "Padaria", setor: "Padaria" });
    await expect(authorizeStart(db.pool, actor(t.owner), scope(t, lab), { delegate: true })).rejects.toMatchObject({ code: "empresa_ficticia" });
    // Mesmo com mandato do fluxo concedido diretamente, o banco recusa criar a execução.
    const mandate = await grantAutonomous(db.pool, { ...t, companyId: lab }, { phases: INTERNAL_PHASES, tools: ["model.generate", "decision.delegate"] });
    const e = await pgError(db.pool.query("select public.enqueue_run($1, $2, $3, $4, 'discovery', 'k1')", [t.owner, t.tenantId, lab, mandate]));
    expect(e.message).toBe("synthetic_company_lab_only");
    expect((await db.pool.query("select 1 from public.decision_records where company_id = $1", [lab])).rows).toHaveLength(0);
  });

  it("'Silubel': nome escolhido por execução SIMULADA não vira identidade da empresa; decisões simuladas marcadas", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Real");
    await db.pool.query("select public.start_conversation($1, $2, $3)", [t.owner, t.tenantId, t.companyId]);
    await grantAutonomous(db.pool, t, { phases: INTERNAL_PHASES, tools: ["model.generate", "decision.delegate"] });
    await drivePipeline(db.pool, t, { workerId: "w-sim" });
    const s = (await loadCompanyState(db.pool, actor(t.owner), t.companyId))!;
    const simName = s.decisions.find((d) => d.topic === "nome" && d.status === "vigente")!;
    expect(simName.simulated).toBe(true);
    expect(s.company.displayName).toBe("Real Co");
    expect(s.company.simulatedName).toBe(simName.value);
    expect(s.decisions.filter((d) => d.status === "vigente").every((d) => d.simulated)).toBe(true);
    expect((await listCompanies(db.pool, actor(t.owner))).find((c) => c.id === t.companyId)?.name).toBe("Real Co");
    // Decisão do fundador continua valendo como identidade.
    await db.pool.query("select public.record_founder_decision($1, $2, $3, 'nome', 'Nome Escolhido', null, null)", [t.owner, t.tenantId, t.companyId]);
    const s2 = (await loadCompanyState(db.pool, actor(t.owner), t.companyId))!;
    expect(s2.company).toMatchObject({ displayName: "Nome Escolhido", simulatedName: null });
    expect(s2.decisions.find((d) => d.topic === "nome" && d.status === "vigente")!.simulated).toBe(false);
  });
});
