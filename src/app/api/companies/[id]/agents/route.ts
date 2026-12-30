import { AgentRunInput, loadAgentsState, startAgentRun } from "@/lib/agents/service";
import { resolveCompany } from "@/lib/app/service";
import { driveAgentAfterResponse } from "@/lib/server/dispatch";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

export const GET = route({ name: "agents.state" }, async ({ actor, params }) => {
  await resolveCompany(getPool(), actor, params.id);
  return ok(await loadAgentsState(getPool(), actor, params.id));
});

// Pede UMA execução de agente (consome verba limitada pelo teto da execução). Só owner e só empresa fictícia.
export const POST = route({ name: "agents.run", schema: AgentRunInput, mutation: true, limit: 10, daily: 100 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await startAgentRun(getPool(), actor, scope, body);
  if (!r.replayed) driveAgentAfterResponse(scope.tenantId, r.run_id);
  return ok(r, 202);
});
