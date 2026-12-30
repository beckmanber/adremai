import { task } from "@trigger.dev/sdk";
import { driveAgentRun } from "@/lib/agents/driver";
import { getPool } from "@/lib/server/db";

// Execução de agente no worker durável (sem navegador). Disparada pelo tick das rotinas para
// execuções que ficaram na fila; o lease impede que o despacho na API e o worker rodem a mesma run.
export const agentRun = task({
  id: "agent-run",
  maxDuration: 600,
  run: async (payload: { tenantId: string; runId: string }, { ctx }) => {
    const r = await driveAgentRun(getPool(), payload.tenantId, payload.runId, { workerId: `trigger:${ctx.run.id}` });
    return { outcome: r.outcome, agent: r.agent };
  },
});
