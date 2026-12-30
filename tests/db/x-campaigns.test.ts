import { beforeEach, describe, expect, it } from "vitest";
import { publishBusinessTweet } from "../../scripts/social/run.mjs";
import { BUSINESS_DAILY_PER_TENANT, setAutomation } from "../../scripts/social/store.mjs";
import { XPostError } from "../../scripts/social/x.mjs";
import { BUSINESS_TWEET_AGENT, businessTweetPromptHash } from "@/lib/content/business-tweet";
import { loadXState, startXCampaign, stopXCampaign, X_CONSENT_VERSION } from "@/lib/social/x-campaigns";
import { claimDueCampaigns } from "@/lib/social/x-worker";
import { useTestDb } from "../support/db";
import { createTenant, givePlan, pgError, type Tenant } from "../support/fixtures";

// Tweets sobre a empresa do cliente na conta oficial (fundador, 09/11/2026), no banco real, com X falso.
const KEYS = { X_API_KEY: "k", X_API_SECRET: "s", X_ACCESS_TOKEN: "t", X_ACCESS_TOKEN_SECRET: "ts" };

describe("X: tweets sobre a empresa do cliente", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const scope = (t: Tenant, role = "owner") => ({ tenantId: t.tenantId, companyId: t.companyId, role });
  let sent: string[];
  let behavior: "ok" | "rejeitado" | "desconhecido";
  const deps = (env: Record<string, string> = {}) => ({
    pool: db.pool, env: { ...KEYS, ...env }, envValues: [] as [string, string][],
    postToX: async (text: string) => {
      if (behavior !== "ok") throw new XPostError(behavior, behavior === "rejeitado" ? "403 Forbidden" : "timeout");
      sent.push(text);
      return { id: String(5000 + sent.length) };
    },
  });
  beforeEach(async () => {
    sent = [];
    behavior = "ok";
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days' where automation = 'tweets_negocios'");
    await setAutomation(db.pool, "tweets_negocios", "ativa", "teste");
    await db.pool.query("insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values ($1, $2, $3, 'teste') on conflict do nothing",
      [BUSINESS_TWEET_AGENT.id, BUSINESS_TWEET_AGENT.version, businessTweetPromptHash()]);
  });

  /** Empresa real com nome decidido pelo fundador e estratégia real (não simulada). */
  async function ready(name = "Lumen") {
    const t = await createTenant(db.pool, () => db.createUser(), name);
    // Tweets custam créditos e o recorrente pede plano (ADR 0039).
    await givePlan(db.pool, t.owner);
    await db.pool.query(`insert into public.decision_records (tenant_id, company_id, topic, version, value, decided_by_kind, decided_by)
      values ($1, $2, 'nome', 1, $3, 'fundador', $4)`, [t.tenantId, t.companyId, name, t.owner]);
    await db.pool.query(`insert into public.artifacts (tenant_id, company_id, kind, version, title, summary, content, simulated)
      values ($1, $2, 'estrategia', 1, 'Estratégia', 'Resumo', $3, false)`, [t.tenantId, t.companyId, JSON.stringify({ saida: { tese: {
        ideia: "Agenda de plantões para clínicas veterinárias", publico_alvo: "Clínicas com até dez veterinários", proposta_de_valor: "Troca de plantão sem planilha", diferencial: "Regras de folga embutidas",
      } } })]);
    return t;
  }

  it("sem liberação do redator (D32), a tela diz que está em liberação", async () => {
    const t = await ready("Sem Liberacao");
    await db.pool.query("delete from app_private.agents_released where agent_id = $1", [BUSINESS_TWEET_AGENT.id]);
    expect(await loadXState(db.pool, actor(t.owner), scope(t))).toMatchObject({ eligible: false, reason: expect.stringMatching(/liberação/) });
  });

  it("titular inicia com consentimento; uma campanha ativa por empresa; membro, viewer e outro tenant não", async () => {
    const t = await ready();
    const before = await loadXState(db.pool, actor(t.owner), scope(t));
    expect(before).toMatchObject({ eligible: true, campaign: null, posts: [], handle: "@adremaiofficial", consentVersion: X_CONSENT_VERSION });
    // "Agora" = amanhã às 18h UTC (15h em São Paulo): o próximo tweet às 12h é no dia seguinte, 15h UTC.
    const now = new Date(Date.now() + 86_400_000);
    now.setUTCHours(18, 0, 0, 0);
    const a = await startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "diaria", hour: 12 }, now);
    expect(new Date(a.nextRunAt).getTime() - now.getTime()).toBe(21 * 3600_000); // 12h em São Paulo do dia seguinte
    await startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "dias_uteis", hour: 9 });
    const { rows } = await db.pool.query("select status, frequency, consent_version from public.x_campaigns where company_id = $1 order by created_at", [t.companyId]);
    expect(rows.map((r) => r.status)).toEqual(["encerrada", "ativa"]);
    expect(rows[1]).toMatchObject({ frequency: "dias_uteis", consent_version: X_CONSENT_VERSION });

    const member = await db.createUser();
    await db.pool.query("insert into public.memberships (tenant_id, user_id, role) values ($1, $2, 'member')", [t.tenantId, member]);
    await expect(startXCampaign(db.pool, actor(member), scope(t, "member"), { frequency: "uma_vez", hour: 12 })).rejects.toMatchObject({ status: 403 });
    expect((await pgError(db.pool.query("select public.start_x_campaign($1, $2, $3, 'uma_vez', 12::smallint, 'America/Sao_Paulo', now(), 'x')",
      [member, t.tenantId, t.companyId]))).message).toBe("forbidden");
    const other = await ready("Outra");
    expect((await pgError(db.pool.query("select public.stop_x_campaign($1, $2, $3)", [other.owner, t.tenantId, t.companyId]))).message).toBe("forbidden");
    expect((await pgError(db.pool.query("select public.company_x_posts($1, $2, $3)", [other.owner, t.tenantId, t.companyId]))).message).toBe("forbidden");
    // RLS: o outro titular não enxerga a campanha.
    const seen = await db.asUser(other.owner, (c) => c.query("select id from public.x_campaigns where company_id = $1", [t.companyId]));
    expect(seen.rows).toEqual([]);

    // O avulso convive com a recorrente; parar encerra só a recorrente.
    await startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "uma_vez", hour: 12 });
    expect(await loadXState(db.pool, actor(t.owner), scope(t))).toMatchObject({ oncePending: true, campaign: { frequency: "dias_uteis" } });
    expect(await stopXCampaign(db.pool, actor(t.owner), scope(t))).toEqual({ stopped: true });
    expect((await loadXState(db.pool, actor(t.owner), scope(t))).campaign).toBeNull();
  });

  it("empresa fictícia, sem estratégia real ou arquivada não ganha tweet; avulso só uma vez em 24 h", async () => {
    const base = await ready("Ficticia");
    const { rows: [{ id }] } = await db.pool.query(`insert into public.companies (tenant_id, working_name, stage, entry_mode, created_by, data_class)
      values ($1, 'Ficticia', 'sem_ideia', 'dado', $2, 'sintetica') returning id`, [base.tenantId, base.owner]);
    const fake = { ...base, companyId: id as string };
    expect((await loadXState(db.pool, actor(fake.owner), scope(fake))).eligible).toBe(false);
    expect((await pgError(db.pool.query("select public.start_x_campaign($1, $2, $3, 'uma_vez', 12::smallint, 'America/Sao_Paulo', now(), 'x')",
      [fake.owner, fake.tenantId, fake.companyId]))).message).toBe("empresa_ficticia");

    const empty = await createTenant(db.pool, () => db.createUser(), "Vazia");
    await expect(startXCampaign(db.pool, actor(empty.owner), scope(empty), { frequency: "uma_vez", hour: 12 })).rejects.toMatchObject({ status: 409 });
    await db.pool.query(`insert into public.artifacts (tenant_id, company_id, kind, version, title, summary, content, simulated)
      values ($1, $2, 'estrategia', 1, 'E', 'R', $3, true)`, [empty.tenantId, empty.companyId, JSON.stringify({ saida: { tese: { ideia: "a", publico_alvo: "b", proposta_de_valor: "c" } } })]);
    expect((await loadXState(db.pool, actor(empty.owner), scope(empty))).reason).toMatch(/nome e a estratégia/);

    const t = await ready("Avulsa");
    await startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "uma_vez", hour: 12 });
    await expect(startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "uma_vez", hour: 12 })).rejects.toMatchObject({ message: "limite_tweet_avulso" });
  });

  it("worker: pega a vencida, avança a agenda antes de escrever, encerra 'uma vez' e publica com chave idempotente", async () => {
    const t = await ready("Plantao");
    await startXCampaign(db.pool, actor(t.owner), scope(t), { frequency: "uma_vez", hour: 12 });
    const due = await claimDueCampaigns(db.pool, new Date(Date.now() + 1000));
    const mine = due.filter((d) => d.companyId === t.companyId);
    expect(mine).toHaveLength(1);
    expect((await claimDueCampaigns(db.pool, new Date(Date.now() + 1000))).filter((d) => d.companyId === t.companyId)).toEqual([]);
    expect((await db.pool.query("select status from public.x_campaigns where company_id = $1", [t.companyId])).rows[0].status).toBe("encerrada");

    const text = "bip. Plantao organiza a troca de plantão de clínicas veterinárias sem planilha e sem grupo de mensagem às três da manhã.";
    const c = mine[0];
    const r = await publishBusinessTweet(deps(), { key: c.key, text, tenantId: t.tenantId, companyId: t.companyId, campaignId: c.id });
    expect(r.status).toBe("publicado");
    expect(sent).toEqual([text]);
    // Repetir a mesma ocorrência não publica de novo; a empresa respeita o intervalo mínimo.
    expect((await publishBusinessTweet(deps(), { key: c.key, text, tenantId: t.tenantId, companyId: t.companyId, campaignId: c.id })).status).toBe("bloqueado_limite");
    const st = await loadXState(db.pool, actor(t.owner), scope(t));
    expect(st.posts).toEqual([expect.objectContaining({ text, xPostId: "5001" })]);
    // Outro tenant não vê os tweets desta empresa pela própria empresa.
    const other = await ready("Vizinha");
    expect((await loadXState(db.pool, actor(other.owner), scope(other))).posts).toEqual([]);
  });

  it("travas: segredo, link, sem ruído robótico, pausa e teto diário barram antes do envio", async () => {
    const t = await ready("Trava");
    const key = (s: string) => `negocio:00000000-0000-4000-8000-000000000001:${s}`;
    const base = { tenantId: t.tenantId, companyId: t.companyId, campaignId: "00000000-0000-4000-8000-000000000001" };
    expect((await publishBusinessTweet(deps(), { ...base, key: key("a"), text: "bip. Trava agora tem site em trava.com.br para clínicas." })).status).toBe("bloqueado_seguranca");
    expect((await publishBusinessTweet(deps(), { ...base, key: key("b"), text: "Trava organiza plantões de clínicas veterinárias sem planilha nenhuma." })).status).toBe("bloqueado_seguranca");
    expect((await publishBusinessTweet(deps(), { ...base, key: "qualquer", text: "bip. Trava organiza plantões." })).status).toBe("bloqueado_origem");
    await setAutomation(db.pool, "tweets_negocios", "pausada", "teste");
    expect((await publishBusinessTweet(deps(), { ...base, key: key("c"), text: "bip. Trava organiza plantões de clínicas veterinárias sem planilha." })).status).toBe("bloqueado_pausa");
    await setAutomation(db.pool, "tweets_negocios", "ativa", "teste");
    expect((await publishBusinessTweet(deps({ SOCIAL_POSTING_DISABLED: "1" }), { ...base, key: key("d"), text: "bip. Trava organiza plantões de clínicas veterinárias sem planilha." })).status).toBe("bloqueado_pausa");
    // Freio de emergência (opcional, da operação): ligado, barra; desligado, não existe cota geral.
    await db.pool.query(`insert into app_private.social_posts (automation, status, idempotency_key, data, cost_micros) values ('tweets_negocios', 'publicado', 'freio:1', '{}', 15000)`);
    const r = await publishBusinessTweet(deps({ SOCIAL_X_CLIENT_MONTHLY_CAP_USD: "0.01" }), { ...base, key: key("e"), text: "bip. Trava organiza plantões de clínicas veterinárias sem planilha." });
    expect(r).toMatchObject({ status: "bloqueado_limite" });
    expect(sent).toEqual([]);
  });
});

