import { resolveCompany } from "@/lib/app/service";
import { loadXState, startXCampaign, stopXCampaign, XCampaignInput } from "@/lib/social/x-campaigns";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Tweets sobre a empresa na conta oficial do Adremai: estado (campanha e tweets publicados), iniciar e parar.
// Publicar fica no worker do X; aqui só o registro da campanha, com consentimento e titularidade conferidos no banco.

export const GET = route({ name: "x.state" }, async ({ actor, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id);
  return ok(await loadXState(getPool(), actor, scope));
});

export const POST = route({ name: "x.campaign", schema: XCampaignInput, mutation: true, limit: 10, daily: 20 }, async ({ actor, body, params }) => {
  const scope = await resolveCompany(getPool(), actor, params.id, ["owner"]);
  return ok(body.action === "start" ? await startXCampaign(getPool(), actor, scope, body) : await stopXCampaign(getPool(), actor, scope));
});
