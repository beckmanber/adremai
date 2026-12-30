import { schedules } from "@trigger.dev/sdk";
import { sensitiveValues } from "../../../scripts/social/guards.mjs";
import { publishThread, threadPreflight } from "../../../scripts/social/run.mjs";
import { postToX } from "../../../scripts/social/x.mjs";
import { defaultGateway } from "@/lib/ai/providers";
import { withBrandRun } from "@/lib/content/brand-run";
import { THREAD_WRITER_VERSION, threadFormatIndex, writeThread } from "@/lib/content/threads";
import { PgControlDb } from "@/lib/control/db";
import { getPool } from "@/lib/server/db";

// Threads educativas no X (fundador, 09/11/2026): 2 por dia, às 08h e às 19h em São Paulo (os horários do Instagram). Antes de pagar o modelo,
// confere automação, horário, limite do dia, teto do X e chaves. IA real só com ADREMAI_CONTENT_MODE=real (a mesma
// chave do conteúdo da marca); simulada nunca publica. A verba sai do mandato da marca.
export const threadEducativa = schedules.task({
  id: "x-thread-educativa",
  cron: { pattern: "0 8,19 * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"] },
  maxDuration: 300,
  run: async (payload, { ctx }) => {
    const pool = getPool();
    const deps = { pool, env: process.env, envValues: sensitiveValues(process.cwd()), postToX };
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(payload.timestamp).map((p) => [p.type, p.value]));
    const key = `rotina-${parts.year}-${parts.month}-${parts.day}-${parts.hour}h`;
    const pre = await threadPreflight(deps, key);
    if (pre) return { status: "ignorado", motivo: pre };
    const gw = defaultGateway({ ...process.env, ADREMAI_PROVIDER_MODE: process.env.ADREMAI_CONTENT_MODE === "real" ? "real" : "mock" });
    if (gw.mode === "mock") return { status: "ignorado", motivo: "IA simulada (ADREMAI_CONTENT_MODE != real): thread simulada não é publicada" };
    const { rows } = await pool.query(`select data ->> 'tema' as tema from app_private.social_posts where automation = 'threads_educativas'
      and data ->> 'pos' = '0' and status = 'publicado' and data ? 'tema' order by created_at desc limit 30`);
    const run = await withBrandRun(pool, `trigger:${ctx.run.id}`, `x-thread:${key}`, async (sctx) => {
      const gen = await writeThread({ ...gw, db: new PgControlDb(pool) }, sctx, rows.map((r) => r.tema), `${parts.hour}h`,
        threadFormatIndex(new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00Z`), Number(parts.hour) >= 12));
      return { value: gen, ok: gen.draft !== null, detail: { versao: THREAD_WRITER_VERSION, chamadas: gen.calls, custo_micros: gen.costMicros.toString(), problemas: gen.problems } };
    }).catch((e) => ({ status: "erro" as const, erro: String((e as Error)?.message ?? e).slice(0, 300) }));
    if (run.status !== "ok") return { status: "ignorado", motivo: run.status, ...("erro" in run ? { erro: run.erro } : {}) };
    const gen = run.value;
    if (!gen.draft) return { status: "reprovado", problemas: gen.problems, custo_micros: gen.costMicros.toString() };
    const r = await publishThread(deps, { key, tweets: gen.draft.tweets, tema: gen.draft.tema, origin: "rotina" });
    return { ...r, tema: gen.draft.tema, custo_micros: gen.costMicros.toString() };
  },
});
