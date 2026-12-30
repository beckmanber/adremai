import { z } from "zod";
import { resolveCompany, setReadiness } from "@/lib/app/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

const Item = z.object({
  key: z.enum(["estrategia", "pesquisa", "nome", "marca", "voz_textos", "produto", "lancamento", "aquisicao"]),
  state: z.enum(["aprovado", "pendente", "nao_aplicavel"]),
  justification: z.string().trim().max(1000).optional(),
});

export const POST = route({ name: "company.readiness", schema: Item, mutation: true, limit: 30 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await setReadiness(getPool(), actor, scope, body.key, body.state, body.justification ?? null));
});
