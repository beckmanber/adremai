import type pg from "pg";
import { withTransaction } from "../server/db";
import { nextTweetAt, type Frequency } from "./x-campaigns";

// Lado do worker das campanhas de tweet (servidor, sem RLS): pega as vencidas e avança a agenda na mesma
// transação, com `skip locked` (dois workers não pegam a mesma). A ocorrência vira a chave idempotente do post.

export type DueCampaign = { id: string; tenantId: string; companyId: string; slot: string; key: string; recurring: boolean };

export function claimDueCampaigns(pool: pg.Pool, now: Date, limit = 5): Promise<DueCampaign[]> {
  return withTransaction(pool, async (c) => {
    const { rows } = await c.query(
      `select k.id, k.tenant_id, k.company_id, k.frequency, k.hour, k.timezone, k.next_run_at, k.created_at, co.archived_at, co.data_class
         from public.x_campaigns k join public.companies co on co.tenant_id = k.tenant_id and co.id = k.company_id
        where k.status = 'ativa' and k.next_run_at <= $1 order by k.next_run_at limit $2 for update of k skip locked`, [now, limit]);
    const out: DueCampaign[] = [];
    for (const r of rows) {
      const gone = r.archived_at !== null || r.data_class !== "real";
      const next = gone ? null : nextTweetAt(r.frequency as Frequency, r.hour, new Date(r.created_at), now, r.timezone);
      await c.query(`update public.x_campaigns set last_run_at = $2, next_run_at = $3,
          status = case when $3::timestamptz is null then 'encerrada' else status end, ended_at = case when $3::timestamptz is null then now() else ended_at end
        where id = $1`, [r.id, now, next]);
      if (gone) continue;
      const slot = new Date(r.next_run_at).toISOString();
      out.push({ id: r.id, tenantId: r.tenant_id, companyId: r.company_id, slot, key: `negocio:${r.id}:${slot}`, recurring: r.frequency !== "uma_vez" });
    }
    return out;
  });
}
