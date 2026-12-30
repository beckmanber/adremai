// Demonstração F3 no Supabase de TESTE: a Adremai trabalha com o navegador fechado.
// Uso:
//   node --env-file=.env.local scripts/routines-demo.mjs setup   → cria empresa de demonstração e 2 rotinas vencendo no próximo minuto
//   npx trigger.dev@4.8.1 dev                                     → worker local (sem navegador, sem Next); o cron "routine-tick" dispara
//   node --env-file=.env.local scripts/routines-demo.mjs report  → mostra ocorrências, quem executou, tarefas, mensagens e fontes
// Sem custo de IA: rotinas sem "model.generate" e ADREMAI_PROVIDER_MODE=mock.
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ausente (.env.local)");
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const pool = new pg.Pool({ connectionString: url, max: 2, ssl: local ? undefined : { rejectUnauthorized: false } });
const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
const TAG = "Demonstração F3 (navegador fechado)";

async function setup() {
  const user = randomUUID();
  await q("insert into auth.users (id, email) values ($1, $2)", [user, `demo-f3-${user.slice(0, 8)}@adremai.invalid`]);
  const [{ t }] = await q("select public.create_workspace($1, $2) t", [user, TAG]);
  const [{ c }] = await q("select public.create_company($1, $2, 'Padaria Demo', 'sem_ideia', 'dado') c", [user, t]);
  await q("select public.start_conversation($1, $2, $3)", [user, t, c]);
  const make = async (kind, name, objective, tools) => {
    const [{ id }] = await q(`select public.create_routine($1, $2, $3, $4, $5, $6, '', '{"frequency":"diaria","time":"02:00"}', 'America/Sao_Paulo', $7,
      'USD', 0, 'mes', 0, 0, now() + interval '90 days', date_trunc('minute', now()) + interval '1 minute') id`,
      [user, t, c, kind, name, objective, JSON.stringify(tools)]);
    return id;
  };
  const night = await make("night_shift", "Night Shift", "Revisar pendências e preparar tarefas.", ["tasks.write", "report.write", "preview.expire"]);
  const comp = await make("compliance_monitor", "Monitoramento de conformidade", "Revisar fontes oficiais.", ["tasks.write", "report.write", "compliance.fetch"]);
  console.log(JSON.stringify({ tenant: t, company: c, routines: { night_shift: night, compliance_monitor: comp } }, null, 2));
}

async function report() {
  const [w] = await q("select id from public.workspaces where name = $1 order by created_at desc limit 1", [TAG]);
  if (!w) throw new Error("rode setup antes");
  const occ = await q(`select r.kind, x.scheduled_for, x.trigger, x.status, x.skip_reason, x.summary, x.cost_micros, x.finished_at,
      (select string_agg(distinct e.actor, ', ') from public.run_events e where e.run_id = x.run_id and e.actor like 'trigger:%') as worker,
      u.state as run_state
    from public.routine_runs x join public.routines r on r.id = x.routine_id left join public.runs u on u.id = x.run_id
    where r.tenant_id = $1 order by x.scheduled_for, r.kind`, [w.id]);
  console.log("== ocorrências"); console.table(occ.map((o) => ({ ...o, summary: o.summary?.slice(0, 120) })));
  console.log("== tarefas"); console.table(await q("select origin, dedupe_key, kind, status from public.tasks where tenant_id = $1 order by created_at", [w.id]));
  console.log("== mensagens da cofundadora");
  for (const m of await q("select created_at, simulated, body from public.messages where tenant_id = $1 and role = 'cofundadora' order by created_at", [w.id])) {
    console.log(`- ${m.created_at.toISOString()} simulado=${m.simulated}: ${m.body.slice(0, 300)}`);
  }
  console.log("== achados de compliance"); console.table(await q("select source_id, kind, status from public.compliance_findings where tenant_id = $1 order by source_id", [w.id]));
  console.log("== consultas às fontes oficiais (cache global)");
  console.table(await q(`select distinct on (source_id) source_id, ok, http_status, error, checked_at, left(content_hash, 12) hash
    from public.compliance_source_checks where source_id !~ '^T' order by source_id, checked_at desc`));
}

try {
  if (process.argv[2] === "setup") await setup();
  else if (process.argv[2] === "report") await report();
  else console.error("uso: setup | report");
} finally {
  await pool.end();
}
