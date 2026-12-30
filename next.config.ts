import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Navegador só fala com a própria origem e com o Supabase Auth (login). Sem nonces: o
// cacheComponents exige renderização estática onde possível (guia de CSP do Next 16, "Without
// Nonces"). O que mais protege aqui é frame-ancestors, object-src, base-uri e form-action;
// 'unsafe-inline' em script-src continua necessário para o runtime do Next sem nonce.
function supabaseOrigins(): string {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    return `${u.origin} wss://${u.host}`;
  } catch {
    return "";
  }
}

// Prévia privada do site incorporada no painel (iframe na origem isolada da prévia). Só essa origem.
function previewOrigin(): string {
  try {
    return new URL(process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:3100").origin;
  } catch {
    return "";
  }
}

/** Sites publicados das empresas (https://*.adremai.site), para a aba Site mostrar o site no ar. */
function sitesOrigin(): string {
  const base = (process.env.SITES_BASE_DOMAIN ?? "").trim().toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(base) ? `https://*.${base}` : "";
}

/** Hospedagem local de teste (src/lib/build/local-hosting.ts): só em desenvolvimento e com SITES_LOCAL_HOSTING=1. */
function localSitesOrigin(): string {
  return isDev && process.env.SITES_LOCAL_HOSTING === "1" ? "http://localhost:*" : "";
}

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self' ${supabaseOrigins()}`.trim(),
  // Aba Site: a prévia privada e o site publicado da empresa (subdomínios de SITES_BASE_DOMAIN, ex.: adremai.site).
  // 'self': a prévia editável do site (/api/companies/:id/site/editable) é do próprio painel.
  `frame-src ${["'self'", previewOrigin(), sitesOrigin(), localSitesOrigin()].filter(Boolean).join(" ")}`,
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  // Só no `next dev`: permite abrir o servidor local pelo celular na mesma rede Wi-Fi (http://192.168.x.x:3000).
  // Não vale em produção.
  allowedDevOrigins: ["192.168.*.*"],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      // A prévia editável do site (aba Site) é a única página que o próprio painel emoldura: a rota define a CSP
      // dela (sem script, sandbox, frame-ancestors 'self'); aqui ficam os demais cabeçalhos, sem X-Frame-Options.
      { source: "/:path((?!api/companies/[^/]+/site/editable$).*)", headers: securityHeaders },
      { source: "/api/companies/:id/site/editable", headers: securityHeaders.filter((h) => h.key !== "Content-Security-Policy" && h.key !== "X-Frame-Options") },
    ];
  },
};

export default nextConfig;
