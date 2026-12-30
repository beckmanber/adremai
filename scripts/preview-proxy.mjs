// Proxy da prévia privada (J1-07): serve o app gerado em ORIGEM ISOLADA da plataforma,
// só para membros da empresa, com ticket assinado de curta duração. Injeta o token de
// tráfego da E2B no servidor; o app gerado nunca recebe cookies nem segredos da Adremai.
// Uso: node --env-file-if-exists=.env.local scripts/preview-proxy.mjs  (PREVIEW_PORT, PREVIEW_ORIGIN)
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";

const COOKIE = "__adremai_previa";
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer", "host", "content-length"]);

// Mesma regra de src/lib/build/preview-ticket.ts: em produção, segredo próprio de 32+ caracteres.
export function previewKey(env = process.env) {
  const own = env.PREVIEW_TICKET_SECRET;
  if (env.NODE_ENV === "production" && (!own || own.length < 32)) throw new Error("PREVIEW_TICKET_SECRET ausente ou curto (mínimo 32 caracteres) em produção");
  const root = own || env.SUPABASE_SECRET_KEY || env.DATABASE_URL;
  if (!root) throw new Error("segredo do servidor ausente para verificar prévias");
  return createHmac("sha256", root).update("adremai-preview-ticket-v1").digest();
}

function sign(obj, key) {
  const body = Buffer.from(JSON.stringify(obj)).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

export function verify(token, key, now = Date.now()) {
  const [body, sig] = String(token ?? "").split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", key).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return typeof t.exp === "number" && t.exp > now && typeof t.pid === "string" && typeof t.uid === "string" ? t : null;
  } catch {
    return null;
  }
}

// Mesma regra de sslFor em src/lib/server/db.ts: CA verificada com DATABASE_CA_CERT; sem ela, só fora de produção.
export function sslFor(url, env = process.env) {
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(url)) return undefined;
  const ca = env.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (ca) return { ca, rejectUnauthorized: true };
  if (env.NODE_ENV === "production" && env.DATABASE_TLS_ALLOW_UNVERIFIED !== "1") {
    throw new Error("DATABASE_CA_CERT ausente: em produção a conexão com o banco precisa verificar o certificado");
  }
  return { rejectUnauthorized: false };
}

function cookies(req) {
  return Object.fromEntries((req.headers.cookie ?? "").split(";").map((p) => p.trim().split("=")).filter((x) => x[0]).map(([k, ...v]) => [k, v.join("=")]));
}

// Página do PRODUTO para estados da prévia (D37): nunca mostrar JSON de infraestrutura ao cliente.
const APP = process.env.APP_ORIGIN ?? "http://localhost:3000";

/**
 * Prévia incorporada no painel (redesign de 25/11/2026): só o painel do Adremai (APP_ORIGIN) pode pôr a prévia
 * num iframe. O site gerado manda frame-ancestors 'none' (vale para o site público); aqui, só na prévia privada,
 * a diretiva vira a origem do painel. X-Frame-Options sai porque não aceita origem (e DENY venceria).
 */
export function allowPanelFraming(csp, app = APP) {
  const directive = `frame-ancestors ${new URL(app).origin}`;
  if (!csp) return directive;
  return /(^|;)\s*frame-ancestors[^;]*/i.test(csp) ? csp.replace(/(^|;)(\s*)frame-ancestors[^;]*/i, `$1$2${directive}`) : `${csp}; ${directive}`;
}

/** Tira o atributo Domain de um Set-Cookie vindo do app gerado. */
export function hostOnlyCookie(cookie) {
  return String(cookie).split(";").filter((part) => !/^\s*domain\s*=/i.test(part)).join(";");
}

