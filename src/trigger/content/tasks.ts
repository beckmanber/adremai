import { schedules, task, tasks } from "@trigger.dev/sdk";
import { checkTokenHealth, loadAccount, openInstagram, recheckBlockedAccount } from "@/lib/integrations/instagram/account";
import { runGeneration, tick } from "@/lib/content/pipeline";
import { publishItem } from "@/lib/content/publish";
import { event, recordFollowers } from "@/lib/content/store";
import { generationDeps, publishDeps } from "@/lib/content/worker";
import { getPool } from "@/lib/server/db";
import { defaultGateway } from "@/lib/ai/providers";
import { withBrandRun } from "@/lib/content/brand-run";
import { pendingComments, REPLIER_VERSION, replyPending } from "@/lib/content/replies";
import { PgControlDb } from "@/lib/control/db";

// Instagram autônomo da marca (D42), só em PRODUÇÃO do Trigger.dev, implantado com o resto do projeto
// pela configuração única (trigger.config.ts, npm run worker:deploy).
// O tick só decide (sem modelo, sem render); geração e publicação são tarefas próprias, com chave de
// idempotência por item. Nada acontece enquanto a operação estiver "pausada" no banco.

export const conteudoTick = schedules.task({
  id: "conteudo-tick",
  cron: { pattern: "*/10 * * * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"] },
  maxDuration: 120,
  run: async () => {
    const pool = getPool();
    const account = await loadAccount(pool);
    let igConnected = account?.status === "conectada";
    // Conta bloqueada: reconfere de hora em hora com o token guardado; voltou, a rotina segue sozinha.
    if (account?.status === "token_invalido") {
      try {
        const ig = await openInstagram(pool, process.env, { evenIfBlocked: true });
        const r = ig ? await recheckBlockedAccount(pool, ig.port) : null;
        if (r?.checked) await event(pool, null, r.recovered ? "conta_recuperada" : "conta_bloqueada", { erro: r.error });
        if (r?.recovered) igConnected = true;
      } catch (e) {
        await event(pool, null, "conta_bloqueada", { erro: String((e as Error)?.message ?? e).slice(0, 300) });
      }
    }
    // Conferência diária do token: login do Facebook pelo debug_token; login do Instagram pela própria conta,
    // com renovação do token de 60 dias. Inválido ou sem permissão: a publicação para e fica registrado.
    if (igConnected) {
      try {
        const ig = await openInstagram(pool);
        const health = ig ? await checkTokenHealth(pool, ig.port, ig.account) : null;
        if (health?.checked && (health.warning || !health.valid)) await event(pool, null, "token_aviso", { valid: health.valid, warning: health.warning });
        if (health?.refreshed) await event(pool, null, "token_renovado", { login: ig?.account.login });
        if (health && !health.valid) igConnected = false;
      } catch (e) {
        igConnected = false;
        await event(pool, null, "token_falhou", { message: String((e as Error)?.message ?? e).slice(0, 300) });
      }
    }
    // Seguidores: retrato por hora (ou quando muda), mesmo com a operação pausada.
    if (igConnected) {
      try {
        const ig = await openInstagram(pool);
        if (ig) await recordFollowers(pool, await ig.port.accountCounts());
      } catch (e) {
        await event(pool, null, "seguidores_falhou", { message: String((e as Error)?.message ?? e).slice(0, 300) });
      }
    }
    const actions = await tick(pool, new Date(), { igConnected });
    for (const id of actions.generateAll) await tasks.trigger("conteudo-gerar", { itemId: id }, { idempotencyKey: `gerar:${id}` });
    for (const id of actions.publishAll) await tasks.trigger("conteudo-publicar", { itemId: id }, { idempotencyKey: `publicar:${id}:${Math.floor(Date.now() / 600_000)}` });
    for (const id of actions.reconcile) await tasks.trigger("conteudo-publicar", { itemId: id }, { idempotencyKey: `reconciliar:${id}:${Math.floor(Date.now() / 600_000)}` });
    // Respostas aos comentários: a cada tick, com a conta conectada e a operação não pausada.
    if (igConnected && actions.reason !== "pausada") await tasks.trigger("instagram-responder", {}, { idempotencyKey: `responder:${Math.floor(Date.now() / 600_000)}` });
    return actions;
  },
});

export const conteudoGerar = task({
  id: "conteudo-gerar",
  // Render do Remotion com desfoque de movimento: máquina grande, sem retry automático (verba e efeito no código).
  machine: "large-1x",
  maxDuration: 1800,
  run: async (payload: { itemId: string }, { ctx }) => {
    const pool = getPool();
    const deps = await generationDeps(pool, `trigger:${ctx.run.id}`);
    return runGeneration(deps, payload.itemId);
  },
});

export const conteudoPublicar = task({
  id: "conteudo-publicar",
  maxDuration: 900,
  run: async (payload: { itemId: string }) => {
    const pool = getPool();
    const deps = await publishDeps(pool);
    if (!deps) return { status: "ignorado", reason: "conta_do_instagram_nao_conectada" };
    return publishItem(deps, payload.itemId);
  },
});

export const instagramResponder = task({
  id: "instagram-responder",
  maxDuration: 600,
  run: async (_payload: Record<string, never>, { ctx }) => {
    const pool = getPool();
    const ig = await openInstagram(pool);
    if (!ig) return { status: "ignorado", motivo: "conta_do_instagram_nao_conectada" };
    const pending = await pendingComments(pool, ig.port, ig.account.username);
    // Sem comentário novo: nenhuma chamada de modelo.
    if (!pending.length) return { status: "nada_novo" };
    const gw = defaultGateway({ ...process.env, ADREMAI_PROVIDER_MODE: process.env.ADREMAI_CONTENT_MODE === "real" ? "real" : "mock" });
    // Resposta simulada nunca vai ao ar.
    if (gw.mode === "mock") return { status: "ignorado", motivo: "IA simulada", pendentes: pending.length };
    const r = await withBrandRun(pool, `trigger:${ctx.run.id}`, "instagram-respostas", async (sctx) => {
      const out = await replyPending({ pool, ig: ig.port, gateway: { ...gw, db: new PgControlDb(pool) }, ctx: sctx }, pending);
      return { value: out, ok: true, detail: { versao: REPLIER_VERSION, ...out, custoMicros: out.custoMicros.toString() } };
    });
    return r.status === "ok" ? { status: "ok", ...r.value, custoMicros: r.value.custoMicros.toString() } : { status: r.status };
  },
});