describe("X: limites por conta (10/11/2026)", () => {
  const db = useTestDb();
  const actor = (u: string) => ({ userId: u, email: null });
  const KEYS2 = { X_API_KEY: "k", X_API_SECRET: "s", X_ACCESS_TOKEN: "t", X_ACCESS_TOKEN_SECRET: "ts" };

  async function company(owner: string, tenantId: string, name: string) {
    const { rows: [{ c }] } = await db.pool.query("select public.create_company($1, $2, $3, 'sem_ideia', 'dado') c", [owner, tenantId, name]);
    await db.pool.query(`insert into public.decision_records (tenant_id, company_id, topic, version, value, decided_by_kind, decided_by) values ($1, $2, 'nome', 1, $3, 'fundador', $4)`, [tenantId, c, name, owner]);
    await db.pool.query(`insert into public.artifacts (tenant_id, company_id, kind, version, title, summary, content, simulated) values ($1, $2, 'estrategia', 1, 'E', 'R', $3, false)`,
      [tenantId, c, JSON.stringify({ saida: { tese: { ideia: "Agenda de plantões", publico_alvo: "Clínicas", proposta_de_valor: "Troca sem planilha" } } })]);
    return { tenantId, companyId: c as string, role: "owner" };
  }

  it("uma conta com várias empresas: no máximo 3 tweets avulsos em 24 h e 3 campanhas recorrentes, mesmo com pedidos simultâneos", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Abuso");
    await givePlan(db.pool, t.owner);
    await db.pool.query("insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values ($1, $2, $3, 't') on conflict do nothing",
      [BUSINESS_TWEET_AGENT.id, BUSINESS_TWEET_AGENT.version, businessTweetPromptHash()]);
    const cs = await Promise.all(["A1", "A2", "A3", "A4", "A5"].map((n) => company(t.owner, t.tenantId, n)));
    const once = await Promise.allSettled(cs.map((s) => startXCampaign(db.pool, actor(t.owner), s, { frequency: "uma_vez", hour: 12 })));
    expect(once.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(once.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.message === "limite_tweet_conta")).toBe(true);
    const rec = await Promise.allSettled(cs.map((s) => startXCampaign(db.pool, actor(t.owner), s, { frequency: "diaria", hour: 12 })));
    expect(rec.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(BUSINESS_DAILY_PER_TENANT).toBe(3); // o mesmo número da migração 037
    // Trocar a frequência de uma empresa que já tem campanha não conta como nova.
    const active = (await db.pool.query("select company_id from public.x_campaigns where tenant_id = $1 and status = 'ativa' and frequency = 'diaria'", [t.tenantId])).rows[0].company_id;
    await startXCampaign(db.pool, actor(t.owner), cs.find((c) => c.companyId === active)!, { frequency: "semanal", hour: 9 });
  });

  it("sem cota geral: muitas contas tweetam no mesmo dia; e os tweets de clientes não gastam o teto das threads da marca", async () => {
    await setAutomation(db.pool, "tweets_negocios", "ativa", "teste");
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '40 days'");
    const sent: string[] = [];
    const deps = { pool: db.pool, env: { ...KEYS2, SOCIAL_X_MONTHLY_CAP_USD: "0.05" }, envValues: [] as [string, string][], postToX: async (x: string) => { sent.push(x); return { id: String(sent.length) }; } };
    const words = ["alfa", "beta", "gama", "delta", "epsilon", "zeta", "teta", "iota", "kapa", "lambda", "omicron", "sigma", "omega", "rho", "tau", "phi", "chi", "psi", "eta", "nu", "xi", "mu", "pi", "upsilon", "digama"];
    for (let i = 0; i < 25; i++) {
      const t = await createTenant(db.pool, () => db.createUser(), `Conta${i}`);
      const c = await company(t.owner, t.tenantId, `Empresa ${words[i]}`);
      const r = await publishBusinessTweet(deps, { key: `negocio:00000000-0000-4000-8000-1000000000${String(i).padStart(2, "0")}:x`,
        text: `bip. Empresa ${words[i]} resolve um problema de ${words[(i + 7) % 25]} com ${words[(i + 13) % 25]} para quem precisa.`, tenantId: t.tenantId, companyId: c.companyId, campaignId: "00000000-0000-4000-8000-000000000000" });
      expect(r.status).toBe("publicado");
    }
    // 25 tweets de clientes (US$ 0,375) passaram do teto da marca (US$ 0,05) sem bloquear nada; a marca segue com o próprio teto.
    const { costThisMonthMicros } = await import("../../scripts/social/store.mjs");
    expect(await costThisMonthMicros(db.pool, "marca")).toBe(0n);
    expect(await costThisMonthMicros(db.pool, "clientes")).toBe(375000n);
  });

  it("worker: no máximo 3 tweets por conta em 24 h, por mais campanhas que ela tenha", async () => {
    const t = await createTenant(db.pool, () => db.createUser(), "Worker");
    await setAutomation(db.pool, "tweets_negocios", "ativa", "teste");
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days' where automation = 'tweets_negocios'");
    const sent: string[] = [];
    const deps = { pool: db.pool, env: KEYS2, envValues: [] as [string, string][], postToX: async (x: string) => { sent.push(x); return { id: String(sent.length) }; } };
    const results = [];
    for (let i = 0; i < 5; i++) {
      const c = await company(t.owner, t.tenantId, `W${i}`);
      results.push((await publishBusinessTweet(deps, { key: `negocio:00000000-0000-4000-8000-00000000000${i}:x`, text: [`bip. W0 organiza plantões de clínicas veterinárias sem planilha.`, `bzzzt. W1 concilia Pix de lojas pequenas sem extrato na mão.`,
          `[processando...] W2 mede o custo de nuvem antes do merge.`, `boop. W3 escreve laudos de vistoria a partir de fotos.`, `blip. W4 prepara simulados para concursos de tecnologia.`][i],
        tenantId: t.tenantId, companyId: c.companyId, campaignId: "00000000-0000-4000-8000-000000000000" })).status);
    }
    expect(results).toEqual(["publicado", "publicado", "publicado", "bloqueado_limite", "bloqueado_limite"]);
    expect(sent).toHaveLength(3);
  });
});
