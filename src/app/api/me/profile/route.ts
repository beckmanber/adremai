import { z } from "zod";
import { loadProfile, saveProfile } from "@/lib/app/profile";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Perfil do próprio usuário: o ator vem da sessão verificada, nunca do corpo.
export const GET = route({ name: "me.profile" }, async ({ actor }) => ok(await loadProfile(getPool(), actor)));

const Profile = z.object({
  fullName: z.string().trim().max(120, "Use até 120 caracteres.")
    .refine((v) => !/[\p{Cc}]/u.test(v), "O nome tem caracteres inválidos."),
});

export const POST = route({ name: "me.profile.save", schema: Profile, mutation: true, limit: 20 }, async ({ actor, body }) =>
  ok(await saveProfile(getPool(), actor, body.fullName)));
