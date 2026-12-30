import { describe, expect, it } from "vitest";
import { authorizeStart, createCompany, resolveCompany, sendMessage } from "@/lib/app/service";
import { feedOf, listCompanies, loadCompanyState } from "@/lib/app/state";
import { addProposals, visibleOpen } from "@/lib/app/task-proposals";
import { drivePipeline } from "@/lib/pipeline/driver";
import { useTestDb } from "../support/db";
import { createTenant, pgError } from "../support/fixtures";

// D38: fila de tarefas sempre abastecida, tarefa escolhida, mudança pela conversa, terminal de
// atividade separado da conversa e métricas do portfólio sem número inventado.

describe("D38: fila de tarefas, conversa e portfólio", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const listTasks = async (_a: unknown, companyId: string) =>
    (await db.pool.query("select * from public.tasks where company_id = $1 order by (status = 'aberta') desc, priority, created_at desc", [companyId])).rows;
  const chooseTask = (owner: string, s: { tenantId: string }, taskId: string) => db.pool.query("select public.choose_task($1, $2, $3)", [owner, s.tenantId, taskId]);

  async function started() {
    const owner = await db.createUser();
    const { companyId } = await createCompany(db.pool, actor(owner), { mode: "dado", start: true });
    const s = await resolveCompany(db.pool, actor(owner), companyId, ["owner"]);
    await authorizeStart(db.pool, actor(owner), s, { delegate: true, autoBuild: true });
    return { owner, s };
  }

  it("propostas: acrescenta por quantidade, não repete chave (nem descartada), respeita papéis e tenant", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Fila");
    const s = { tenantId: t.tenantId, companyId: t.companyId, role: "owner" };
    expect(await addProposals(db.pool, actor(t.owner), s, 4)).toBe(4);
    let tasks = await listTasks(t.owner, t.companyId);
    expect(visibleOpen(tasks)).toBe(4);
    expect(tasks.every((x) => x.origin === "proposta" && x.status === "aberta" && typeof x.evidence.executor === "string")).toBe(true);

    // Descartada não volta; a próxima chamada traz outras.
    const discarded = tasks[0].id;
    await db.pool.query("select public.set_task_status($1, $2, $3, 'descartada')", [t.owner, t.tenantId, discarded]);
    expect(await addProposals(db.pool, actor(t.owner), s, 3)).toBe(3);
    tasks = await listTasks(t.owner, t.companyId);
    expect(new Set(tasks.map((x) => x.dedupe_key)).size).toBe(tasks.length);
    expect(tasks.find((x) => x.id === discarded)!.status).toBe("descartada");
    // O catálogo acaba: chave usada (inclusive apagada) não volta.
    for (let i = 0; i < 5; i++) await addProposals(db.pool, actor(t.owner), s, 6);
    const keys = (await listTasks(t.owner, t.companyId)).map((x) => x.dedupe_key);
    expect(new Set(keys).size).toBe(keys.length);

    // Escolher: topo da fila com data; fechada não pode ser escolhida.
    const open = tasks.filter((x) => x.status === "aberta");
    await chooseTask(t.owner, s, open[1].id);
    const chosen = (await listTasks(t.owner, t.companyId)).find((x) => x.id === open[1].id)!;
    expect(chosen).toMatchObject({ priority: 1 });
    expect(typeof chosen.evidence.escolhida_em).toBe("string");
    expect((await pgError(db.pool.query("select public.choose_task($1, $2, $3)", [t.owner, t.tenantId, discarded]))).message).toBe("task_not_open");

    const viewer = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'viewer')", [t.tenantId, viewer]);
    expect(await addProposals(db.pool, actor(viewer), { ...s, role: "viewer" }, 3)).toBe(0);
    expect((await pgError(db.pool.query("select public.choose_task($1, $2, $3)", [viewer, t.tenantId, open[2].id]))).message).toBe("forbidden");
    const other = await createTenant(db.pool, () => db.createUser(), "Outra");
    expect((await pgError(db.pool.query("select public.add_task_proposals($1, $2, $3, '[]'::jsonb, 3)", [other.owner, t.tenantId, t.companyId]))).message).toBe("forbidden");
    expect((await pgError(db.pool.query("select public.choose_task($1, $2, $3)", [other.owner, t.tenantId, open[2].id]))).message).toBe("forbidden");
    expect((await pgError(db.pool.query("select public.add_task_proposals($1, $2, $3, $4::jsonb, 3)",
      [t.owner, t.tenantId, t.companyId, JSON.stringify([{ chave: "X; drop", titulo: "abc" }])]))).message).toBe("invalid_proposal");
    // Sem executor do catálogo, a proposta é recusada no banco (nada de tarefa do cliente).
    expect((await pgError(db.pool.query("select public.add_task_proposals($1, $2, $3, $4::jsonb, 3)",
      [t.owner, t.tenantId, t.companyId, JSON.stringify([{ chave: "cliente:grupos", titulo: "Divulgar em grupos", executor: "cliente", modelo: "grupos" }])]))).message).toBe("invalid_proposal");
    expect((await pgError(db.pool.query("select public.add_task_proposals($1, $2, $3, '[]'::jsonb, 50)", [t.owner, t.tenantId, t.companyId]))).message).toBe("invalid_limit");
  });

  it("depois da criação: propostas saem das entregas; roadmap refeito preserva a tarefa escolhida", async () => {
    const { owner, s } = await started();
    const t = { tenantId: s.tenantId, companyId: s.companyId };
    await drivePipeline(db.pool, t, { workerId: "w-d38" });
    await addProposals(db.pool, actor(owner), s, 6);
    const tasks = await listTasks(owner, s.companyId);
    // D44: propostas do catálogo, com o nome da empresa e executor real.
    expect(tasks.filter((x) => x.origin === "proposta").every((x) => typeof x.evidence.executor === "string")).toBe(true);
    const roadmapTask = tasks.find((x) => x.origin === "roadmap" && x.status === "aberta" && [undefined, "publicado"].includes(x.evidence?.verificacao))!;
    await chooseTask(owner, s, roadmapTask.id);

    // "Muda o nome para Lumen" na conversa: decisão do fundador e refação das entregas afetadas.
    const r = await sendMessage(db.pool, actor(owner), s, "Não gostei. Muda o nome para Lumen", crypto.randomUUID());
    expect(r.changed).toBe(true);
    const st = (await loadCompanyState(db.pool, actor(owner), s.companyId))!;
    expect(st.decisions.find((d) => d.topic === "nome" && d.status === "vigente")).toMatchObject({ value: "Lumen", by: "fundador" });
    expect(st.messages.at(-1)).toMatchObject({ feed: "chat" });
    expect(st.messages.at(-1)!.body).toMatch(/^Combinado: nome agora é “Lumen”\. Estou refazendo .+ e aviso aqui quando terminar\.$/);
    await drivePipeline(db.pool, t, { workerId: "w-d38-2" });
    const after = await listTasks(owner, s.companyId);
    expect(after.find((x) => x.id === roadmapTask.id)).toMatchObject({ status: "aberta" });
    expect(after.filter((x) => x.origin === "roadmap" && x.status === "descartada").length).toBeGreaterThan(0);

    // Mesmo valor: responde, sem nova decisão nem refação.
    const again = await sendMessage(db.pool, actor(owner), s, "muda o nome para Lumen", crypto.randomUUID());
    expect(again.changed).toBe(false);
    expect((await loadCompanyState(db.pool, actor(owner), s.companyId))!.messages.at(-1)!.body).toBe("Nome já é “Lumen”: nada a mudar.");
  });

  it("terminal × conversa: andamento vai para a atividade; resumo final e falas ficam na conversa", async () => {
    const { owner, s } = await started();
    await drivePipeline(db.pool, { tenantId: s.tenantId, companyId: s.companyId }, { workerId: "w-d38-3" });
    const st = (await loadCompanyState(db.pool, actor(owner), s.companyId))!;
    const chat = st.messages.filter((m) => m.feed === "chat");
    const activity = st.messages.filter((m) => m.feed === "atividade");
    expect(activity.length).toBeGreaterThan(5);
    // Conversa só com resultados (09/11/2026): escolhas internas e avisos de etapa também vão para a atividade.
    expect(chat.filter((m) => m.role === "cofundadora").every((m) => /Sua empresa|prévia do site/.test(m.body))).toBe(true);
    expect(activity.some((m) => m.kind !== "status")).toBe(true);
    expect(activity.some((m) => /^(\[Simulação\] )?Trabalho autorizado até/.test(m.body))).toBe(true);
    expect(chat.some((m) => /Sua empresa de demonstração está montada/.test(m.body))).toBe(true);
    expect(chat.some((m) => /preciso da sua autorização|aguardando sua revisão/i.test(m.body))).toBe(false);
    expect(chat.find((m) => m.role === "sistema")!.body).toMatch(/Tudo aparece pronto no painel\. Se discordar de algo, me diga aqui/);
    // Legado (append-only, sem refs.feed): classificado pelo texto.
    expect(feedOf({ kind: "status", role: "cofundadora", body: "[Simulação] Pacote de demonstração concluído. X" })).toBe("chat");
    expect(feedOf({ kind: "decisao", role: "sistema", body: "Autorização registrada: criação interna" })).toBe("atividade");
    expect(feedOf({ kind: "status", role: "cofundadora", body: "Criando nomes e buscando conflitos." })).toBe("atividade");
    // Lista fechada do que é conversa.
    expect(feedOf({ kind: "decisao", role: "cofundadora", body: "Usarei “Lumen” como nome provisório.", refs: { audience: "cliente" } as never })).toBe("atividade");
    expect(feedOf({ kind: "alerta", role: "cofundadora", body: "Não cheguei à qualidade exigida.", refs: {} })).toBe("atividade");
    expect(feedOf({ kind: "alerta", role: "sistema", body: "Modo simulado.", refs: {} })).toBe("atividade");
    expect(feedOf({ kind: "status", role: "cofundadora", body: "A prévia do site está disponível.", refs: { preview_id: "p" } })).toBe("chat");
    expect(feedOf({ kind: "status", role: "cofundadora", body: "A prévia é simulada.", simulated: true, refs: { preview_id: "p" } })).toBe("atividade");
    expect(feedOf({ kind: "status", role: "cofundadora", body: "Turno da noite: 2 tarefas.", refs: { routine_id: "r" } })).toBe("chat");
    expect(feedOf({ kind: "texto", role: "sistema", body: "Anotei.", refs: { in_reply_to: "m" } })).toBe("chat");
    expect(feedOf({ kind: "decisao", role: "sistema", body: "Combinado: nome agora é X.", refs: { decision_id: "d" } })).toBe("chat");
  });

  it("portfólio: dias desde a criação; sem site publicado, visitas, usuários e lucro são zero", async () => {
    const { owner, s } = await started();
    await db.pool.query("update public.companies set created_at = now() - interval '3 days 2 hours' where id = $1", [s.companyId]);
    const [c] = await listCompanies(db.pool, actor(owner));
    expect(c).toMatchObject({ days: 3, published: false, views: 0, users: 0, profitCents: 0 });
    const st = (await loadCompanyState(db.pool, actor(owner), s.companyId))!;
    expect(st.company).toMatchObject({ days: 3, published: false });
  });
});
