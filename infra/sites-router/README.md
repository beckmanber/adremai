# Roteador dos sites (Fly.io, app `adremai-sites`)

Recebe `*.adremai.site` (certificado curinga no Fly) e reenvia cada requisição ao app do site (`adremai-s-<rótulo>`)
por `fly-replay`, que preserva Host e IP do visitante. Sem dados, sem segredos. ADR 0031.

- Máquina: `node:24-alpine`, `shared-cpu-1x` 256 MB, região `gru`, autostop/autostart.
- Atualizar o código (depois de testar `tests/unit/sites-router.test.ts`):
  `fly machine update <id> -a adremai-sites --file-local /app/router.mjs=infra/sites-router/router.mjs --yes`
- DNS (zona `adremai.site`, Cloudflare, sem proxy): `A *` → IPv4 compartilhado do app, `AAAA *` → IPv6 do app,
  `CNAME _acme-challenge` → alvo de validação mostrado por `fly certs show '*.adremai.site' -a adremai-sites`.
- Raiz e `www` redirecionam para `https://adremai.com`; rótulo reservado ou app inexistente: 404.

## Proteções (ADR 0032)

- `REQUIRE_CLOUDFLARE=1` (em produção): só faixas oficiais da Cloudflare (lista no código, de 27/11/2026; conferir em https://www.cloudflare.com/ips/ ao atualizar).
- Limites por minuto em `LIMITS` (por IP no conjunto, por IP e site, envios). IP real repassado em `x-adremai-client-ip`.
- Ligar/desligar: `fly machine update <id> -a adremai-sites --env REQUIRE_CLOUDFLARE=1 --yes`.
