// Laboratório de agentes (A1) no Supabase de TESTE. Nada aqui chama modelo de IA.
// Uso:
//   npm run agent:lab -- setup <email-do-fundador>   → empresa FICTÍCIA no workspace do fundador, com contexto sintético
//                                                      e um Night Shift com revisão por agente (agenda diária 02:00, US$ 0,01/execução)
//   npm run agent:lab -- live-budget <usd>           → cria/ajusta o teto GLOBAL de IA real ('platform_live'). Exige autorização do fundador.
//   npm run agent:lab -- report                      → execuções de agente, custos, tokens e uso do teto global de IA real
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL ausente (.env.local)");
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const pool = new pg.Pool({ connectionString: url, max: 2, ssl: local ? undefined : { rejectUnauthorized: false } });
const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
const NAME = "Padaria Grão Fino (fictícia, teste de agente)";

// Contexto 100% fictício: nenhuma pessoa, empresa ou dado real.
const CONTEXT = {
  nome: "Padaria Grão Fino (fictícia)",
  setor: "Alimentação: padaria artesanal de bairro",
  localizacao: "Bairro residencial de uma capital brasileira (fictício)",
  estagio: "Funcionando há 2 anos, loja física única",
  proposta: "Pão de fermentação natural feito no dia, com entrega a pé no bairro até as 8h",
  publico: "Famílias do bairro que tomam café da manhã em casa e valorizam pão fresco",
  oferta: "Assinatura semanal de pães (3 entregas) e venda no balcão",
  preco: "Assinatura R$ 59 por semana; pão avulso R$ 18",
  canais: "Balcão, grupo de WhatsApp do condomínio e indicação boca a boca",
  concorrentes_citados: "Duas padarias tradicionais e um supermercado a 500 m",
  metricas: "120 assinantes ativos; 15% cancelam por mês",
  restricoes: "Forno com capacidade de 400 pães por dia; sem verba para mídia paga neste trimestre",
  objetivos: "Chegar a 200 assinantes sem perder qualidade",
};

async function setup(email) {
  if (!email) throw new Error("informe o e-mail da sua conta: setup <email>");
  const [user] = await q("select id from auth.users where lower(email) = lower($1)", [email]);
  if (!user) throw new Error("usuário não encontrado: entre uma vez no app com esse e-mail");
  const [ws] = await q("select tenant_id from public.memberships where user_id = $1 and role = 'owner' order by created_at limit 1", [user.id]);
  if (!ws) throw new Error("usuário sem workspace próprio: crie uma empresa no app antes");
  const [exists] = await q("select id from public.companies where tenant_id = $1 and working_name = $2 and data_class = 'sintetica'", [ws.tenant_id, NAME]);
  const companyId = exists?.id ?? (await q("select public.create_synthetic_company($1, $2, $3, $4) id", [user.id, ws.tenant_id, NAME, JSON.stringify(CONTEXT)]))[0].id;
  const [tenantAcc] = await q("select id from public.budget_accounts where scope = 'tenant' and tenant_id = $1 and currency = 'USD'", [ws.tenant_id]);
  if (!tenantAcc) await q("insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', 1000000)", [ws.tenant_id]);
  const [routine] = await q("select id from public.routines where company_id = $1 and kind = 'night_shift' and status <> 'cancelada'", [companyId]);
  const routineId = routine?.id ?? (await q(`select public.create_routine($1, $2, $3, 'night_shift', 'Night Shift com revisão por IA',
      'Revisar pendências e o contexto da empresa fictícia e propor o próximo passo interno.', '', '{"frequency":"diaria","time":"02:00"}',
      'America/Sao_Paulo', $4, 'USD', 10000, 'mes', 100000, 400000, now() + interval '90 days',
      (date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '1 day 2 hours') at time zone 'America/Sao_Paulo') id`,
    [user.id, ws.tenant_id, companyId, JSON.stringify(["tasks.write", "report.write", "agent.review", "model.generate"])]))[0].id;
  console.log(JSON.stringify({ tenant: ws.tenant_id, company: companyId, routine: routineId, url: `/empresas/${companyId}` }, null, 2));
}

async function liveBudget(usd) {
  const micros = Math.round(Number(usd) * 1_000_000);
  if (!Number.isFinite(micros) || micros < 0 || micros > 25_000_000) throw new Error("valor em US$ entre 0 e 25 (B2 de criação: teto proposto US$ 20)");
  await q(`insert into public.budget_accounts (scope, currency, cap_micros) values ('platform_live', 'USD', $1)
    on conflict (currency) where scope = 'platform_live' do update set cap_micros = excluded.cap_micros`, [micros]);
  console.table(await q("select scope, cap_micros, reserved_micros, spent_micros from public.budget_accounts where scope = 'platform_live'"));
}

async function report() {
  console.log("== teto global de IA real");
  console.table(await q("select cap_micros, reserved_micros, spent_micros, cap_micros - reserved_micros - spent_micros as livre_micros from public.budget_accounts where scope = 'platform_live'"));
  console.log("== execuções de agente (empresas fictícias)");
  console.table((await q(`select a.created_at, c.working_name, a.agent_id, a.model, a.trigger, a.status, a.skip_reason, a.simulated, a.model_calls,
      a.usage->>'inputTokens' as tok_in, a.usage->>'outputTokens' as tok_out, a.cost_micros, a.quality->>'passed' as qualidade_ok
    from public.agent_runs a join public.companies c on c.id = a.company_id order by a.created_at desc limit 30`)));
  console.log("== reservas reais retidas (estado desconhecido exige reconciliação)");
  console.table(await q(`select r.id, r.status, r.amount_micros, r.created_at from public.reservations r
    join public.reservation_lines l on l.reservation_id = r.id join public.budget_accounts b on b.id = l.account_id
    where b.scope = 'platform_live' and r.status in ('held', 'effect_unknown')`));
}

try {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "setup") await setup(arg);
  else if (cmd === "live-budget") await liveBudget(arg);
  else if (cmd === "report") await report();
  else console.error("uso: setup <email> | live-budget <usd> | report");
} finally {
  await pool.end();
}
