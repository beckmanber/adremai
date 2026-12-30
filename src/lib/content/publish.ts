import type pg from "pg";
import { markAccount } from "../integrations/instagram/account";
import { IgError, type InstagramPort } from "../integrations/instagram/types";
import { event, getItem, transition, type ContentItem } from "./store";

// Publicação de um Reel na Meta, sem duplicar (D42). Sequência oficial: contêiner REELS com video_url
// público → acompanhar status_code até FINISHED → media_publish → guardar o id e o link da mídia.
// - O id do contêiner é gravado ANTES de esperar o processamento (retomada sem recriar).
// - Contêiner não publicado não tem efeito público (expira em 24 h): recriá-lo é seguro.
// - O publish é o único passo com efeito. Sem resposta = efeito desconhecido: reconcilia pelo
//   status do contêiner (PUBLISHED/FINISHED) e pelas mídias recentes antes de qualquer nova tentativa.
// - Só "publicado" com confirmação real da Meta (id da mídia).

export type MediaUrls = { videoUrl?: string; coverUrl?: string; imageUrls?: string[] };

export type PublishDeps = {
  pool: pg.Pool;
  ig: InstagramPort;
  /** URLs públicas temporárias (assinadas) do vídeo e da capa no Storage. */
  signedUrls(item: ContentItem): Promise<MediaUrls>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Documentação da Meta: consultar o status uma vez por minuto, por até 5 minutos. */
  pollIntervalMs?: number;
  maxPolls?: number;
  /** Prazo para publicar (horário + tolerância). Passou disso, não publica (sem fila atrasada). */
  deadline(item: ContentItem): Date;
};

export type PublishOutcome =
  | { status: "publicado"; mediaId: string; permalink: string | null; reconciled: boolean }
  | { status: "aguardando_processamento" | "efeito_desconhecido" | "pronto" | "falhou_publicacao" | "perdido" | "ignorado"; reason: string };

const minute = 60_000;

/**
 * Trava exclusiva por item (advisory lock de sessão no Postgres): dois workers nunca publicam ou
 * reconciliam o mesmo conteúdo ao mesmo tempo. Worker caído = conexão fechada = trava solta.
 */
export async function publishItem(deps: PublishDeps, itemId: string): Promise<PublishOutcome> {
  const client = await deps.pool.connect();
  try {
    const { rows: [{ ok }] } = await client.query("select pg_try_advisory_lock(hashtextextended($1, 42)) as ok", [`conteudo-publicar:${itemId}`]);
    if (!ok) return { status: "ignorado", reason: "outro_worker_publicando" };
    try {
      return await publishLocked(deps, itemId);
    } finally {
      await client.query("select pg_advisory_unlock(hashtextextended($1, 42))", [`conteudo-publicar:${itemId}`]).catch(() => {});
    }
  } finally {
    client.release();
  }
}

async function publishLocked(deps: PublishDeps, itemId: string): Promise<PublishOutcome> {
  const now = deps.now ?? (() => new Date());
  const item = await getItem(deps.pool, itemId);
  if (!item) return { status: "ignorado", reason: "item_inexistente" };
  if (item.status === "publicado") return { status: "publicado", mediaId: item.ig_media_id!, permalink: item.ig_permalink, reconciled: false };
  if (item.status === "publicando" || item.status === "efeito_desconhecido") return reconcile(deps, item);
  if (item.status !== "pronto") return { status: "ignorado", reason: `estado_${item.status}` };
  if (now() > deps.deadline(item)) {
    await transition(deps.pool, item.id, ["pronto"], { status: "perdido", error: "prazo de publicação passou" });
    await event(deps.pool, item.id, "perdido", { reason: "prazo" });
    return { status: "perdido", reason: "prazo" };
  }
  const claimed = await transition(deps.pool, item.id, ["pronto"], { status: "publicando", publish_started_at: now(), attempts: item.attempts + 1, error: null });
  if (!claimed) return { status: "ignorado", reason: "outro_processo_assumiu" };
  await event(deps.pool, item.id, "publicacao_iniciada", { tentativa: claimed.attempts });
  return run(deps, claimed);
}

