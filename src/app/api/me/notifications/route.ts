import { listNotifications } from "@/lib/app/notifications";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Notificações do próprio usuário (ator da sessão; empresas pelo RLS de membro).
export const GET = route({ name: "me.notifications" }, async ({ actor }) => ok({ items: await listNotifications(getPool(), actor) }));
