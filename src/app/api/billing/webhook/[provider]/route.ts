import { paymentProvider } from "@/lib/billing/provider";
import { processWebhook } from "@/lib/billing/service";
import { getPool } from "@/lib/server/db";

// Webhook do provedor de pagamento (ADR 0039). Exceção documentada ao route(): quem chama é o provedor, sem sessão.
// Proteções: só o provedor configurado, corpo limitado, assinatura HMAC conferida em tempo constante com janela de
// 5 minutos, evento processado uma vez (id) e estado reconciliado com o provedor antes de qualquer acesso.
const MAX_BYTES = 64_000;
const reply = (status: number, result: string) => Response.json({ result }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const configured = paymentProvider();
  if (!configured || provider !== configured.id) return reply(404, "nao_encontrado");
  if (!req.headers.get("content-type")?.startsWith("application/json")) return reply(415, "formato_invalido");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return reply(413, "muito_grande");
  const raw = await req.text();
  if (Buffer.byteLength(raw) > MAX_BYTES) return reply(413, "muito_grande");
  try {
    const r = await processWebhook(getPool(), raw, req.headers, { provider: configured });
    return reply(r.status, r.result);
  } catch (e) {
    // 500 faz o provedor repetir; o evento não foi marcado como concluído e as funções do banco são idempotentes.
    console.error("[billing:webhook]", e instanceof Error ? e.message.split(":")[0] : "erro");
    return reply(500, "erro_interno");
  }
}
