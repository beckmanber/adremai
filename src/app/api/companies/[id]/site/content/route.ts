import { z } from "zod";
import { resolveCompany } from "@/lib/app/service";
import { driveBuildAfterResponse } from "@/lib/server/dispatch";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";
import { NODE_KEY } from "@/lib/site/editor";
import { saveSiteEdit } from "@/lib/site/service";

// Editor do site (fundador, 27/11/2026): salvar cria uma versão nova do site, construída e testada, publicada
// ao passar (a anterior fica no ar até lá e no histórico). A página editada vem de ../editable.

const Key = z.string().regex(NODE_KEY);
const NewKey = z.string().regex(/^n\d{1,4}$/);
const SectionId = z.string().regex(/^[a-z][a-z0-9-]{0,40}$/);
const Op = z.discriminatedUnion("op", [
  z.object({ op: z.literal("texto"), node: Key, text: z.string().max(2_000) }),
  z.object({ op: z.literal("trechos"), node: Key, runs: z.array(z.object({ text: z.string().max(2_000), negrito: z.boolean().optional(), italico: z.boolean().optional() }).strict()).min(1).max(300) }),
  z.object({ op: z.literal("estilo"), node: Key, estilo: z.object({
    alinhar: z.enum(["inicio", "centro", "fim"]).nullable().optional(), tamanho: z.enum(["menor", "maior"]).nullable().optional(),
    negrito: z.boolean().nullable().optional(), italico: z.boolean().nullable().optional() }).strict() }),
  z.object({ op: z.literal("link"), node: Key, href: z.string().max(300) }),
  z.object({ op: z.literal("excluir"), node: Key }),
  z.object({ op: z.literal("duplicar"), node: Key, novo: NewKey, id: SectionId.optional() }),
  z.object({ op: z.literal("nova_secao"), novo: NewKey, id: SectionId }),
]);
const Edit = z.object({
  baseSpecId: z.string().uuid(),
  order: z.array(Key).max(40),
  ops: z.array(Op).max(400).default([]),
  confirm: z.literal(true),
});

export const POST = route({ name: "site.edit", schema: Edit, mutation: true, limit: 6, daily: 30, maxBytes: 256_000 }, async ({ actor, params, body }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  const r = await saveSiteEdit(getPool(), actor, scope, body);
  driveBuildAfterResponse(scope, r.runId);
  return ok(r, 202);
});
