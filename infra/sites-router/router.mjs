// Roteador dos sites dos clientes no Fly.io (ADR 0031/0032). Recebe *.adremai.site (certificado curinga no Fly) e manda
// o Fly Proxy reenviar a requisição ao app do site (fly-replay, formato JSON), com o IP verdadeiro do visitante num
// cabeçalho que só o roteador escreve (x-adremai-client-ip). É a primeira barreira de todos os sites: limite por IP
// (no conjunto e por site), métodos e tamanho de URL, e, com REQUIRE_CLOUDFLARE=1, só aceita tráfego vindo da
// Cloudflare (proteção anti-DDoS e firewall na frente). Barra antes de ligar a máquina do site: protege também o custo.
// Não lê nem guarda dados de visitantes, não tem segredo e não fala com o banco do Adremai. Sem dependências.
import { resolveTxt } from "node:dns/promises";
import { createServer } from "node:http";
import { isIP } from "node:net";

const BASE = (process.env.SITES_BASE_DOMAIN ?? "adremai.site").toLowerCase();
const PREFIX = process.env.SITE_APP_PREFIX ?? "adremai-s-";
const PLATFORM = process.env.PLATFORM_URL ?? "https://adremai.com";
const REQUIRE_CF = process.env.REQUIRE_CLOUDFLARE === "1";
export const CLIENT_IP_HEADER = "x-adremai-client-ip";
const RESERVED = new Set(["www", "app", "api", "admin", "adremai", "mail", "email", "previa", "preview", "static", "cdn", "assets", "status", "clientes", "sites"]);
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;
const METHODS = new Set(["GET", "HEAD", "POST"]);
const MAX_URL = 2048;
// Limites por minuto. Folgados para gente de verdade (uma página puxa ~5 recursos), apertados para robô.
export const LIMITS = { perIp: 600, perIpSite: 240, perIpPost: 30 };

