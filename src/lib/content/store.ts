import type pg from "pg";
import type { Fingerprint } from "./repetition";
import type { ScheduleSettings } from "./schedule";

// Estado da operação do Instagram no banco (app_private, só conexão do servidor). Migração 20261104000026.

export type ContentStatus =
  | "planejado" | "gerando" | "reprovado" | "bloqueado_verba" | "falhou_geracao" | "pronto"
  | "publicando" | "publicado" | "efeito_desconhecido" | "falhou_publicacao" | "perdido" | "cancelado";

export type ContentSettings = {
  status: "pausada" | "gerar" | "ativa";
  publishTime: string;
  /** Horário do carrossel da noite (o Reel usa publishTime, de manhã). */
  eveningTime: string;
  timezone: string;
  startDate: string;
  leadHours: number;
  graceMinutes: number;
  itemCapMicros: bigint;
  research: boolean;
  narration: boolean;
  tenantId: string | null;
  companyId: string | null;
  mandateId: string | null;
  ownerUserId: string | null;
};

/** Dois conteúdos por dia (migração 20261105000030): Reel de manhã e carrossel à noite. */
export type ContentSlot = "manha" | "noite";
export type ContentFormat = "reel" | "carrossel";
export const LANES: { slot: ContentSlot; formato: ContentFormat }[] = [{ slot: "manha", formato: "reel" }, { slot: "noite", formato: "carrossel" }];

export type ContentItem = {
  id: string;
  slot_date: string;
  slot: ContentSlot;
  formato: ContentFormat;
  scheduled_at: Date;
  status: ContentStatus;
  pillar: string | null;
  run_id: string | null;
  script: unknown;
  caption: string | null;
  checks: unknown;
  sources: unknown;
  fingerprint: Fingerprint | null;
  files: { video?: string; cover?: string; videoBytes?: number; videoSha256?: string; coverBytes?: number; slides?: string[] };
  video: Record<string, unknown> | null;
  cost_micros: string;
  attempts: number;
  error: string | null;
  simulated: boolean;
  ig_container_id: string | null;
  ig_media_id: string | null;
  ig_permalink: string | null;
  publish_started_at: Date | null;
  published_at: Date | null;
};

/** Linhas de content_items com slot_date como texto "YYYY-MM-DD" (o pg converteria "date" em Date no fuso local). */
const ROW = "*, slot_date::text as slot_date";

const dateStr = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));

export async function getSettings(pool: pg.Pool): Promise<ContentSettings> {
  const { rows: [r] } = await pool.query("select * from app_private.content_settings where id = 1");
  return {
    status: r.status, publishTime: String(r.publish_time), eveningTime: String(r.evening_time ?? "19:00"), timezone: r.timezone, startDate: dateStr(r.start_date),
    leadHours: r.lead_hours, graceMinutes: r.grace_minutes, itemCapMicros: BigInt(r.item_cap_micros), research: r.research, narration: r.narration,
    tenantId: r.tenant_id, companyId: r.company_id, mandateId: r.mandate_id, ownerUserId: r.owner_user_id,
  };
}

export const scheduleOf = (s: ContentSettings): ScheduleSettings => ({
  publishTime: s.publishTime, timezone: s.timezone, startDate: s.startDate, leadHours: s.leadHours, graceMinutes: s.graceMinutes,
});

const SETTABLE = { status: "status", publishTime: "publish_time", eveningTime: "evening_time", startDate: "start_date", leadHours: "lead_hours", graceMinutes: "grace_minutes",
  itemCapMicros: "item_cap_micros", research: "research", narration: "narration", tenantId: "tenant_id", companyId: "company_id",
  mandateId: "mandate_id", ownerUserId: "owner_user_id", note: "note" } as const;

export async function updateSettings(pool: pg.Pool, patch: Partial<Record<keyof typeof SETTABLE, unknown>>, by: string) {
  const cols = Object.entries(patch).filter(([k]) => k in SETTABLE);
  if (!cols.length) return;
  const sets = cols.map(([k], i) => `${SETTABLE[k as keyof typeof SETTABLE]} = $${i + 1}`);
  await pool.query(`update app_private.content_settings set ${sets.join(", ")}, updated_at = now(), updated_by = $${cols.length + 1} where id = 1`,
    [...cols.map(([, v]) => (typeof v === "bigint" ? v.toString() : v)), by.slice(0, 100)]);
}

/** Cria (uma vez) o conteúdo do dia e horário. Retorna o existente se já houver. */
export async function ensureItem(pool: pg.Pool, slotDate: string, scheduledAt: Date, slot: ContentSlot = "manha", formato: ContentFormat = "reel"): Promise<{ item: ContentItem; created: boolean }> {
  const { rows: [created] } = await pool.query(
    `insert into app_private.content_items (slot_date, scheduled_at, slot, formato) values ($1, $2, $3, $4) on conflict (slot_date, slot) do nothing returning ${ROW}`,
    [slotDate, scheduledAt, slot, formato]);
  if (created) {
    await event(pool, created.id, "planejado", { scheduled_at: scheduledAt.toISOString(), slot, formato });
    return { item: created, created: true };
  }
  return { item: (await itemBySlot(pool, slotDate, slot))!, created: false };
}

