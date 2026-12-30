import { task } from "@trigger.dev/sdk";
import { drivePipeline } from "@/lib/pipeline/driver";
import { getPool } from "@/lib/server/db";

// Worker durável. Credencial de banco apenas no ambiente do worker; nunca em sandbox.
// Mesma lógica do despacho no processo (src/lib/server/http.ts): o driver reivindica a
// execução na fila, roda o coordenador com lease/checkpoint e calcula o próximo passo.
// Hoje o despacho padrão é no processo do Next; este caminho fica pronto para quando
// o Trigger.dev for ligado (exige TRIGGER_SECRET_KEY e o cron do relay).

export const runDispatch = task({
  id: "run-dispatch",
  maxDuration: 900,
  run: async (payload: { tenantId: string; runId: string }, { ctx }) => {
    const { rows } = await getPool().query("select company_id from public.runs where tenant_id = $1 and id = $2", [payload.tenantId, payload.runId]);
    if (!rows[0]) return { skipped: "run_not_found" };
    return drivePipeline(getPool(), { tenantId: payload.tenantId, companyId: rows[0].company_id }, { workerId: `trigger:${ctx.run.id}` });
  },
});

// Relay da outbox: entrega eventos persistidos na mesma transação do pedido.
// Sem cron por enquanto (o despacho padrão é no processo do Next). Para ligar:
// `schedules.task` com agendamento por minuto criado no painel (decisão do fundador) e despacho pelo Trigger no lugar do `after()`.
export const outboxRelay = task({
  id: "outbox-relay",
  maxDuration: 900,
  run: async () => {
    const db = getPool();
    const { rows } = await db.query("select * from public.claim_outbox(50, 60)");
    for (const ev of rows) {
      if (ev.topic === "run.dispatch") {
        await runDispatch.trigger(
          { tenantId: ev.tenant_id, runId: ev.payload.run_id },
          { idempotencyKey: ev.dedupe_key, idempotencyKeyTTL: "30d" },
        );
      }
      await db.query("select public.mark_outbox_dispatched($1)", [ev.id]);
    }
    return { dispatched: rows.length };
  },
});
