import { resolveCompany } from "@/lib/app/service";
import { changeSiteDomain, DomainInput, loadSiteDomain } from "@/lib/sites/domains";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Endereço do site: subdomínio padrão da empresa e domínio próprio (planos pagos). Qualquer membro lê; só o titular muda.
// A hospedagem é chamada pelo servidor; o navegador nunca fala com o provedor.

export const GET = route({ name: "site.domain" }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  return ok(await loadSiteDomain(getPool(), actor, scope));
});

export const PATCH = route({ name: "site.domain.change", schema: DomainInput, mutation: true, limit: 12, daily: 60 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(await changeSiteDomain(getPool(), actor, scope, body));
});
