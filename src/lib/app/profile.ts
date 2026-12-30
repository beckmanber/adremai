import type pg from "pg";
import type { Actor } from "../auth/session";
import { callFn, withUserRls } from "../server/db";

// Perfil do fundador (configurações, aba Perfil): só o nome, mostrado no menu da conta. O e-mail vem
// do login e não é editável aqui.
export type Profile = { fullName: string | null; email: string | null };

export async function loadProfile(pool: pg.Pool, actor: Actor): Promise<Profile> {
  const fullName = await withUserRls(pool, actor.userId, async (c) => {
    const { rows } = await c.query<{ full_name: string | null }>("select full_name from public.user_profiles where user_id = $1", [actor.userId]);
    return rows[0]?.full_name ?? null;
  });
  return { fullName, email: actor.email };
}

export async function saveProfile(pool: pg.Pool, actor: Actor, fullName: string): Promise<Profile> {
  await callFn(pool, "set_user_profile", [actor.userId, fullName]);
  return loadProfile(pool, actor);
}
