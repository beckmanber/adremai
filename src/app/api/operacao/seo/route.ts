import { z } from "zod";
import { isOperator } from "@/lib/ops/operator";
import { decidirAcao, decidirPauta } from "@/lib/ops/seo";
import { getPool } from "@/lib/server/db";
import { ok, route } from "@/lib/server/http";

// Decisões do painel de SEO (/operacao/seo): pautas do Journal e ações recomendadas. Só operadores (404 para os demais,
// como as páginas da área interna). Nada aqui publica: aprovar um texto grava o hash aprovado; a publicação continua
// sendo build + deploy autorizados, que só publicam o arquivo com esse hash.

const Texto = z.string().trim().max(4000).refine((v) => !/[\u0000-\u0008\u000B-\u001F\u007F]/.test(v), "Caracteres inválidos.");
const Id = z.string().regex(/^\d{1,18}$/);
const Corpo = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("pauta"), id: Id, decisao: z.enum(["aprovar_pauta", "recusar", "aprovar_texto", "pedir_alteracoes"]),
    comentario: Texto.optional(), hash: z.string().regex(/^[a-f0-9]{64}$/).optional() }),
  z.object({ tipo: z.literal("acao"), id: Id, decisao: z.enum(["aceitar", "recusar", "feita", "descartar"]), nota: Texto.optional() }),
]);

const naoEncontrado = () => new Response(JSON.stringify({ error: "nao_encontrado", message: "Não encontrado." }), {
  status: 404, headers: { "Content-Type": "application/json" },
});

export const POST = route({ name: "operacao.seo.decidir", schema: Corpo, mutation: true, limit: 30 }, async ({ actor, body }) => {
  const pool = getPool();
  if (!(await isOperator(pool, actor.userId))) return naoEncontrado();
  const quem = `operador:${actor.userId.slice(0, 8)}`;
  if (body.tipo === "pauta") {
    const r = await decidirPauta(pool, body.id, body.decisao, quem, body.comentario, body.hash);
    return r.ok ? ok({ ok: true }) : ok({ ok: false, motivo: r.motivo }, 409);
  }
  const feito = await decidirAcao(pool, body.id, body.decisao, quem, body.nota);
  return feito ? ok({ ok: true }) : ok({ ok: false, motivo: "estado_mudou" }, 409);
});
