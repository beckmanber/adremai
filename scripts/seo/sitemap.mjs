// Sitemap de adremai.com no Search Console.
//   npm run seo:sitemap            → mostra o estado (só leitura; basta a permissão "Restrita")
//   npm run seo:sitemap -- --enviar → envia/reenvia o sitemap (exige permissão "Completa" da conta de serviço)
// Credenciais como no monitor (GSC_CREDENCIAIS ou GSC_CREDENCIAIS_ARQUIVO). Nada de credencial é impresso.
import { fileURLToPath } from 'node:url';
import { lerCredenciais, tokenGoogle, ORIGEM } from './monitor.mjs';

const LEITURA = 'https://www.googleapis.com/auth/webmasters.readonly';
const ESCRITA = 'https://www.googleapis.com/auth/webmasters';

export function urlSitemap(propriedade, sitemap) {
  return `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propriedade)}/sitemaps/${encodeURIComponent(sitemap)}`;
}

export async function sitemap({ enviar = false, cred = lerCredenciais(), propriedade = process.env.GSC_PROPRIEDADE || 'sc-domain:adremai.com',
  endereco = `${ORIGEM}/sitemap.xml`, fetch: f = fetch } = {}) {
  if (!cred) throw new Error('credenciais do Search Console não configuradas (docs/seo/credenciais.md)');
  const url = urlSitemap(propriedade, endereco);
  if (enviar) {
    const token = await tokenGoogle(cred, f, ESCRITA);
    const r = await f(url, { method: 'PUT', headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 403) throw new Error('envio recusado (403): a conta de serviço precisa da permissão "Completa" na propriedade');
    if (!r.ok) throw new Error(`envio recusado (${r.status})`);
  }
  const token = await tokenGoogle(cred, f, LEITURA);
  const r = await f(url, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return { endereco, enviado: false };
  if (!r.ok) throw new Error(`consulta recusada (${r.status})`);
  const j = await r.json();
  const enviadas = (j.contents || []).reduce((t, c) => t + Number(c.submitted || 0), 0);
  return { endereco, enviado: true, ultimoEnvio: j.lastSubmitted ?? null, ultimaLeitura: j.lastDownloaded ?? null,
    pendente: !!j.isPending, erros: Number(j.errors || 0), avisos: Number(j.warnings || 0), urlsEnviadas: enviadas };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  sitemap({ enviar: process.argv.includes('--enviar') })
    .then((r) => console.log(JSON.stringify(r, null, 2)))
    .catch((e) => { console.error(e.message); process.exit(1); });
}
