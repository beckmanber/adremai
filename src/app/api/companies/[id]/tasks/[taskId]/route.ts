import { z } from "zod";
import { addProposals } from "@/lib/app/task-proposals";
import { resolveCompany } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";
import { driveTaskAfterResponse } from "@/lib/server/dispatch";
import { activateTask, deferTask, discardTask } from "@/lib/tasks/service";

// Pop-up da tarefa (fundador, 09/11/2026): ativar agora, ativar depois (fila do Adremai) ou apagar (sai e não volta;
// outra entra no lugar). Concluir é do sistema, com evidência: o cliente nunca marca tarefa como feita.
const Action = z.object({ action: z.enum(["ativar", "depois", "apagar"]) });

export const POST = route({ name: "tasks.action", schema: Action, mutation: true, limit: 30, daily: 200 },
  async ({ actor, body, params }) => {
    const pool = getPool();
    if (body.action === "apagar") {
      const scope = await resolveCompany(pool, actor, params.id, ["owner", "member"]);
      await discardTask(pool, actor, scope, params.taskId);
      return ok({ removed: true, added: await addProposals(pool, actor, scope, 1) });
    }
    const scope = await resolveCompany(pool, actor, params.id, ["owner"]);
    if (body.action === "depois") return ok(await deferTask(pool, actor, scope, params.taskId));
    const started = await activateTask(pool, actor, scope, params.taskId);
    driveTaskAfterResponse(scope, started, actor.userId);
    return ok({ started: started.kind }, 202);
  });
