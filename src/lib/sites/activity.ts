import type pg from "pg";

// Último uso do Adremai (site gratuito sem uso, migração 041). Só a data, sem IP nem página.
// Cada instância lembra quem já gravou nos últimos 5 minutos para não ir ao banco a cada requisição;
// o banco faz a mesma conta (e grava na hora se houver aviso de inatividade enviado, para cancelá-lo).
const WINDOW_MS = 5 * 60_000;
const MAX = 10_000;
const recent = new Map<string, number>();

export async function touchActivity(pool: () => pg.Pool, userId: string, now = Date.now()): Promise<void> {
  const last = recent.get(userId);
  if (last !== undefined && now - last < WINDOW_MS) return;
  if (recent.size >= MAX) recent.clear();
  recent.set(userId, now);
  try {
    await pool().query("select public.touch_user_activity($1)", [userId]);
  } catch (e) {
    recent.delete(userId);
    console.error("[ultimo-uso]", e instanceof Error ? e.message : "erro");
  }
}

/** Só testes. */
export function resetActivityCache() { recent.clear(); }
