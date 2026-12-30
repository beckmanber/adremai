import { z } from "zod";
import { cancelSubscription, changePlan, clearPendingChange, loadBilling, resumeSubscription, startCheckout, withdrawOrder } from "@/lib/billing/service";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Plano e créditos do titular (marco D, ADR 0039). Tenant e papel vêm da membership (titular); preço, limite e saldo
// são conferidos no banco. O navegador só escolhe o que pedir.

export const GET = route({ name: "billing.state" }, async ({ actor }) => ok(await loadBilling(getPool(), actor)));

const plan = z.enum(["essencial", "pro", "max"]);
const interval = z.enum(["mensal", "anual"]);
const keep = z.array(z.uuid()).max(10).optional();
const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("assinar"), plan, interval }),
  z.object({ action: z.literal("pacote"), pack: z.enum(["p25", "p100", "p300"]) }),
  z.object({ action: z.literal("trocar"), plan, interval, keep }),
  z.object({ action: z.literal("desfazer_troca") }),
  z.object({ action: z.literal("cancelar"), keep }),
  z.object({ action: z.literal("retomar") }),
  z.object({ action: z.literal("desistir"), order: z.uuid(), keep }),
]);

export const POST = route({ name: "billing.action", schema: Action, mutation: true, limit: 10, daily: 60 }, async ({ actor, body }) => {
  const pool = getPool();
  switch (body.action) {
    case "assinar": return ok(await startCheckout(pool, actor, { kind: "assinatura", plan: body.plan, interval: body.interval }));
    case "pacote": return ok(await startCheckout(pool, actor, { kind: "pacote", pack: body.pack }));
    case "trocar": return ok(await changePlan(pool, actor, { plan: body.plan, interval: body.interval, keep: body.keep }));
    case "desfazer_troca": return ok(await clearPendingChange(pool, actor));
    case "cancelar": return ok(await cancelSubscription(pool, actor, body.keep ?? null));
    case "retomar": return ok(await resumeSubscription(pool, actor));
    case "desistir": return ok(await withdrawOrder(pool, actor, body.order, body.keep ?? null));
  }
});
