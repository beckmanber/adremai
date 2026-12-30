import type pg from "pg";
import type { Actor } from "../auth/session";
import { withUserRls } from "../server/db";

// Resultados das avaliações dos agentes de criação (B2) nas empresas do próprio usuário, lidos
// com a RLS dele: só o que ele já pode ver no workspace, reunido numa tela de revisão.

const CREATION = ["estrategista", "pesquisador_mercado", "criador_nomes", "designer_marca", "redator"];

export async function loadCreationEvaluations(pool: pg.Pool, actor: Actor) {
  return withUserRls(pool, actor.userId, async (c) => {
    const runs = (await c.query(`select a.id, a.company_id, co.working_name as company, a.agent_id, a.agent_version, a.model, a.trigger, a.status,
        a.model_calls, a.cost_micros::text, a.usage, a.quality, a.result, a.error, a.created_at, a.finished_at
      from public.agent_runs a join public.companies co on co.id = a.company_id
      where a.agent_id = any($1) order by a.created_at desc limit 80`, [CREATION])).rows;
    const companies = [...new Set(runs.map((r) => r.company_id as string))];
    const artifacts = companies.length ? (await c.query(`select id, company_id, kind, version, title, status, simulated, created_at
      from public.artifacts where company_id = any($1) order by created_at`, [companies])).rows : [];
    const builds = companies.length ? (await c.query(`select b.company_id, b.status, b.execution, b.created_at,
        (select count(*)::int from public.previews p where p.build_id = b.id and p.status = 'ativa' and p.expires_at > now()) as previews
      from public.builds b where b.company_id = any($1) order by b.version desc`, [companies])).rows : [];
    return { runs, artifacts, builds };
  });
}
