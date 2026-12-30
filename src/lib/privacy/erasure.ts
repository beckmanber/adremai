import type pg from "pg";
import type { Actor } from "../auth/session";
import { AppError } from "../app/errors";
import { callFn } from "../server/db";

// R16, exclusão de conta (ADR 0027). Pedido imediato: o banco corta o acesso na mesma transação. Depois, em etapas
// idempotentes: expurgo do banco (espera execução em andamento), remoção do login no Supabase Auth e remoção dos
// tweets da conta no X. A conclusão só é marcada com as três feitas; o worker repete até lá (prazo da política: 30 dias).

/** Remove o usuário do Supabase Auth (login, identidades, sessões). */
export interface AuthAdmin {
  deleteUser(userId: string): Promise<"apagado" | "nao_existe">;
}

/** Apaga um post da conta oficial no X. */
export interface XDeleter {
  deletePost(postId: string): Promise<"apagado" | "nao_existe">;
}

export async function requestErasure(pool: pg.Pool, actor: Actor, confirm: string) {
  const email = actor.email?.trim().toLowerCase();
  if (!email || confirm.trim().toLowerCase() !== email) {
    throw new AppError(400, "confirmacao_invalida", "Digite o e-mail da sua conta, exatamente como aparece acima, para confirmar.");
  }
  return callFn<{ replayed: boolean; workspaces: number }>(pool, "request_account_erasure", [actor.userId]);
}

/**
 * Mesmas recusas do banco (request_account_erasure), conferidas antes de efeitos fora dele (cancelar o plano no meio de
 * pagamento). O banco continua sendo a garantia; aqui só se evita cancelar um plano por um pedido que seria recusado.
 */
export async function erasurePrecheck(pool: pg.Pool, actor: Actor, confirm: string) {
  const email = actor.email?.trim().toLowerCase();
  if (!email || confirm.trim().toLowerCase() !== email) {
    throw new AppError(400, "confirmacao_invalida", "Digite o e-mail da sua conta, exatamente como aparece acima, para confirmar.");
  }
  const { rows: [r] } = await pool.query(`select
      exists (select 1 from app_private.platform_operators where user_id = $1) as operator,
      exists (select 1 from public.memberships m join public.memberships o on o.tenant_id = m.tenant_id and o.user_id <> $1 where m.user_id = $1) as shared,
      exists (select 1 from public.deployments d join public.memberships m on m.tenant_id = d.tenant_id and m.user_id = $1
              where not d.simulated and d.status in ('publicando', 'publicado', 'desconhecido')) as published`, [actor.userId]);
  if (r.operator) throw new Error("erasure_operator");
  if (r.shared) throw new Error("erasure_shared_workspace");
  if (r.published) throw new Error("erasure_published_site");
}

export async function isErased(pool: pg.Pool, userId: string): Promise<boolean> {
  return callFn<boolean>(pool, "is_account_erased", [userId]);
}

type Pending = { user_id: string; db_purged_at: string | null; auth_deleted_at: string | null; tweets_done_at: string | null };
export type ErasureResult = { userId: string; status: "concluida" | "aguardando" | "em_andamento"; error?: string };

/** Avança uma exclusão o quanto der. Sem adaptador (ex.: sem chave do X no app web), a etapa fica para o worker. */
export async function processErasure(pool: pg.Pool, userId: string, deps: { auth?: AuthAdmin; x?: XDeleter }): Promise<ErasureResult> {
  const step = (s: "auth" | "tweets") => callFn<{ completed: boolean }>(pool, "mark_erasure_step", [userId, s]);
  try {
    if ((await callFn<string>(pool, "purge_erased_account", [userId])) === "aguardando") return { userId, status: "aguardando" };
    const { rows: [e] } = await pool.query<Pending>("select * from public.pending_account_erasures() where user_id = $1", [userId]);
    if (!e) return { userId, status: "concluida" };
    let completed = false;
    if (!e.auth_deleted_at && deps.auth) {
      await deps.auth.deleteUser(userId);
      completed = (await step("auth")).completed;
    }
    if (!e.tweets_done_at && deps.x) {
      const { rows } = await pool.query<{ post_id: string; x_post_id: string }>("select * from public.erasure_pending_tweets($1)", [userId]);
      for (const p of rows) {
        await deps.x.deletePost(p.x_post_id);
        await pool.query("select public.mark_erasure_tweet_deleted($1)", [p.post_id]);
      }
      // Envio em voo ou de efeito desconhecido segura a etapa (o banco recusa); tenta de novo no próximo ciclo.
      completed = await step("tweets").then((r) => r.completed, (err: unknown) => {
        if (/erasure_tweets_pending/.test(String((err as Error)?.message))) return false;
        throw err;
      });
    }
    return { userId, status: completed ? "concluida" : "em_andamento" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "erro";
    await pool.query("select public.mark_erasure_error($1, $2)", [userId, msg]).catch(() => {});
    return { userId, status: "em_andamento", error: msg.slice(0, 200) };
  }
}

/** Ciclo do worker: todas as exclusões em aberto, a mais antiga primeiro. */
export async function processPendingErasures(pool: pg.Pool, deps: { auth?: AuthAdmin; x?: XDeleter }) {
  const { rows } = await pool.query<{ user_id: string; requested_at: string }>("select user_id, requested_at from public.pending_account_erasures()");
  const out: (ErasureResult & { overdueDays: number })[] = [];
  for (const r of rows) {
    const res = await processErasure(pool, r.user_id, deps);
    out.push({ ...res, overdueDays: Math.floor((Date.now() - new Date(r.requested_at).getTime()) / 86_400_000) });
  }
  return out;
}
