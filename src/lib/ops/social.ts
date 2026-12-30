import type pg from "pg";

// Painel interno das automações do X (D39). Leitura com a conexão do servidor (app_private):
// só é chamada DEPOIS de `isOperator`. Texto barrado por segurança nunca é guardado nem mostrado.

export type SocialPost = {
  id: string; automation: string; status: string; text: string | null; reasons: string[]; change_shas: string[]; stage: string | null;
  data: Record<string, unknown>; x_post_id: string | null; cost_micros: string; created_at: Date; published_at: Date | null;
};

export async function loadSocialOverview(pool: pg.Pool) {
  const q = async <T>(sql: string) => (await pool.query(sql)).rows as T[];
  const [automations, posts, queue, nopost, cost] = await Promise.all([
    q<{ id: string; status: string; note: string | null; updated_at: Date; updated_by: string }>(
      "select id, status, note, updated_at, updated_by from app_private.social_automations order by id"),
    q<SocialPost>(`select id, automation, status, text, reasons, change_shas, stage, data, x_post_id, cost_micros::text, created_at, published_at
      from app_private.social_posts order by created_at desc limit 200`),
    q<{ sha: string; subject: string; committed_at: Date }>(`select sha, subject, committed_at from app_private.social_changes
      where origin = 'conhecida' and not nopost and kind = 'alteracao' and post_id is null and dismissed_reason is null order by committed_at`),
    q<{ sha: string; subject: string; committed_at: Date; origin: string; reason: string | null; nopost: boolean; dismissed_reason: string | null }>(
      `select sha, subject, committed_at, origin, reason, nopost, dismissed_reason from app_private.social_changes
       where nopost or origin = 'incerta' or dismissed_reason is not null order by committed_at desc limit 100`),
    q<{ month: string; total: string }>(`select
      coalesce(sum(cost_micros) filter (where created_at >= date_trunc('month', now())), 0)::text as month,
      coalesce(sum(cost_micros), 0)::text as total
      from app_private.social_posts where status in ('enviando', 'publicado', 'efeito_desconhecido')`),
  ]);
  const by = (statuses: string[]) => posts.filter((p) => statuses.includes(p.status));
  return {
    automations, queue,
    published: by(["publicado"]),
    blockedNoPost: { posts: by(["bloqueado_naopostavel"]), changes: nopost },
    blockedSecurity: by(["bloqueado_seguranca"]),
    failures: by(["falhou", "efeito_desconhecido", "sem_dados", "bloqueado_limite", "bloqueado_origem", "bloqueado_pausa"]),
    inFlight: by(["enviando"]),
    cost: cost[0],
  };
}
