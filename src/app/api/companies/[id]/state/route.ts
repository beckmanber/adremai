import { loadCompanyState } from "@/lib/app/state";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";
import { resolveCompany } from "@/lib/app/service";

export const GET = route({ name: "company.state" }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  const state = await loadCompanyState(getPool(), actor, params.id);
  if (!state) return ok({ error: "nao_encontrado", message: "Não encontrado." }, 404);
  // Retomada: tarefa na fila sem worker (ex.: servidor reiniciado) volta a andar ao reabrir.
  if (state.next.kind === "execucao_ativa" && ["queued", "cancel_requested"].includes(state.next.state)) driveAfterResponse(scope);
  // Etapa a executar sem ninguém executando (falha com nova tentativa automática, servidor reiniciado entre
  // etapas): o fluxo segue sozinho, sem clique (fundador, 11/12/2026). O driver respeita o limite de tentativas.
  else if (state.next.kind === "executar" && state.role === "owner") driveAfterResponse(scope);
  return ok(state);
});
