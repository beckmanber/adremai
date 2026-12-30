import { z } from "zod";
import { authorizeStart, createCompany, resolveCompany } from "@/lib/app/service";
import { listCompanies } from "@/lib/app/state";
import { ACCEPTANCE_SET } from "@/lib/legal/documents";
import { callFn, getPool } from "@/lib/server/db";
import { driveAfterResponse } from "@/lib/server/dispatch";
import { ok, route } from "@/lib/server/http";

export const GET = route({ name: "companies.list" }, async ({ actor }) => ok({ companies: await listCompanies(getPool(), actor) }));

const Create = z.object({
  mode: z.enum(["guiado", "dado", "existente"]),
  idea: z.string().trim().min(10, "Conte um pouco mais (mínimo de 10 caracteres).").max(2000).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  /** Autorizar no início (D36): escopo de criação até a prévia, com construção e prévia automáticas. */
  start: z.boolean().optional(),
}).refine((b) => b.mode === "dado" || !!b.idea, { message: "Descreva a ideia ou a empresa.", path: ["idea"] });

export const POST = route({ name: "companies.create", schema: Create, mutation: true, limit: 10, daily: 50 }, async ({ actor, body }) => {
  // O início da empresa mostra o aviso dos Termos ao lado do botão: registramos o aceite da versão vigente (D31).
  await callFn(getPool(), "record_legal_acceptance", [actor.userId, JSON.stringify(ACCEPTANCE_SET), "inicio_empresa"]);
  const r = await createCompany(getPool(), actor, { ...body, start: !!body.start });
  if (body.start) {
    const scope = await resolveCompany(getPool(), actor, r.companyId, ["owner"]);
    await authorizeStart(getPool(), actor, scope, { delegate: true, autoBuild: true });
    driveAfterResponse(scope);
  }
  return ok({ companyId: r.companyId, started: !!body.start }, 201);
});
