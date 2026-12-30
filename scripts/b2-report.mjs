// Relatório do B2 (agentes de criação com IA real), lido do banco: por execução de agente, cada
// chamada com tokens, cache, buscas, custo e duração; status, tentativas e critérios reprovados.
// Somente leitura. Uso: node --env-file=.env.local scripts/b2-report.mjs <email-do-titular> <desde-ISO>
import pg from "pg";

const [email, since] = process.argv.slice(2);
if (!email || !since) throw new Error("uso: b2-report.mjs <email> <desde-ISO>");
const url = process.env.DATABASE_URL;
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const pool = new pg.Pool({ connectionString: url, max: 2, ssl: local ? undefined : { rejectUnauthorized: false } });
const q = async (sql, p = []) => (await pool.query(sql, p)).rows;

const runs = await q(`select a.id, a.run_id, a.agent_id, a.status, a.trigger, a.model_calls, a.cost_micros, a.usage, a.quality, a.error,
    a.created_at, a.finished_at, co.working_name as company
  from public.agent_runs a join public.companies co on co.id = a.company_id
  join public.memberships m on m.tenant_id = a.tenant_id and m.role = 'owner' join auth.users u on u.id = m.user_id
  where lower(u.email) = lower($1) and a.created_at >= $2 and a.agent_id in ('estrategista','pesquisador_mercado','criador_nomes','designer_marca','redator')
  order by a.created_at`, [email, since]);
const usd = (m) => `US$ ${(Number(m) / 1e6).toFixed(4).replace(".", ",")}`;
const k = (n) => `${Math.round(Number(n ?? 0) / 1000)} mil`;
let total = 0;
const byAgent = {};
const lines = ["| Empresa | Agente | Origem | Resultado | Chamadas | Entrada (cache lido / gravado) | Saída | Buscas | Custo | Duração | Motivo |", "|---|---|---|---|---|---|---|---|---|---|---|"];
const calls = [];
for (const r of runs) {
  const led = await q(`select amount_micros, usage, created_at from public.usage_ledger where run_id = $1 and kind = 'settle' order by created_at`, [r.run_id]);
  const sum = (f) => led.reduce((n, l) => n + Number(l.usage?.[f] ?? 0), 0);
  const cost = led.reduce((n, l) => n + Number(l.amount_micros), 0);
  total += cost;
  (byAgent[r.agent_id] ??= []).push({ cost, status: r.status });
  const failed = (r.quality?.gates ?? []).filter((g) => g.hard && !g.passed).map((g) => `${g.id}${g.detail ? ` (${g.detail})` : ""}`).join("; ");
  const dur = r.finished_at ? `${Math.round((new Date(r.finished_at) - new Date(r.created_at)) / 60000)} min` : "—";
  const at = r.usage?.attempts ? `${r.usage.attempts.research}+${r.usage.attempts.continuations} pesquisa, ${r.usage.attempts.synthesis} síntese` : `${led.length}`;
  lines.push(`| ${r.company} | ${r.agent_id} | ${r.trigger} | ${r.status} | ${at} | ${k(sum("inputTokens"))} (${k(sum("cachedInputTokens"))} / ${k(sum("cacheWriteInputTokens"))}) | ${k(sum("outputTokens"))} | ${sum("webSearches")} | ${usd(cost)} | ${dur} | ${(failed || r.error || "").replaceAll("|", "/").slice(0, 300)} |`);
  for (const l of led) calls.push(`| ${r.company} | ${r.agent_id} | ${k(l.usage?.inputTokens)} | ${k(l.usage?.cachedInputTokens)} | ${k(l.usage?.cacheWriteInputTokens)} | ${k(l.usage?.outputTokens)} | ${l.usage?.webSearches ?? 0} | ${usd(l.amount_micros)} |`);
}
const agentRows = Object.entries(byAgent).map(([a, xs]) => {
  const c = xs.map((x) => x.cost).sort((p, n) => p - n);
  return `| ${a} | ${xs.length} | ${xs.filter((x) => x.status === "concluida").length} | ${usd(c.reduce((p, n) => p + n, 0) / c.length)} | ${usd(c[0])} – ${usd(c.at(-1))} |`;
});
const live = (await q("select cap_micros, spent_micros, reserved_micros from public.budget_accounts where scope = 'platform_live'"))[0];
console.log([`Total de IA nas execuções listadas: ${usd(total)}. Teto global de IA real: cap ${usd(live.cap_micros)}, gasto acumulado ${usd(live.spent_micros)}, reservado ${usd(live.reserved_micros)}.`, "",
  "## Por execução", "", ...lines, "", "## Por agente", "", "| Agente | Execuções | Aprovadas | Custo médio | Faixa |", "|---|---|---|---|---|", ...agentRows, "",
  "## Por chamada", "", "| Empresa | Agente | Entrada | Cache lido | Cache gravado | Saída | Buscas | Custo |", "|---|---|---|---|---|---|---|---|", ...calls].join("\n"));
await pool.end();
