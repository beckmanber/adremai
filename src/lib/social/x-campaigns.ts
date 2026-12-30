import type pg from "pg";
import { creditBalance } from "../billing/service";
import { z } from "zod";
import { AppError } from "../app/errors";
import type { Scope } from "../app/service";
import type { Actor } from "../auth/session";
import { nextOccurrence, type Schedule } from "../routines/schedule";
import { BUSINESS_TWEET_AGENT, businessTweetPromptHash } from "../content/business-tweet";
import { callFn, withUserRls } from "../server/db";
import { DEFAULT_HOUR, FREQUENCIES, X_CONSENT_TEXT, X_CONSENT_VERSION, X_HANDLE, type Frequency } from "./x-shared";

// Tweets sobre o negócio do cliente na conta oficial do Adremai (fundador, 09/11/2026). O app só registra a
// campanha (com o consentimento do titular) e lista o que já saiu; quem escreve e publica é o worker do X
// (src/trigger/social), com as mesmas travas, limites e teto das outras automações da conta.

export { DEFAULT_HOUR, FREQUENCIES, FREQUENCY_LABEL, X_CONSENT_TEXT, X_CONSENT_VERSION, X_HANDLE, type Frequency } from "./x-shared";
const TZ = "America/Sao_Paulo";
const TWEET_AGENT = { ...BUSINESS_TWEET_AGENT, get hash() { return businessTweetPromptHash(); } };

export const XCampaignInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), frequency: z.enum(FREQUENCIES), hour: z.number().int().min(0).max(23).default(DEFAULT_HOUR), consent: z.literal(X_CONSENT_VERSION) }),
  z.object({ action: z.literal("stop") }),
]);

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** Dia da semana (0 = domingo) no fuso. */
function weekday(at: Date, tz: string) {
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(at));
}

/** Agenda equivalente na regra das rotinas; "uma vez" não tem agenda (sai no próximo ciclo do worker). */
export function scheduleOf(f: Frequency, hour: number, startedAt: Date, tz = TZ): Schedule | null {
  if (f === "uma_vez") return null;
  if (f === "diaria") return { frequency: "diaria", time: hh(hour) };
  if (f === "dias_uteis") return { frequency: "semanal", time: hh(hour), weekdays: [1, 2, 3, 4, 5] };
  return { frequency: "semanal", time: hh(hour), weekdays: [weekday(startedAt, tz)] };
}

/** Próximo tweet depois de `after`. Null = campanha "uma vez" já cumprida. */
export function nextTweetAt(f: Frequency, hour: number, startedAt: Date, after: Date, tz = TZ): Date | null {
  const s = scheduleOf(f, hour, startedAt, tz);
  return s ? nextOccurrence(s, tz, after).at : null;
}

export type TweetFacts = { name: string; ideia: string; publico: string; proposta: string; diferencial: string | null };

/** O que o tweet pode dizer: só decisões e estratégia reais (não simuladas) e vigentes. Null = ainda não há. */
export async function loadTweetFacts(c: pg.Pool | pg.PoolClient, tenantId: string, companyId: string): Promise<TweetFacts | null> {
  const { rows: [r] } = await c.query(
    `select (select d.value from public.decision_records d where d.tenant_id = $1 and d.company_id = $2 and d.topic = 'nome' and d.status = 'vigente'
               and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) limit 1) as name,
            a.content #> '{saida,tese}' as tese
       from public.companies c
       left join lateral (select content from public.artifacts a where a.tenant_id = $1 and a.company_id = $2 and a.kind = 'estrategia'
                            and a.status = 'valido' and not a.simulated order by a.version desc limit 1) a on true
      where c.tenant_id = $1 and c.id = $2`, [tenantId, companyId]);
  const t = r?.tese;
  if (!r?.name || !t?.ideia || !t?.publico_alvo || !t?.proposta_de_valor) return null;
  // O nome vai literalmente para um tweet público: só nome curto, sem link, menção, hashtag, e-mail ou número de contato.
  if (!plausibleName(String(r.name))) return null;
  const cut = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
  return { name: cut(r.name, 120), ideia: cut(t.ideia, 300), publico: cut(t.publico_alvo, 400), proposta: cut(t.proposta_de_valor, 400), diferencial: t.diferencial ? cut(t.diferencial, 400) : null };
}