function page(res, status, title, text) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex",
    "Content-Security-Policy": allowPanelFraming("default-src 'none'; style-src 'unsafe-inline'"), "X-Content-Type-Options": "nosniff" });
  res.end(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Adremai</title>`
    + `<body style="font:16px/1.6 system-ui;max-width:36rem;margin:4rem auto;padding:0 1.25rem;color:#1d1d1b;background:#faf8f4">`
    + `<p style="font-weight:700;letter-spacing:-.01em">adremai<span style="color:#c2410c">.</span></p><h1 style="font-size:1.6rem;line-height:1.2">${title}</h1><p>${text}</p>`
    + `<p><a href="${APP}/" target="_top" style="display:inline-block;margin-top:.5rem;padding:.55rem 1rem;border-radius:.5rem;background:#1d1d1b;color:#fff;text-decoration:none">Voltar ao painel da empresa</a></p></body></html>`);
}

export function createPreviewProxy({ pool, key, https = false, fetchImpl = fetch }) {
  const cache = new Map();
  async function upstream(pid, uid) {
    const k = `${pid}:${uid}`;
    const hit = cache.get(k);
    if (hit && hit.until > Date.now()) return hit.value;
    const { rows: [r] } = await pool.query("select public.preview_upstream($1) as u", [pid]);
    let value = r?.u ?? null;
    if (value) {
      // Membership revalidada (cache curto): remover alguém da empresa corta o acesso.
      const m = await pool.query("select 1 from public.memberships where tenant_id = $1 and user_id = $2", [value.tenant_id, uid]);
      if (!m.rowCount) value = { denied: true };
    }
    cache.set(k, { value, until: Date.now() + 30_000 });
    return value;
  }

  return async function handler(req, res) {
    try {
      const url = new URL(req.url, "http://previa");
      if (url.pathname === "/__adremai/entrar") {
        const t = verify(url.searchParams.get("t"), key);
        if (!t) return page(res, 403, "Este link de prévia expirou", "Os links de entrada valem por poucos minutos. Abra a prévia de novo pelo painel da empresa.");
        const up = await upstream(t.pid, t.uid);
        if (!up || up.denied) return page(res, 403, "Prévia encerrada", "Esta prévia já terminou ou você não tem acesso a ela. No painel da empresa você pode abrir uma nova prévia do site.");
        const session = sign({ pid: t.pid, uid: t.uid, exp: Math.min(Date.parse(up.expires_at), Date.now() + 60 * 60_000), n: randomBytes(8).toString("hex") }, key);
        res.writeHead(303, { Location: "/", "Cache-Control": "no-store",
          "Set-Cookie": `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}` });
        return res.end();
      }
      const s = verify(cookies(req)[COOKIE], key);
      if (!s) return page(res, 401, "Prévia privada", "Esta prévia é só sua. Abra pelo painel da empresa no Adremai.");
      const up = await upstream(s.pid, s.uid);
      if (!up || up.denied) return page(res, 410, "Prévia encerrada", "Cada prévia fica no ar por até 30 minutos. No painel da empresa você pode abrir uma nova; o site construído continua salvo.");
      if (up.execution === "simulado" || !up.upstream) {
        return page(res, 200, "Prévia simulada", "Esta versão foi construída em modo simulado: não há site real para mostrar.");
      }
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && k !== "cookie") headers[k] = v;
      // Cookies do app passam; o cookie da prévia nunca chega ao código gerado.
      const appCookies = (req.headers.cookie ?? "").split(";").map((p) => p.trim()).filter((p) => p && !p.startsWith(`${COOKIE}=`)).join("; ");
      if (appCookies) headers.cookie = appCookies;
      headers["e2b-traffic-access-token"] = up.traffic_token;
      headers["x-forwarded-proto"] = https ? "https" : "http";
      const target = new URL(url.pathname + url.search, up.upstream);
      if (headers.origin) headers.origin = target.origin;
      const body = ["GET", "HEAD"].includes(req.method) ? undefined : req;
      const r = await fetchImpl(target, { method: req.method, headers, body, duplex: body ? "half" : undefined, redirect: "manual" });
      // Erro da infraestrutura da sandbox (JSON com sandboxId, porta fechada, sandbox encerrada): página do produto.
      if (r.status >= 500 && (r.headers.get("content-type") ?? "").includes("json")) {
        return page(res, 503, "A prévia não está respondendo", "O site desta prévia parou de responder. O site construído continua salvo: no painel da empresa você pode abrir uma nova prévia.");
      }
      const out = {};
      r.headers.forEach((v, k) => { if (!HOP.has(k) && k !== "set-cookie" && k !== "content-encoding" && k !== "x-frame-options") out[k] = v; });
      out["content-security-policy"] = allowPanelFraming(r.headers.get("content-security-policy"));
      const loc = r.headers.get("location");
      if (loc) {
        const l = new URL(loc, target);
        out.location = l.origin === target.origin ? l.pathname + l.search : loc;
      }
      const setCookies = r.headers.getSetCookie?.() ?? [];
      // Cookie do app gerado fica preso ao host da prévia: sem Domain, ele não alcança o domínio-pai do painel
      // (cookie tossing, ADR 0026), mesmo que a prévia rode num subdomínio irmão do painel para poder ser incorporada.
      if (setCookies.length) out["set-cookie"] = setCookies.map(hostOnlyCookie);
      out["x-robots-tag"] = "noindex";
      res.writeHead(r.status, out);
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      if (!res.headersSent) page(res, 503, "A prévia não está respondendo", "Não foi possível falar com a prévia agora. No painel da empresa você pode verificar o estado e abrir uma nova prévia.");
      console.error("[previa]", e?.message ?? e);
    }
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PREVIEW_PORT ?? 3100);
  const origin = new URL(process.env.PREVIEW_ORIGIN ?? `http://127.0.0.1:${port}`);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: sslFor(process.env.DATABASE_URL ?? "") });
  createServer(createPreviewProxy({ pool, key: previewKey(), https: origin.protocol === "https:" }))
    .listen(port, origin.hostname, () => console.log(`prévia privada em ${origin.origin}`));
}
