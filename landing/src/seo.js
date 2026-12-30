// Busca e métricas da landing (docs/seo/). Funções puras, testadas em tests/unit/landing-seo.test.ts.
//
// 1. Redirecionamentos: o binding ASSETS responde 307 (temporário) ao trocar /pagina.html por /pagina
//    e /pasta por /pasta/. Para buscadores, essas trocas são permanentes: viram 301, com o mesmo destino.
// 2. Páginas utilitárias (confirmação, saída, link inválido) ganham X-Robots-Tag: noindex.
// 3. Métricas agregadas, sem cookie e sem dado pessoal: dia, evento, caminho e canal (categoria da origem).
//    Nada de IP, agente do navegador ou endereço de origem completo é guardado. Liga com METRICAS=1.

export const UTILITARIAS = new Set(['/lista-confirmada', '/lista-saida', '/link-invalido', '/404']);

export function permanente(resposta, metodo) {
  if (resposta.status !== 307 || (metodo !== 'GET' && metodo !== 'HEAD')) return resposta;
  const destino = resposta.headers.get('Location');
  if (!destino) return resposta;
  return new Response(null, { status: 301, headers: { Location: destino, 'Cache-Control': 'public, max-age=3600' } });
}

export function comCabecalhosDeBusca(resposta, caminho) {
  const html = (resposta.headers.get('Content-Type') || '').startsWith('text/html');
  const utilitaria = UTILITARIAS.has(caminho.replace(/\.html$/, ''));
  if (!html && !utilitaria) return resposta;
  const r = new Response(resposta.body, resposta);
  if (utilitaria) r.headers.set('X-Robots-Tag', 'noindex');
  // no-transform: a borda da Cloudflare não altera o HTML. Impede a injeção automática do Web Analytics
  // (não previsto na Política de Privacidade; R35). Mesma validade de cache de antes.
  if (html) r.headers.set('Cache-Control', 'public, max-age=0, must-revalidate, no-transform');
  return r;
}

// Canais fechados: o que vai para o banco é sempre um destes valores.
export const CANAIS = ['busca_google', 'busca_outros', 'ia', 'social', 'interno', 'direto', 'campanha', 'outro'];
const BUSCA_OUTROS = /(^|\.)(bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|ecosia\.org|yandex\.[a-z]+|search\.brave\.com|startpage\.com)$/;
const IA = /(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|you\.com|phind\.com|meta\.ai|grok\.com|deepseek\.com)$/;
const SOCIAL = /(^|\.)(x\.com|t\.co|twitter\.com|instagram\.com|l\.instagram\.com|facebook\.com|l\.facebook\.com|m\.facebook\.com|linkedin\.com|lnkd\.in|youtube\.com|youtu\.be|whatsapp\.com|wa\.me|threads\.net|threads\.com|reddit\.com|tiktok\.com|bsky\.app)$/;

export function classificarCanal(referer, url) {
  if (url && url.searchParams && url.searchParams.get('utm_source')) return 'campanha';
  if (!referer) return 'direto';
  let host;
  try { host = new URL(referer).hostname.toLowerCase(); } catch { return 'outro'; }
  if (host === 'adremai.com' || host === 'www.adremai.com') return 'interno';
  if (/(^|\.)google\.(com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/.test(host) && !host.startsWith('gemini.')) return 'busca_google';
  if (BUSCA_OUTROS.test(host)) return 'busca_outros';
  if (IA.test(host)) return 'ia';
  if (SOCIAL.test(host)) return 'social';
  return 'outro';
}

const ROBO = /bot|crawl|spider|slurp|fetch|preview|monitor|lighthouse|headless|curl|wget|python|httpclient|axios|node-fetch|go-http|java\/|facebookexternalhit|embedly|vercel|uptime/i;
export const ehRobo = (agente) => !agente || ROBO.test(agente);

// Conta só visualização de página de verdade: GET, 200, HTML, navegação de documento, sem robô.
export function contaComoVisita(request, resposta) {
  if (request.method !== 'GET' || resposta.status !== 200) return false;
  if (!(resposta.headers.get('Content-Type') || '').startsWith('text/html')) return false;
  const destino = request.headers.get('Sec-Fetch-Dest');
  if (destino && destino !== 'document') return false;
  if (request.headers.get('Purpose') === 'prefetch' || request.headers.get('Sec-Purpose')) return false;
  return !ehRobo(request.headers.get('User-Agent') || '');
}

const CAMINHO = /^\/[a-z0-9/-]{0,120}$/;
export function caminhoParaMetrica(caminho) {
  const c = caminho.replace(/\.html$/, '').replace(/\/index$/, '/');
  return CAMINHO.test(c) ? c : '/outro';
}

export async function registrar(env, evento, caminho, canal) {
  if (env.METRICAS !== '1' || !env.LISTA) return;
  const dia = new Date().toISOString().slice(0, 10);
  await env.LISTA.prepare(
    `INSERT INTO metricas_diarias (dia, evento, caminho, canal, total) VALUES (?1, ?2, ?3, ?4, 1)
     ON CONFLICT (dia, evento, caminho, canal) DO UPDATE SET total = total + 1`,
  ).bind(dia, evento, caminhoParaMetrica(caminho), CANAIS.includes(canal) ? canal : 'outro').run();
}

// Retenção das métricas agregadas: 13 meses (permite comparar o mesmo mês do ano anterior). Só age com METRICAS=1.
export const RETENCAO_METRICAS_DIAS = 396;
export async function apagarMetricasAntigas(env, agora = Date.now()) {
  if (env.METRICAS !== '1' || !env.LISTA) return 0;
  const limite = new Date(agora - RETENCAO_METRICAS_DIAS * 86400000).toISOString().slice(0, 10);
  const r = await env.LISTA.prepare('DELETE FROM metricas_diarias WHERE dia < ?1').bind(limite).run();
  return r.meta?.changes ?? 0;
}
