import { schedules } from "@trigger.dev/sdk";
import { sensitiveValues } from "../../../scripts/social/guards.mjs";
import { businessPreflight, publishBusinessTweet } from "../../../scripts/social/run.mjs";
import { postToX } from "../../../scripts/social/x.mjs";
import { defaultGateway } from "@/lib/ai/providers";
import { ACTION_CREDITS } from "@/lib/billing/catalog";
import { releaseCredits, reserveCredits, settleCredits } from "@/lib/billing/service";
import { withBrandRun } from "@/lib/content/brand-run";
import { BUSINESS_TWEET_AGENT, BUSINESS_TWEET_VERSION, businessTweetPromptHash, writeBusinessTweet } from "@/lib/content/business-tweet";
import { PgControlDb } from "@/lib/control/db";
import { getPool } from "@/lib/server/db";
import { claimDueCampaigns } from "@/lib/social/x-worker";
import { loadTweetFacts } from "@/lib/social/x-campaigns";

// Tweets sobre empresas de clientes na conta do Adremai (fundador, 09/11/2026). A cada 10 minutos pega as
// campanhas vencidas (a agenda avança ANTES de escrever: falha não vira repetição em sequência), confere as
// travas antes de pagar o modelo, escreve e publica. IA real só com ADREMAI_CONTENT_MODE=real; simulada nunca publica.
export const tweetsNegocios = schedules.task({
  id: "x-tweets-negocios",
  cron: { pattern: "*/10 * * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"], window: "5m" },
  maxDuration: 600,
  run: async (_payload, { ctx }) => {
    const pool = getPool();
    const deps = { pool, env: process.env, envValues: sensitiveValues(process.cwd()), postToX };
    const gw = defaultGateway({ ...process.env, ADREMAI_PROVIDER_MODE: process.env.ADREMAI_CONTENT_MODE === "real" ? "real" : "mock" });
    if (gw.mode === "mock") return { status: "ignorado", motivo: "IA simulada (ADREMAI_CONTENT_MODE != real): tweet simulado não é publicado" };
    // D32: o redator escreve sobre empresas reais; só a versão avaliada e liberada (agente + versão + hash) roda.
    const { rows: [rel] } = await pool.query("select app_private.agent_released($1, $2, $3) as ok", [BUSINESS_TWEET_AGENT.id, BUSINESS_TWEET_AGENT.version, businessTweetPromptHash()]);
    if (!rel?.ok) return { status: "ignorado", motivo: "redator de tweets sem liberação para empresas reais (D32)" };
    const due = await claimDueCampaigns(pool, new Date(), 5);
    const out: unknown[] = [];
    // Tarefa ligada à campanha (D44): publicado → concluída; qualquer outro fim → volta para a fila com o motivo.
    const closeTask = (id: string, ok: boolean, reason: string | null) => pool.query("select public.finish_task_tweet($1, $2, $3)", [id, ok, reason]).catch(() => {});
    for (const c of due) {
      const pre = await businessPreflight(deps, { key: c.key, companyId: c.companyId, tenantId: c.tenantId });
      if (pre) { out.push({ campanha: c.id, status: "ignorado", motivo: pre }); await closeTask(c.id, false, pre); continue; }
      const facts = await loadTweetFacts(pool, c.tenantId, c.companyId);
      if (!facts) { out.push({ campanha: c.id, status: "ignorado", motivo: "empresa sem nome ou estratégia reais" }); await closeTask(c.id, false, "sem nome ou estratégia"); continue; }
      // Créditos (ADR 0039): 1 por tweet, reservado antes de pagar o modelo. Recorrente é trabalho autônomo (pede plano em dia).
      let hold: string | null;
      try {
        hold = (await reserveCredits(pool, { tenantId: c.tenantId, companyId: c.companyId, action: "tweet", amount: ACTION_CREDITS.tweet,
          key: `tweet:${c.key}`, ref: c.id, autonomous: c.recurring })).holdId;
      } catch (e) {
        const motivo = String((e as Error)?.message ?? e).split(":")[0].slice(0, 60);
        out.push({ campanha: c.id, status: "ignorado", motivo });
        await closeTask(c.id, false, motivo === "sem_creditos" ? "sem créditos" : motivo === "pagamento_pendente" ? "pagamento pendente" : "sem plano");
        continue;
      }
      const giveBack = (why: string) => (hold ? releaseCredits(pool, c.tenantId, hold, why).catch(() => {}) : Promise.resolve());
      const { rows } = await pool.query(`select text from app_private.social_posts where automation = 'tweets_negocios' and status = 'publicado'
        and data ->> 'company_id' = $1 order by published_at desc limit 10`, [c.companyId]);
      const run = await withBrandRun(pool, `trigger:${ctx.run.id}`, `x-negocio:${c.id.slice(0, 8)}`, async (sctx) => {
        const gen = await writeBusinessTweet({ ...gw, db: new PgControlDb(pool) }, sctx, facts, rows.map((r) => r.text));
        return { value: gen, ok: gen.text !== null, detail: { versao: BUSINESS_TWEET_VERSION, chamadas: gen.calls, custo_micros: gen.costMicros.toString(), problemas: gen.problems } };
      }).catch((e) => ({ status: "erro" as const, erro: String((e as Error)?.message ?? e).slice(0, 300) }));
      if (run.status !== "ok") { out.push({ campanha: c.id, status: "ignorado", motivo: run.status }); await giveBack("redator_indisponivel"); await closeTask(c.id, false, "redator indisponível"); continue; }
      if (!run.value.text) { out.push({ campanha: c.id, status: "reprovado", problemas: run.value.problems }); await giveBack("reprovado"); await closeTask(c.id, false, "tweet reprovado nos critérios"); continue; }
      const r = await publishBusinessTweet(deps, { key: c.key, text: run.value.text, tenantId: c.tenantId, companyId: c.companyId, campaignId: c.id });
      out.push({ campanha: c.id, ...r });
      // Efeito desconhecido não fecha nem devolve (nem o crédito): a operação reconcilia antes.
      if (r.status === "publicado" && hold) await settleCredits(pool, c.tenantId, hold).catch(() => {});
      else if (r.status !== "efeito_desconhecido") await giveBack(String(r.status));
      if (r.status !== "efeito_desconhecido") await closeTask(c.id, r.status === "publicado", r.status === "publicado" ? null : r.status);
    }
    return { status: "ok", campanhas: out };
  },
});
