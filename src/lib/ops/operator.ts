import type pg from "pg";

// Backoffice do operador (D30, ADR 0012). Leitura com a conexão do servidor, que ignora a RLS:
// só é chamada DEPOIS de `isOperator`, e o resultado nunca vai para o workspace dos clientes.
// Nada aqui escreve no banco; conceder operador é ato manual (scripts/operator.mjs).

export async function isOperator(pool: pg.Pool, userId: string): Promise<boolean> {
  const { rows } = await pool.query("select 1 from app_private.platform_operators where user_id = $1", [userId]);
  return rows.length === 1;
}

export async function loadOperatorOverview(pool: pg.Pool) {
  const q = async <T = Record<string, unknown>>(sql: string) => (await pool.query(sql)).rows as T[];
  const [sources, findings, routines, companies, live] = await Promise.all([
    q<{ id: string; title: string; url: string; check_interval_hours: number; checked_at: Date | null; ok: boolean | null; error: string | null }>(
      `select s.id, s.title, s.url, s.check_interval_hours, k.checked_at, k.ok, k.error from public.compliance_sources s
       left join lateral (select * from public.compliance_source_checks k where k.source_id = s.id order by k.checked_at desc limit 1) k on true
       where s.active order by s.id`),
    q<{ source_id: string; kind: string; status: string; n: string }>(
      `select f.source_id, f.kind, f.status, count(*)::text as n from public.compliance_findings f
       join public.compliance_sources s on s.id = f.source_id and s.active group by 1, 2, 3 order by 1, 2, 3`),
    q<{ kind: string; status: string; n: string }>("select kind, status, count(*)::text as n from public.routines group by 1, 2 order by 1, 2"),
    q<{ data_class: string; n: string }>("select data_class, count(*)::text as n from public.companies group by 1 order by 1"),
    q<{ cap_micros: string; reserved_micros: string; spent_micros: string }>(
      "select cap_micros::text, reserved_micros::text, spent_micros::text from public.budget_accounts where scope = 'platform_live' and currency = 'USD'"),
  ]);
  return { sources, findings, routines, companies, live: live[0] ?? null };
}
