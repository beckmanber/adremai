import { z } from "zod";
import { resolveCompany, sendMessage } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

const Message = z.object({
  text: z.string().trim().min(1, "Escreva uma mensagem.").max(4000, "Mensagem longa demais (máximo de 4.000 caracteres)."),
  clientId: z.uuid(),
});

export const POST = route({ name: "company.message", schema: Message, mutation: true, limit: 30, daily: 1000 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  const r = await sendMessage(getPool(), actor, scope, body.text, body.clientId);
  // Pedido de mudança reconhecido (D38): o fluxo refaz as entregas afetadas, como numa decisão.
  if (r.changed) driveAfterResponse(scope);
  return ok(r, 201);
});
