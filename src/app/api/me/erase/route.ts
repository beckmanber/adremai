import { z } from "zod";
import { endForErasure } from "@/lib/billing/service";
import { erasurePrecheck, requestErasure } from "@/lib/privacy/erasure";
import { getPool } from "@/lib/server/db";
import { driveErasureAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";
import { supabaseServer } from "@/lib/supabase/server";

// Exclusão da própria conta (R16, ADR 0027). O ator vem da sessão; a confirmação é o e-mail da conta digitado.
// O banco corta o acesso na mesma transação; a sessão é encerrada em todos os dispositivos; o expurgo começa já.
// Ciente (caixa "não há como recuperar") também é exigida aqui: a tela não é a única barreira.
const Confirm = z.object({ confirm: z.string().max(320), ciente: z.literal(true) });

export const POST = route({ name: "me.erase", schema: Confirm, mutation: true, limit: 5, daily: 10 }, async ({ actor, body }) => {
  // Plano ativo: cancela já no meio de pagamento e encerra antes (o banco recusa a exclusão com assinatura viva).
  // Só depois de conferir tudo o que faria a exclusão ser recusada: um pedido que não vai valer não cancela o plano.
  await erasurePrecheck(getPool(), actor, body.confirm);
  await endForErasure(getPool(), actor);
  const r = await requestErasure(getPool(), actor, body.confirm);
  try {
    await (await supabaseServer()).auth.signOut({ scope: "global" });
  } catch {
    // Sessão já encerrada: o acesso já foi cortado no banco e o getActor recusa a conta.
  }
  driveErasureAfterResponse(actor.userId);
  return ok({ excluida: true, workspaces: r.workspaces });
});
