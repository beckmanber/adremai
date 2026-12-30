// Cookie de sessão da plataforma (D45, ADR 0026).
//
// Em produção o nome começa com `__Host-`: o navegador só aceita esse cookie com `Secure`, `Path=/` e SEM `Domain`,
// então ele vale apenas para o endereço exato da plataforma e nunca é enviado a subdomínios. Os sites dos clientes ficam
// em outro domínio (ADR 0026); este prefixo é a segunda camada (defesa em profundidade).
//
// Em desenvolvimento e nos testes locais (HTTP puro) o cookie continua com o nome padrão do Supabase, porque `Secure`
// não funciona em todo navegador sem HTTPS. Mesma convenção do `next.config.ts` (HSTS e upgrade-insecure-requests só fora do dev).
//
// Observação: trocar o nome encerra as sessões abertas uma única vez (o cookie antigo deixa de ser lido).
export const SESSION_COOKIE_NAME = "__Host-adremai-auth";

type SessionCookieOptions = { name: string; path: "/"; sameSite: "lax"; secure: true };

/**
 * Opções de cookie da sessão; `undefined` fora de produção (mantém o padrão do Supabase).
 * O padrão do parâmetro é `process.env.NODE_ENV` escrito por extenso: o Next só o substitui assim no bundle do navegador.
 */
export function sessionCookieOptions(nodeEnv: string | undefined = process.env.NODE_ENV): SessionCookieOptions | undefined {
  if (nodeEnv !== "production") return undefined;
  return { name: SESSION_COOKIE_NAME, path: "/", sameSite: "lax", secure: true };
}