/** Erro sem efeito público: volta para "pronto" (próxima rodada tenta dentro do prazo) ou falha de vez. */
async function failSafe(deps: PublishDeps, item: ContentItem, e: unknown): Promise<PublishOutcome> {
  const err = e instanceof IgError ? e : new IgError("transient", String((e as Error)?.message ?? e));
  if (err.kind === "auth") await markAccount(deps.pool, "token_invalido", err.message);
  const retryable = err.kind === "auth" || err.kind === "rate_limit" || err.kind === "transient";
  const to = retryable ? "pronto" : "falhou_publicacao";
  await transition(deps.pool, item.id, ["publicando"], { status: to, error: `${err.kind}: ${err.message}` });
  await event(deps.pool, item.id, retryable ? "publicacao_adiada" : "publicacao_falhou", { kind: err.kind, code: err.code ?? null, message: err.message });
  return { status: to, reason: err.kind };
}

async function run(deps: PublishDeps, item: ContentItem): Promise<PublishOutcome> {
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  let containerId = item.ig_container_id;
  try {
    // 1. Contêiner: reaproveita o existente se ainda serve; senão cria (seguro: sem efeito público).
    if (containerId) {
      const st = await deps.ig.containerStatus(containerId);
      if (st.status === "PUBLISHED") return reconcile(deps, item);
      if (st.status === "EXPIRED" || st.status === "ERROR") {
        await event(deps.pool, item.id, "conteiner_descartado", { containerId, status: st.status, detail: st.detail });
        containerId = null;
      }
    }
    if (!containerId) {
      const urls = await deps.signedUrls(item);
      const { containerId: created } = item.formato === "carrossel"
        ? await deps.ig.createCarouselContainer({ imageUrls: urls.imageUrls ?? [], caption: item.caption ?? "", aiGenerated: true })
        : await deps.ig.createReelContainer({ videoUrl: urls.videoUrl!, coverUrl: urls.coverUrl, caption: item.caption ?? "", shareToFeed: true, aiGenerated: true });
      containerId = created;
      await transition(deps.pool, item.id, ["publicando"], { ig_container_id: containerId });
      await event(deps.pool, item.id, "conteiner_criado", { containerId });
    }

    // 2. Processamento da Meta.
    let status = "IN_PROGRESS";
    for (let i = 0; i < (deps.maxPolls ?? 6); i++) {
      const st = await deps.ig.containerStatus(containerId);
      status = st.status;
      if (status === "FINISHED" || status === "PUBLISHED") break;
      if (status === "ERROR" || status === "EXPIRED") {
        await transition(deps.pool, item.id, ["publicando"], { status: "falhou_publicacao", error: `processamento da Meta: ${status}${st.detail ? ` (${st.detail})` : ""}` });
        await event(deps.pool, item.id, "processamento_falhou", { containerId, status, detail: st.detail });
        return { status: "falhou_publicacao", reason: `processamento_${status.toLowerCase()}` };
      }
      await sleep(deps.pollIntervalMs ?? minute);
    }
    if (status === "PUBLISHED") return reconcile(deps, item);
    if (status !== "FINISHED") {
      await event(deps.pool, item.id, "aguardando_processamento", { containerId });
      return { status: "aguardando_processamento", reason: "meta_ainda_processando" };
    }
    if (now() > deps.deadline(item)) {
      await transition(deps.pool, item.id, ["publicando"], { status: "perdido", error: "prazo passou durante o processamento" });
      await event(deps.pool, item.id, "perdido", { reason: "prazo_no_processamento" });
      return { status: "perdido", reason: "prazo" };
    }
  } catch (e) {
    return failSafe(deps, item, e);
  }

  // 3. Publicar: o único passo com efeito público.
  try {
    const { mediaId } = await deps.ig.publish(containerId);
    return confirm(deps, item.id, mediaId, false);
  } catch (e) {
    if (e instanceof IgError && e.kind === "unknown_effect") {
      await transition(deps.pool, item.id, ["publicando"], { status: "efeito_desconhecido", error: e.message });
      await event(deps.pool, item.id, "efeito_desconhecido", { containerId, message: e.message });
      const fresh = await getItem(deps.pool, item.id);
      return reconcile(deps, fresh!);
    }
    return failSafe(deps, item, e);
  }
}