/** Para onde vai um host: app do site, redirecionamento da raiz ou nada. */
export function route(rawHost, base = BASE, prefix = PREFIX) {
  const host = String(rawHost ?? "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
  if (host === base || host === `www.${base}`) return { kind: "raiz" };
  if (!host.endsWith(`.${base}`)) return { kind: "nenhum" };
  const label = host.slice(0, -(base.length + 1));
  if (!LABEL.test(label) || RESERVED.has(label)) return { kind: "nenhum" };
  return { kind: "site", app: `${prefix}${label}`, host };
}

// Faixas oficiais da Cloudflare (https://www.cloudflare.com/ips-v4/ e /ips-v6/, consultadas em 27/11/2026).
const CF = ["173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20",
  "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13", "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32"];

function toBig(ip) {
  if (isIP(ip) === 4) return { v: 4, n: ip.split(".").reduce((a, x) => (a << 8n) + BigInt(Number(x)), 0n) };
  if (isIP(ip) !== 6) return null;
  const [head, tail = ""] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = ip.includes("::") ? (tail ? tail.split(":") : []) : [];
  const parts = ip.includes("::") ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  if (parts.length !== 8) return null;
  return { v: 6, n: parts.reduce((a, x) => (a << 16n) + BigInt(parseInt(x || "0", 16)), 0n) };
}
const CF_NETS = CF.map((c) => { const [ip, bits] = c.split("/"); const b = toBig(ip); return { ...b, bits: BigInt(bits) }; });
export function isCloudflare(ip) {
  const a = toBig(String(ip ?? ""));
  if (!a) return false;
  return CF_NETS.some((net) => {
    if (net.v !== a.v) return false;
    const shift = (a.v === 4 ? 32n : 128n) - net.bits;
    return (a.n >> shift) === (net.n >> shift);
  });
}

/** IP do visitante. Fly-Client-IP é escrito pelo Fly Proxy; CF-Connecting-IP só vale se a conexão veio da Cloudflare. */
export function clientIp(headers, requireCf = REQUIRE_CF) {
  const fly = String(headers["fly-client-ip"] ?? "").trim();
  if (isCloudflare(fly)) {
    const cf = String(headers["cf-connecting-ip"] ?? "").trim();
    return isIP(cf) ? cf : null;
  }
  if (requireCf) return null;
  return isIP(fly) ? fly : null;
}

/** Janela de 1 minuto por chave, com limpeza (muitos IPs diferentes não esgotam a memória). */
export function limiter(max, windowMs = 60_000, maxKeys = 50_000) {
  const hits = new Map();
  let sweep = 0;
  return (key, now = Date.now()) => {
    if (now > sweep) {
      for (const [k, h] of hits) if (h.reset < now) hits.delete(k);
      sweep = now + windowMs;
    }
    if (hits.size >= maxKeys && !hits.has(key)) return true; // sob ataque de muitos IPs: recusa novos até a limpeza
    const h = hits.get(key);
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
    h.n++;
    return h.n > max;
  };
}

// O app do site precisa existir na organização. _apps.internal (DNS interno do Fly) lista todos os apps da organização,
// inclusive os de máquina desligada (o Fly Proxy liga a máquina no replay). Sem o app: 404, e não o 502 do proxy.
let apps = { set: new Set(), until: 0 };
/** @param {string} app @param {(name: string) => Promise<any>} [lookup] */
async function exists(app, lookup = resolveTxt) {
  if (apps.until < Date.now()) {
    try {
      const txt = await lookup("_apps.internal");
      apps = { set: new Set(txt.flat().join(",").split(",").map((x) => x.trim()).filter(Boolean)), until: Date.now() + 20_000 };
    } catch {
      apps = { set: apps.set, until: Date.now() + 5_000 };
    }
  }
  return apps.set.has(app);
}

const page = (title, text) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>`
  + `<body style="font:16px/1.6 system-ui;max-width:34rem;margin:4rem auto;padding:0 1.25rem;color:#1d1d1b"><h1 style="font-size:1.5rem">${title}</h1><p>${text}</p></body></html>`;
const HEADERS = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Referrer-Policy": "no-referrer" };
function reply(res, status, title, text, extra = {}) {
  res.writeHead(status, { ...HEADERS, ...extra });
  res.end(page(title, text));
}

/** @param {{ lookup?: (name: string) => Promise<unknown>, requireCf?: boolean, now?: () => number }} [opts] */
export function createRouter({ lookup = undefined, requireCf = REQUIRE_CF, now = () => Date.now() } = {}) {
  const perIp = limiter(LIMITS.perIp);
  const perIpSite = limiter(LIMITS.perIpSite);
  const perIpPost = limiter(LIMITS.perIpPost);
  return async function handler(req, res) {
    if (req.url === "/__saude") { res.writeHead(200, { "Content-Type": "text/plain" }); return res.end("ok"); }
    const method = req.method ?? "GET";
    if (!METHODS.has(method)) return reply(res, 405, "Método não permitido", "Este site só aceita leitura e envio de formulários.", { Allow: "GET, HEAD, POST" });
    if ((req.url ?? "").length > MAX_URL) return reply(res, 414, "Endereço longo demais", "Confira o endereço e tente de novo.");
    const ip = clientIp(req.headers, requireCf);
    if (!ip) return reply(res, 403, "Acesso recusado", "Abra o site pelo endereço público.");
    const t = now();
    if (perIp(ip, t) || (method === "POST" && perIpPost(ip, t))) {
      return reply(res, 429, "Muitas requisições", "Muitos acessos em pouco tempo. Aguarde um minuto e tente de novo.", { "Retry-After": "60" });
    }
    const r = route(req.headers.host);
    if (r.kind === "raiz") { res.writeHead(301, { Location: PLATFORM, "Cache-Control": "public, max-age=3600" }); return res.end(); }
    // O Fly Proxy devolve a requisição com fly-replay-failed quando o app do site não existe ou não responde.
    if (r.kind === "site" && !req.headers["fly-replay-failed"] && (await exists(r.app, lookup))) {
      if (perIpSite(`${ip}|${r.app}`, t)) return reply(res, 429, "Muitas requisições", "Muitos acessos em pouco tempo. Aguarde um minuto e tente de novo.", { "Retry-After": "60" });
      res.writeHead(200, { "Content-Type": "application/vnd.fly.replay+json", "Cache-Control": "no-store" });
      return res.end(JSON.stringify({ app: r.app, transform: {
        set_headers: [{ name: CLIENT_IP_HEADER, value: ip }],
        delete_headers: ["cf-connecting-ip", "x-forwarded-for", "true-client-ip", "x-real-ip"],
      } }));
    }
    return reply(res, 404, "Site não encontrado", "Este endereço não tem um site publicado no Adremai agora.");
  };
}

export const handler = createRouter();

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer((req, res) => void handler(req, res));
  // Conexão lenta (slowloris) não segura o roteador.
  Object.assign(server, { headersTimeout: 10_000, requestTimeout: 15_000, keepAliveTimeout: 5_000, maxHeadersCount: 80 });
  server.listen(Number(process.env.PORT ?? 8080), () => console.log(`roteador dos sites no ar${REQUIRE_CF ? " (só Cloudflare)" : ""}`));
}
