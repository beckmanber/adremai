import { z } from "zod";
import { getActor, type Actor } from "../auth/session";
import { AppError, fromDbError } from "../app/errors";
import { getPool } from "./db";

// Utilitários das rotas de API: sessão obrigatória, mesma origem (CSRF), JSON
// validado, limite de taxa e erros sem detalhes internos.

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// Limite por usuário e rota em duas camadas. A memória do processo barra rajadas sem tocar no
// banco, mas cada instância tem o próprio contador; por isso mutações e o teto diário contam também
// no banco (public.hit_rate_limit), que vale para todas as instâncias. Leituras (polling da tela)
// ficam só na memória: são autenticadas, baratas e não iniciam trabalho.
const buckets = new Map<string, { count: number; resetAt: number }>();
function rateLimited(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  b.count++;
  return b.count > limit;
}

/** Conta o pedido no banco em uma ida só: por minuto e, se houver, no teto diário. */
async function limitedInDb(key: string, perMinute: number, daily?: number): Promise<"minuto" | "dia" | null> {
  const { rows: [r] } = await getPool().query(
    `select public.hit_rate_limit($1, $2, 60) as m, case when $4::int is null then false else public.hit_rate_limit($3, $4, 86400) end as d`,
    [`${key}:60`, perMinute, `${key}:86400`, daily ?? null]);
  return r.m ? "minuto" : r.d ? "dia" : null;
}

/** Limite padrão das leituras sem limite próprio (polling de várias abas cabe com folga). */
const READ_LIMIT = 300;

// Bytes, não caracteres: o maior corpo válido (decisão com justificativa, ~6 mil caracteres) cabe mesmo em UTF-8 de 4 bytes.
const MAX_BODY_BYTES = 64_000;

/** Lê o corpo parando no limite: um corpo enorme não chega inteiro à memória. Null = grande demais. */
async function readLimited(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

type Handler<S extends z.ZodType | undefined> = (ctx: {
  actor: Actor;
  body: S extends z.ZodType ? z.infer<S> : undefined;
  params: Record<string, string>;
  req: Request;
}) => Promise<Response>;

const uuid = z.uuid();

export function route<S extends z.ZodType | undefined = undefined>(opts: {
  schema?: S; mutation?: boolean; name: string;
  /** Pedidos por minuto por usuário. */
  limit?: number;
  /** Teto por usuário em 24 h para o que inicia trabalho (criação, execuções, construção). */
  daily?: number;
  /** Parâmetros de URL que não são UUID, cada um com formato fechado (ex.: nome de arquivo). */
  textParams?: Record<string, RegExp>;
  /** Corpo maior que o padrão (64 KB), só para envio de arquivo (ex.: peça do Estúdio). */
  maxBytes?: number;
}, fn: Handler<S>) {
  return async (req: Request, ctx?: { params: Promise<Record<string, string>> }): Promise<Response> => {
    try {
      const params = (await ctx?.params) ?? {};
      // IDs na URL só identificam o recurso; a autorização vem da membership.
      if (Object.entries(params).some(([k, v]) => (opts.textParams?.[k] ? !opts.textParams[k].test(v) : !uuid.safeParse(v).success))) {
        return json(404, { error: "nao_encontrado", message: "Não encontrado." });
      }
      const actor = await getActor();
      if (!actor) return json(401, { error: "nao_autenticado", message: "Entre na sua conta para continuar." });
      if (opts.mutation) {
        if (!sameOrigin(req)) return json(403, { error: "origem_invalida", message: "Requisição recusada." });
        if (!req.headers.get("content-type")?.startsWith("application/json")) {
          return json(415, { error: "formato_invalido", message: "Envie JSON." });
        }
      }
      const key = `${actor.userId}:${opts.name}`;
      const perMinute = opts.limit ?? (opts.mutation ? 30 : READ_LIMIT);
      // A memória barra a rajada antes; só o que passou por ela vai ao banco.
      const tooMany = () => json(429, { error: "muitas_requisicoes", message: "Muitas ações em pouco tempo. Aguarde um minuto." });
      if (rateLimited(key, perMinute)) return tooMany();
      const db = opts.mutation || opts.daily ? await limitedInDb(key, perMinute, opts.daily) : null;
      if (db === "minuto") return tooMany();
      if (db === "dia") {
        return json(429, { error: "limite_diario", message: "Você atingiu o limite diário desta ação. Tente de novo amanhã ou fale com o suporte." });
      }
      let body: unknown = undefined;
      if (opts.schema) {
        const raw = await readLimited(req, opts.maxBytes ?? MAX_BODY_BYTES);
        if (raw === null) return json(413, { error: "muito_grande", message: "Conteúdo grande demais." });
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          return json(400, { error: "json_invalido", message: "JSON inválido." });
        }
        const r = opts.schema.safeParse(parsed);
        if (!r.success) return json(400, { error: "dados_invalidos", message: "Dados inválidos.", issues: r.error.issues.map((i) => ({ path: i.path, message: i.message })) });
        body = r.data;
      }
      return await fn({ actor, body: body as never, params, req });
    } catch (e) {
      const app = e instanceof AppError ? e : fromDbError(e);
      if (app) return json(app.status, { error: app.code, message: app.userMessage });
      console.error(`[api:${opts.name}]`, e instanceof Error ? e.message : "erro");
      return json(500, { error: "erro_interno", message: "Algo deu errado do nosso lado. Nada foi perdido; tente de novo." });
    }
  };
}

export const ok = (body: unknown, status = 200) => json(status, body);

