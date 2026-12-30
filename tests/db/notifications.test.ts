import { describe, expect, it } from "vitest";
import { listNotifications } from "@/lib/app/notifications";
import { useTestDb } from "../support/db";
import { createTenant } from "../support/fixtures";

// Sino de notificações (09/11/2026): só empresas da própria pessoa; resultado e alerta ao cliente entram,
// andamento e diagnóstico interno não; tarefa concluída entra.
describe("notificações", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });

  it("isola por membro e filtra o que é ruído", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Sino");
    const other = await createTenant(db.pool, () => db.createUser(), "Vizinho");
    for (const x of [t, other]) {
      const { rows: [th] } = await db.pool.query("insert into public.conversation_threads (tenant_id, company_id) values ($1, $2) returning id", [x.tenantId, x.companyId]);
      const msg = (kind: string, body: string, refs: object) => db.pool.query(
        "insert into public.messages (tenant_id, thread_id, role, kind, body, refs, simulated) values ($1, $2, 'cofundadora', $3, $4, $5, false)",
        [x.tenantId, th.id, kind, body, JSON.stringify(refs)]);
      await msg("status", "A prévia do site está disponível por 30 minutos. Abra em Site.", { preview_id: "p", audience: "cliente" });
      await msg("status", "Criando nomes e buscando conflitos.", { audience: "cliente" });
      await msg("alerta", "Não cheguei à qualidade exigida em Nome.", { audience: "cliente" });
      await msg("alerta", "Critério reprovado: custo 0,03.", { audience: "interno" });
      await db.pool.query(`insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, kind, requires_founder, status, closed_at)
        values ($1, $2, 'fundador', 'k1', 'Escrever o FAQ', 'acompanhamento', false, 'concluida', now())`, [x.tenantId, x.companyId]);
    }
    const items = await listNotifications(db.pool, actor(t.owner));
    expect(items.every((n) => n.companyId === t.companyId)).toBe(true);
    expect(items.map((n) => n.kind).sort()).toEqual(["alerta", "resultado", "tarefa"]);
    expect(items.find((n) => n.kind === "resultado")!.text).toBe("A prévia do site está disponível por 30 minutos.");
    expect(items.some((n) => /Criando nomes|Critério/.test(n.text))).toBe(false);
  });
});
