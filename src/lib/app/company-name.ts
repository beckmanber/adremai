import type pg from "pg";

/**
 * Nome comercial escolhido (decisão "nome" vigente, de execução não simulada). Sem nome escolhido, null:
 * quem chama decide o texto neutro. O nome provisório da empresa nunca é usado como nome comercial.
 */
export async function chosenName(c: pg.Pool | pg.PoolClient, companyId: string): Promise<string | null> {
  const { rows: [r] } = await c.query(`select d.value from public.decision_records d where d.company_id = $1 and d.topic = 'nome' and d.status = 'vigente'
      and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) order by d.version desc limit 1`, [companyId]);
  const v = typeof r?.value === "string" ? r.value.trim() : "";
  return v ? v : null;
}
