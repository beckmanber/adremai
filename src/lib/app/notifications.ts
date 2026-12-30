import type pg from "pg";
import { proposalTitle } from "../tasks/catalog";
import type { Actor } from "../auth/session";
import { withUserRls } from "../server/db";
import { feedOf } from "./state";

// Notificações (fundador, 09/11/2026): o que aconteceu nas empresas da pessoa e merece aviso: um resultado do
// cofundador na conversa (site pronto, resumo final, ciclo do turno da noite), um alerta e uma tarefa concluída.
// Lidas com o RLS do usuário: só empresas das quais ele é membro. Diagnóstico interno (audience "interno") fica fora.
// E-mail recebido entra aqui quando o e-mail existir.

export type Notification = { id: string; companyId: string; companyName: string; kind: "resultado" | "alerta" | "tarefa"; text: string; at: string; artifactId: string | null; href?: string };

const firstSentence = (t: string) => {
  const clean = t.replace(/^\[Simulação\]\s*/, "").split("\n")[0].trim();
  const m = clean.match(/^(.{20,160}?[.!?])(\s|$)/);
  return (m ? m[1] : clean).slice(0, 160);
};

export async function listNotifications(pool: pg.Pool, actor: Actor, limit = 30): Promise<Notification[]> {
  return withUserRls(pool, actor.userId, async (c) => {
    const chosen = `(select d.value from public.decision_records d where d.company_id = co.id and d.topic = 'nome' and d.status = 'vigente'
      and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) limit 1)`;
    const name = `coalesce((select d.value from public.decision_records d where d.company_id = co.id and d.topic = 'nome' and d.status = 'vigente'
      and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) limit 1), co.working_name)`;
    const { rows: msgs } = await c.query(
      `select m.id, m.role, m.kind, m.body, m.simulated, m.refs, m.created_at, co.id as company_id, ${name} as company_name
         from public.messages m join public.conversation_threads t on t.id = m.thread_id join public.companies co on co.id = t.company_id
        where co.archived_at is null and m.role = 'cofundadora' and m.created_at > now() - interval '14 days'
          and coalesce(m.refs ->> 'audience', '') <> 'interno'
        order by m.created_at desc limit 200`);
    const { rows: tasks } = await c.query(
      `select k.id, k.title, k.origin, k.evidence ->> 'modelo' as modelo, k.closed_at, co.id as company_id, ${name} as company_name, ${chosen} as chosen
         from public.tasks k join public.companies co on co.id = k.company_id
        where co.archived_at is null and k.status = 'concluida' and k.origin <> 'compliance_monitor' and k.closed_at > now() - interval '14 days'
        order by k.closed_at desc limit 50`);
    const out: Notification[] = [];
    for (const m of msgs) {
      // Alerta só o endereçado ao cliente (os anteriores a D37, sem audience, podem ser diagnóstico).
      const alert = m.kind === "alerta" && m.refs?.audience === "cliente";
      if (!alert && feedOf(m) !== "chat") continue;
      out.push({ id: `m:${m.id}`, companyId: m.company_id, companyName: m.company_name, kind: alert ? "alerta" : "resultado", text: firstSentence(m.body),
        at: new Date(m.created_at).toISOString(), artifactId: typeof m.refs?.artifact_id === "string" ? m.refs.artifact_id : null });
    }
    for (const k of tasks) {
      out.push({ id: `t:${k.id}`, companyId: k.company_id, companyName: k.company_name, kind: "tarefa", text: `Tarefa concluída: ${String(k.origin === "proposta" ? proposalTitle(k.modelo, k.title, k.chosen ?? null) : k.title).slice(0, 140)}`,
        at: new Date(k.closed_at).toISOString(), artifactId: null });
    }
    // Cobrança (ADR 0039): falha de pagamento vira aviso no sino; o trabalho autônomo pausa e o site continua no ar.
    const { rows: due } = await c.query(`select s.id, s.past_due_since from public.subscriptions s
      join public.memberships m on m.tenant_id = s.tenant_id and m.role = 'owner' and m.user_id = $1 where s.status = 'em_atraso'`, [actor.userId]);
    for (const d of due) {
      out.push({ id: `b:${d.id}`, companyId: "", companyName: "Seu plano", kind: "alerta", href: "/planos",
        text: "Não conseguimos cobrar sua assinatura. O trabalho autônomo pausou; seu site continua no ar. Atualize o pagamento.",
        at: new Date(d.past_due_since ?? Date.now()).toISOString(), artifactId: null });
    }
    return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
  });
}
