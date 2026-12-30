import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { addProposals, MIN_OPEN, PER_REQUEST, visibleOpen } from "@/lib/app/task-proposals";
import { listClientTasks } from "@/lib/app/tasks";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// D38/D44: a fila nunca fica vazia e só tem o que o Adremai faz sozinho. Ao listar, completa até MIN_OPEN
// tarefas executáveis do catálogo (chave usada, inclusive apagada, não volta). "Novas tarefas" acrescenta PER_REQUEST.
// Não existe tarefa criada à mão pelo cliente: pedidos vão pela conversa.
export const GET = route({ name: "tasks.list" }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  const tasks = await listClientTasks(getPool(), actor, params.id);
  const missing = MIN_OPEN - visibleOpen(tasks.map((t) => ({ status: t.status, evidence: { executor: t.state === "feita" ? null : t.executor } })));
  if (missing > 0 && await addProposals(getPool(), actor, scope, missing) > 0) return ok({ tasks: await listClientTasks(getPool(), actor, params.id) });
  return ok({ tasks });
});

export const POST = route({ name: "tasks.propose", schema: z.object({ propose: z.literal(true) }), mutation: true, limit: 30, daily: 200 }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner", "member"]);
  return ok({ added: await addProposals(getPool(), actor, scope, PER_REQUEST) }, 201);
});