/** Nome que pode aparecer num tweet público da conta do Adremai. */
export function plausibleName(n: string): boolean {
  const v = n.trim();
  return v.length >= 2 && v.length <= 40 && !/https?:|www\.|\.[a-z]{2,}\b|[@#]|\d{4,}|[\p{Cc}]/iu.test(v);
}

export type XState = {
  handle: string; consentVersion: string; consentText: string;
  eligible: boolean; reason: string | null;
  /** Campanha recorrente ativa. */
  campaign: { id: string; frequency: Frequency; hour: number; nextRunAt: string | null; createdAt: string } | null;
  /** Tweet avulso pedido e ainda não processado. */
  oncePending: boolean;
  posts: { id: string; text: string; publishedAt: string; xPostId: string | null }[];
};

export async function loadXState(pool: pg.Pool, actor: Actor, s: Scope): Promise<XState> {
  const { ks, company } = await withUserRls(pool, actor.userId, async (c) => ({
    ks: (await c.query(`select id, frequency, hour, next_run_at, created_at from public.x_campaigns
      where tenant_id = $1 and company_id = $2 and status = 'ativa'`, [s.tenantId, s.companyId])).rows,
    company: (await c.query("select data_class, archived_at from public.companies where tenant_id = $1 and id = $2", [s.tenantId, s.companyId])).rows[0],
  }));
  const campaign = ks.find((x) => x.frequency !== "uma_vez");
  const oncePending = ks.some((x) => x.frequency === "uma_vez");
  const facts = await loadTweetFacts(pool, s.tenantId, s.companyId);
  const posts = await callFn<XState["posts"]>(pool, "company_x_posts", [actor.userId, s.tenantId, s.companyId]);
  const { rows: [rel] } = await pool.query("select app_private.agent_released($1, $2, $3) as ok", [TWEET_AGENT.id, TWEET_AGENT.version, TWEET_AGENT.hash]);
  const reason = company?.data_class !== "real" ? "Disponível para empresas reais: a conta do Adremai não publica sobre negócios fictícios."
    : company?.archived_at ? "Empresa arquivada."
    : !facts ? "Disponível quando o nome e a estratégia da empresa estiverem prontos."
    : !rel?.ok ? "Os tweets sobre empresas ainda estão em liberação." : null;
  return {
    handle: X_HANDLE, consentVersion: X_CONSENT_VERSION, consentText: X_CONSENT_TEXT, eligible: reason === null, reason,
    campaign: campaign ? { id: campaign.id, frequency: campaign.frequency, hour: campaign.hour, nextRunAt: campaign.next_run_at ? new Date(campaign.next_run_at).toISOString() : null,
      createdAt: new Date(campaign.created_at).toISOString() } : null,
    oncePending, posts,
  };
}

export async function startXCampaign(pool: pg.Pool, actor: Actor, s: Scope, input: { frequency: Frequency; hour: number }, now = new Date()) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta pode pedir tweets sobre a empresa.");
  if (!(await loadTweetFacts(pool, s.tenantId, s.companyId))) {
    throw new AppError(409, "sem_conteudo", "Ainda não há o que contar: o nome e a estratégia da empresa precisam estar prontos.");
  }
  // Créditos (ADR 0039): 1 por tweet, cobrado pelo worker na hora de publicar. Frequência é trabalho autônomo: pede plano em dia.
  const { rows: [b] } = await pool.query(`select app_private.tenant_plan($1) as plan,
      exists (select 1 from public.subscriptions where tenant_id = $1 and status = 'em_atraso') as atraso,
      (select data_class from public.companies where tenant_id = $1 and id = $2) as data_class`, [s.tenantId, s.companyId]);
  if (b?.data_class === "real") {
    if (input.frequency !== "uma_vez" && b.atraso) throw new AppError(402, "pagamento_pendente", "Não conseguimos cobrar sua assinatura. Atualize o pagamento para o trabalho voltar; seu site continua no ar.");
    if (input.frequency !== "uma_vez" && !b.plan) throw new AppError(402, "plano_necessario", "Tweets recorrentes fazem parte dos planos. Escolha um plano para seu cofundador continuar.");
    if ((await creditBalance(pool, s.tenantId)).total < 1) throw new AppError(402, "sem_creditos", "Seus créditos acabaram. Compre um pacote ou mude de plano para seu cofundador continuar.");
  }
  const next = input.frequency === "uma_vez" ? now : nextTweetAt(input.frequency, input.hour, now, now);
  if (!next) throw new AppError(400, "agenda_invalida", "Horário inválido para a campanha.");
  const id = await callFn<string>(pool, "start_x_campaign", [actor.userId, s.tenantId, s.companyId, input.frequency, input.hour, TZ, next, X_CONSENT_VERSION]);
  return { id, nextRunAt: next.toISOString() };
}

export async function stopXCampaign(pool: pg.Pool, actor: Actor, s: Scope) {
  if (s.role !== "owner") throw new AppError(403, "somente_owner", "Só o titular da conta pode parar os tweets.");
  return { stopped: await callFn<boolean>(pool, "stop_x_campaign", [actor.userId, s.tenantId, s.companyId]) };
}