async function confirm(deps: PublishDeps, itemId: string, mediaId: string, reconciled: boolean): Promise<PublishOutcome> {
  let permalink: string | null = null;
  try {
    permalink = (await deps.ig.media(mediaId)).permalink;
  } catch {
    // O id da mídia já é a confirmação; o link é complemento.
  }
  const now = deps.now ?? (() => new Date());
  await transition(deps.pool, itemId, ["publicando", "efeito_desconhecido"], { status: "publicado", ig_media_id: mediaId, ig_permalink: permalink, published_at: now(), error: null });
  await event(deps.pool, itemId, "publicado", { mediaId, permalink, reconciled });
  return { status: "publicado", mediaId, permalink, reconciled };
}

/**
 * Estado conhecido antes de repetir: PUBLISHED = já saiu (acha a mídia e confirma, nunca publica de novo);
 * FINISHED = não saiu (pode publicar); IN_PROGRESS = espera; ERROR/EXPIRED = não saiu (recria, se no prazo).
 */
async function reconcile(deps: PublishDeps, item: ContentItem): Promise<PublishOutcome> {
  const now = deps.now ?? (() => new Date());
  if (!item.ig_container_id) {
    // Caiu antes de criar o contêiner: nada saiu; segue a publicação normal.
    if (item.status === "publicando") return run(deps, item);
    return { status: "efeito_desconhecido", reason: "sem_conteiner" };
  }
  let st;
  try {
    st = await deps.ig.containerStatus(item.ig_container_id);
  } catch (e) {
    await event(deps.pool, item.id, "reconciliacao_sem_resposta", { message: String((e as Error)?.message ?? e) });
    return { status: "efeito_desconhecido", reason: "status_indisponivel" };
  }
  if (st.status === "PUBLISHED") {
    const since = (item.publish_started_at?.getTime() ?? 0) - 2 * minute;
    const recent = await deps.ig.recentMedia(10);
    // Mesma legenda (quando a Meta a devolve) e publicada depois do início desta tentativa.
    const sameKind = (m: { mediaType: string | null; productType: string | null }) =>
      item.formato === "carrossel" ? m.mediaType === "CAROUSEL_ALBUM" : m.mediaType === "VIDEO" || m.productType === "REELS";
    const match = recent.filter((m) => sameKind(m) && m.timestamp && new Date(m.timestamp).getTime() >= since
      && (m.caption === null || m.caption.trim() === (item.caption ?? "").trim()))
      .sort((a, b) => new Date(a.timestamp!).getTime() - new Date(b.timestamp!).getTime())[0];
    if (match) return confirm(deps, item.id, match.id, true);
    await transition(deps.pool, item.id, ["publicando"], { status: "efeito_desconhecido", error: "contêiner publicado, mídia não encontrada" });
    await event(deps.pool, item.id, "reconciliacao_pendente", { containerId: item.ig_container_id });
    return { status: "efeito_desconhecido", reason: "midia_nao_encontrada" };
  }
  if (st.status === "IN_PROGRESS") return { status: "aguardando_processamento", reason: "meta_ainda_processando" };
  // FINISHED, ERROR ou EXPIRED: o publish não aconteceu. Só tenta de novo dentro do prazo.
  if (now() > deps.deadline(item)) {
    await transition(deps.pool, item.id, ["publicando", "efeito_desconhecido"], { status: "perdido", error: "não publicado e prazo passou" });
    await event(deps.pool, item.id, "perdido", { reason: "reconciliacao_fora_do_prazo", container: st.status });
    return { status: "perdido", reason: "prazo" };
  }
  const resumed = await transition(deps.pool, item.id, ["publicando", "efeito_desconhecido"], { status: "publicando", error: null });
  if (!resumed) return { status: "ignorado", reason: "outro_processo_assumiu" };
  await event(deps.pool, item.id, "reconciliado_nao_publicado", { container: st.status });
  return run(deps, resumed);
}