async function itemBySlot(pool: pg.Pool, slotDate: string, slot: ContentSlot = "manha"): Promise<ContentItem | null> {
  const { rows: [r] } = await pool.query(`select ${ROW} from app_private.content_items where slot_date = $1 and slot = $2`, [slotDate, slot]);
  return r ?? null;
}

export async function getItem(pool: pg.Pool, id: string): Promise<ContentItem | null> {
  const { rows: [r] } = await pool.query(`select ${ROW} from app_private.content_items where id = $1`, [id]);
  return r ?? null;
}

const ITEM_COLS = new Set(["status", "pillar", "run_id", "agent_version", "prompt_sha256", "brand_version", "simulated", "script", "caption", "checks", "sources",
  "fingerprint", "files", "video", "render_seconds", "cost_micros", "attempts", "error", "ig_container_id", "ig_media_id", "ig_permalink", "publish_started_at", "published_at"]);
const JSON_COLS = new Set(["script", "checks", "sources", "fingerprint", "files", "video"]);

/**
 * Atualiza o conteúdo SÓ se ele estiver num dos estados esperados (transição atômica). Retorna o item
 * atualizado ou null se outro processo já mudou o estado (quem perde não age).
 */
export async function transition(pool: pg.Pool, id: string, from: ContentStatus[], patch: Record<string, unknown>): Promise<ContentItem | null> {
  const cols = Object.entries(patch).filter(([k]) => ITEM_COLS.has(k));
  const sets = cols.map(([k], i) => `${k} = $${i + 3}${JSON_COLS.has(k) ? "::jsonb" : ""}`);
  const { rows: [r] } = await pool.query(
    `update app_private.content_items set ${[...sets, "updated_at = now()"].join(", ")} where id = $1 and status = any($2) returning ${ROW}`,
    [id, from, ...cols.map(([k, v]) => (JSON_COLS.has(k) && v !== null ? JSON.stringify(v) : typeof v === "bigint" ? v.toString() : v))]);
  return r ?? null;
}

export async function event(pool: pg.Pool, itemId: string | null, kind: string, detail: Record<string, unknown> = {}) {
  await pool.query("insert into app_private.content_events (item_id, kind, detail) values ($1, $2, $3)", [itemId, kind.slice(0, 60), JSON.stringify(detail)]);
}

/**
 * Seguidores (única métrica disponível sem a permissão de métricas da Meta, 05/11/2026). Grava um retrato
 * por hora ou quando o número muda; a série alimenta o acompanhamento por janela de publicação.
 */
export async function recordFollowers(pool: pg.Pool, counts: { followers: number; media: number }, now = new Date()): Promise<boolean> {
  const { rows: [last] } = await pool.query(
    "select detail, created_at from app_private.content_events where kind = 'seguidores' order by created_at desc limit 1");
  const changed = !last || Number(last.detail?.seguidores) !== counts.followers || Number(last.detail?.posts) !== counts.media;
  const lastAt = new Date(last?.detail?.em ?? last?.created_at ?? 0);
  const stale = !last || now.getTime() - lastAt.getTime() >= 55 * 60_000;
  if (!changed && !stale) return false;
  await event(pool, null, "seguidores", { seguidores: counts.followers, posts: counts.media, em: now.toISOString() });
  return true;
}

/** Impressões digitais dos roteiros já aceitos (para não repetir), do mais recente ao mais antigo. */
export async function history(pool: pg.Pool, limit = 120): Promise<Fingerprint[]> {
  const { rows } = await pool.query(
    `select fingerprint from app_private.content_items where fingerprint is not null and status in ('pronto', 'publicando', 'publicado', 'efeito_desconhecido', 'perdido', 'falhou_publicacao')
     order by slot_date desc limit $1`, [limit]);
  return rows.map((r) => r.fingerprint);
}

/** Itens que passaram do prazo sem publicar: viram "perdido" (não há fila atrasada). */
/**
 * Publicar agora, por ordem do fundador: um conteúdo pronto ou perdido (nunca publicado, não simulado, com a
 * mídia no Storage) volta a "pronto" com o horário de agora. A publicação segue o caminho normal (trava,
 * contêiner, reconciliação); a tolerância conta a partir de agora.
 */
export async function anticipate(pool: pg.Pool, id: string, now: Date): Promise<ContentItem | null> {
  const { rows: [r] } = await pool.query(
    `update app_private.content_items set status = 'pronto', scheduled_at = $2, error = null, updated_at = now()
     where id = $1 and status in ('pronto', 'perdido') and not simulated and ig_media_id is null
       and (files ? 'video' or jsonb_array_length(coalesce(files -> 'slides', '[]'::jsonb)) > 0) returning ${ROW}`, [id, now]);
  if (r) await event(pool, id, "antecipado_pelo_fundador", { para: now.toISOString() });
  return r ?? null;
}

export async function expireMissed(pool: pg.Pool, now: Date, graceMinutes: number): Promise<string[]> {
  const { rows } = await pool.query(
    `update app_private.content_items set status = 'perdido', updated_at = now(), error = coalesce(error, 'horário passou sem publicação')
     where status in ('planejado', 'gerando', 'pronto', 'reprovado', 'bloqueado_verba', 'falhou_geracao')
       and scheduled_at + make_interval(mins => $2) < $1 returning id`, [now, graceMinutes]);
  for (const r of rows) await event(pool, r.id, "perdido", {});
  return rows.map((r) => r.id);
}
