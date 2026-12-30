// Utilitários HTTP: cabeçalhos de segurança, cookies, corpo de formulário e limite de taxa.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const escape = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
export const sha256 = (s) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookie(name, value, { maxAge, path = "/", httpOnly = true, secure = false, sameSite = "Lax" } = {}) {
  return [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`,
    maxAge != null ? `Max-Age=${maxAge}` : null, httpOnly ? "HttpOnly" : null, secure ? "Secure" : null].filter(Boolean).join("; ");
}

export async function readForm(req, limit = 16 * 1024) {
  if (!(req.headers["content-type"] ?? "").startsWith("application/x-www-form-urlencoded")) return null;
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) return null;
    chunks.push(c);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

/** Requisições de formulário só da própria origem (proteção contra envio cruzado). */
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // navegadores antigos/HTTP direto: o honeypot e o limite de taxa continuam valendo
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * Origens que podem mostrar o site numa moldura: só o painel do Adremai (FRAME_ANCESTORS, definido pela
 * hospedagem). Aceita apenas origem https sem caminho, ou http://localhost / 127.0.0.1 com porta (painel
 * local). Qualquer outra coisa é descartada; sem nenhuma válida, ninguém emoldura o site.
 */
export function parseFrameAncestors(v) {
  return String(v ?? "").split(/[\s,]+/).filter(Boolean)
    .filter((o) => /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?::\d{1,5})?$/i.test(o)
      || /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(o))
    .slice(0, 5);
}

export function securityHeaders({ https, scriptSrc = [], frameAncestors = [] }) {
  const framed = frameAncestors.length > 0;
  return {
    "Content-Security-Policy": [
      "default-src 'self'", `script-src 'self'${scriptSrc.length ? " " + scriptSrc.join(" ") : ""}`, "style-src 'self'",
      "img-src 'self' data:", "form-action 'self'", `frame-ancestors ${framed ? frameAncestors.join(" ") : "'none'"}`, "base-uri 'none'", "object-src 'none'",
      ...(https ? ["upgrade-insecure-requests"] : []),
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Origin-Agent-Cluster": "?1",
    // X-Frame-Options não aceita lista de origens: com moldura permitida, vale só o frame-ancestors (navegadores atuais).
    ...(framed ? {} : { "X-Frame-Options": "DENY" }),
    "X-Permitted-Cross-Domain-Policies": "none",
    "X-DNS-Prefetch-Control": "off",
    ...(https ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
  };
}

/**
 * Limite por chave numa janela. Limpa as chaves vencidas e tem teto de chaves: um ataque com muitos IPs diferentes
 * não esgota a memória (acima do teto, chave nova é recusada até a limpeza).
 */
export function rateLimiter(limit, windowMs, maxKeys = 20_000) {
  const hits = new Map();
  let sweep = 0;
  return (key, now = Date.now()) => {
    if (now > sweep) {
      for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
      sweep = now + windowMs;
    }
    const h = hits.get(key);
    if (!h || h.reset < now) {
      if (hits.size >= maxKeys) return true;
      hits.set(key, { n: 1, reset: now + windowMs });
      return false;
    }
    h.n++;
    return h.n > limit;
  };
}

export function hmac(secret, value) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
