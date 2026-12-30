#!/usr/bin/env node
// Monitor de SEO de adremai.com (docs/seo/automacoes.md). Só LÊ: nunca altera página, nunca publica.
//
//   npm run seo:monitor                       auditoria técnica (sem credencial nenhuma)
//   npm run seo:monitor -- --periodo mensal   relatório de 28 dias em vez de 7
//   npm run seo:monitor -- --salvar           grava docs/seo/relatorios/AAAA-MM-DD-<periodo>.md
//
// Opcionais (só leitura, ver docs/seo/analytics.md):
//   GSC_CREDENCIAIS   JSON da conta de serviço (texto ou base64) com acesso de leitura à propriedade
//   GSC_PROPRIEDADE   padrão "sc-domain:adremai.com"
//   PAGESPEED_API_KEY chave da PageSpeed Insights API (sem ela, a cota pública é pequena)
// Credenciais nunca vão para o relatório nem para o log.

import { createSign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ORIGEM = 'https://adremai.com';
const UA = 'AdremaiSeoMonitor/1.0 (+https://adremai.com/sobre)';
const MAX_URLS = 200;
const PAUSA_MS = 300;
const MARCA = /adrem/i;

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export async function buscar(url, { fetch: f = fetch, metodo = 'GET', seguir = false, tentativas = 2 } = {}) {
  for (let i = 0; i < tentativas; i++) {
    try {
      const r = await f(url, { method: metodo, redirect: seguir ? 'follow' : 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
      const corpo = metodo === 'GET' && (r.headers.get('content-type') || '').match(/html|xml|text/) ? await r.text() : '';
      return { status: r.status, local: r.headers.get('location'), tipo: r.headers.get('content-type') || '', robots: r.headers.get('x-robots-tag') || '', corpo };
    } catch (e) {
      if (i === tentativas - 1) return { status: 0, erro: String(e?.name || e) };
      await dormir(1000);
    }
  }
}

// ---------- leitura de HTML (só o necessário, sem dependência) ----------

const attr = (tag, nome) => (new RegExp(`${nome}\\s*=\\s*"([^"]*)"`, 'i').exec(tag) || [])[1] ?? null;
export function lerPagina(html) {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (k, v) => metas.find((t) => (attr(t, k) || '').toLowerCase() === v);
  const canon = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((t) => (attr(t, 'rel') || '').toLowerCase() === 'canonical');
  const des = (s) => s?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return {
    titulo: des((/<title>([^<]*)<\/title>/i.exec(html) || [])[1]?.trim() || null),
    descricao: des(attr(meta('name', 'description') || '', 'content')),
    robots: attr(meta('name', 'robots') || '', 'content') || '',
    canonical: canon ? attr(canon, 'href') : null,
    ogImagem: attr(meta('property', 'og:image') || '', 'content'),
    h1: (html.match(/<h1\b/gi) || []).length,
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1]),
    links: [...html.matchAll(/<a\b[^>]*href="([^"#]+)/gi)].map((m) => m[1]),
    artigo: dadosDoArtigo(html),
  };
}

// Artigo do Journal: palavras-chave e datas do BlogPosting e o texto corrido (para links internos e atualização).
function dadosDoArtigo(html) {
  let ld = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
    try { const j = JSON.parse(m[1]); if (j['@type'] === 'BlogPosting') ld = j; } catch { /* JSON-LD inválido já é apontado na auditoria */ }
  }
  if (!ld) return null;
  const corpo = (/<div class="j-prose">([\s\S]*?)<p class="j-como/.exec(html) || [])[1] || '';
  const texto = corpo.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').toLowerCase();
  const linksTexto = [...corpo.matchAll(/<a\b[^>]*href="([^"#]+)/gi)].map((m) => m[1]);
  return {
    titulo: ld.headline || '', palavras: String(ld.keywords || '').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean),
    publicado: ld.datePublished || null, modificado: ld.dateModified || null, texto, linksTexto,
  };
}

export const urlsDoSitemap = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

// ---------- auditoria técnica ----------

export async function auditar({ origem = ORIGEM, fetch: f = fetch, pausa = PAUSA_MS } = {}) {
  const problemas = []; // { nivel: 'critico' | 'aviso', onde, oque }
  const p = (nivel, onde, oque) => problemas.push({ nivel, onde, oque });
  const paginas = [];

  const robots = await buscar(`${origem}/robots.txt`, { fetch: f });
  if (robots.status !== 200) p('critico', '/robots.txt', `status ${robots.status}`);
  else {
    if (!/^Sitemap:\s*https:\/\/adremai\.com\/sitemap\.xml/m.test(robots.corpo)) p('aviso', '/robots.txt', 'sem a linha Sitemap');
    if (/^Disallow:\s*\/\s*$/m.test(robots.corpo)) p('critico', '/robots.txt', 'Disallow: / bloqueia o site inteiro');
  }

  const sm = await buscar(`${origem}/sitemap.xml`, { fetch: f });
  let urls = [];
  if (sm.status !== 200) p('critico', '/sitemap.xml', `status ${sm.status}`);
  else {
    urls = urlsDoSitemap(sm.corpo);
    if (!urls.length) p('critico', '/sitemap.xml', 'sem URLs');
    if (urls.length > MAX_URLS) { p('aviso', '/sitemap.xml', `${urls.length} URLs; auditadas só ${MAX_URLS}`); urls = urls.slice(0, MAX_URLS); }
  }

  const titulos = new Map(), descricoes = new Map(), links = new Set();
  for (const url of urls) {
    await dormir(pausa);
    const r = await buscar(url, { fetch: f });
    const onde = url.replace(origem, '') || '/';
    if (r.status !== 200) { p('critico', onde, `no sitemap, mas responde ${r.status}${r.local ? ` → ${r.local}` : ''}`); continue; }
    const pg = lerPagina(r.corpo);
    paginas.push({ url, ...pg });
    if (pg.canonical !== url) p('critico', onde, `canonical "${pg.canonical}" diferente da URL do sitemap`);
    if (/noindex/i.test(pg.robots) || /noindex/i.test(r.robots)) p('critico', onde, 'no sitemap, mas com noindex');
    if (!pg.titulo) p('critico', onde, 'sem <title>');
    else if (pg.titulo.length > 70) p('aviso', onde, `título com ${pg.titulo.length} caracteres`);
    if (!pg.descricao) p('aviso', onde, 'sem meta description');
    else if (pg.descricao.length < 70 || pg.descricao.length > 170) p('aviso', onde, `descrição com ${pg.descricao.length} caracteres`);
    if (pg.h1 !== 1) p('aviso', onde, `${pg.h1} elementos h1`);
    if (!pg.ogImagem) p('aviso', onde, 'sem og:image');
    for (const j of pg.jsonLd) { try { JSON.parse(j); } catch { p('critico', onde, 'JSON-LD inválido'); } }
    if (pg.titulo) titulos.set(pg.titulo, [...(titulos.get(pg.titulo) || []), onde]);
    if (pg.descricao) descricoes.set(pg.descricao, [...(descricoes.get(pg.descricao) || []), onde]);
    for (const l of pg.links) if (l.startsWith('/') && !l.startsWith('//')) links.add(l.split('?')[0]);
  }
  for (const [t, onde] of titulos) if (onde.length > 1) p('aviso', onde.join(', '), `título repetido: ${t}`);
  for (const [, onde] of descricoes) if (onde.length > 1) p('aviso', onde.join(', '), 'descrição repetida');

  // Links internos: quebrado é crítico; redirecionamento é aviso (o link deveria apontar para o destino final).
  for (const l of links) {
    await dormir(pausa);
    const r = await buscar(`${origem}${l}`, { fetch: f, metodo: 'HEAD' });
    if (r.status >= 400 || r.status === 0) p('critico', l, `link interno quebrado (${r.status})`);
    else if (r.status >= 300) p('aviso', l, `link interno passa por redirecionamento ${r.status} → ${r.local}`);
  }

  // Variantes que DEVEM redirecionar uma vez, com 301, para a URL canônica.
  const variantes = [
    ['http://adremai.com/', `${origem}/`],
    ['https://www.adremai.com/', `${origem}/`],
    [`${origem}/index.html`, `${origem}/`],
    [`${origem}/inscricao.html`, `${origem}/inscricao`],
  ];
  const redirecionamentos = [];
  for (const [de, para] of variantes) {
    await dormir(pausa);
    const r = await buscar(de, { fetch: f, metodo: 'HEAD' });
    const destino = r.local ? new URL(r.local, de).toString() : null;
    redirecionamentos.push({ de, status: r.status, destino });
    if (r.status !== 301) p('aviso', de, `redireciona com ${r.status} (esperado 301)`);
    if (destino !== para) p('aviso', de, `destino ${destino} (esperado ${para}, em um salto só)`);
  }

  const nf = await buscar(`${origem}/esta-pagina-nao-existe-${Date.now()}`, { fetch: f });
  if (nf.status !== 404) p('critico', '/404', `URL inexistente responde ${nf.status} (soft 404)`);

  return { quando: new Date().toISOString(), urls: urls.length, paginas, redirecionamentos, problemas };
}

// ---------- PageSpeed Insights (opcional) ----------

export async function pagespeed(url, { chave = process.env.PAGESPEED_API_KEY, fetch: f = fetch } = {}) {
  const q = new URLSearchParams({ url, strategy: 'mobile', category: 'performance' });
  if (chave) q.set('key', chave);
  try {
    const r = await f(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(90000) });
    if (!r.ok) return { erro: `PageSpeed ${r.status}` };
    const d = await r.json();
    const campo = d.loadingExperience?.metrics || {};
    const lab = d.lighthouseResult?.audits || {};
    return {
      url,
      nota: Math.round((d.lighthouseResult?.categories?.performance?.score ?? 0) * 100),
      campo: { // dados reais do Chrome (CrUX), quando há tráfego suficiente
        lcp_ms: campo.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? null,
        inp_ms: campo.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
        cls: campo.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile != null ? campo.CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile / 100 : null,
      },
      laboratorio: { lcp_ms: Math.round(lab['largest-contentful-paint']?.numericValue ?? 0), cls: Number((lab['cumulative-layout-shift']?.numericValue ?? 0).toFixed(3)), tbt_ms: Math.round(lab['total-blocking-time']?.numericValue ?? 0) },
    };
  } catch (e) {
    return { erro: `PageSpeed indisponível (${e?.name || e})` };
  }
}

// ---------- Search Console (opcional, só leitura) ----------

// GSC_CREDENCIAIS_ARQUIVO: caminho do JSON fora do repositório (ex.: ~/.config/adremai/gsc.json). Preferido no local.
export function lerCredenciais(valor = process.env.GSC_CREDENCIAIS, arquivo = process.env.GSC_CREDENCIAIS_ARQUIVO) {
  if (!valor && arquivo) {
    const caminho = resolve(arquivo.replace(/^~(?=\/)/, homedir()));
    const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    if (caminho === repo || caminho.startsWith(repo + sep)) throw new Error('GSC_CREDENCIAIS_ARQUIVO não pode ficar dentro do repositório');
    valor = readFileSync(caminho, 'utf8');
  }
  if (!valor) return null;
  const texto = valor.trim().startsWith('{') ? valor : Buffer.from(valor, 'base64').toString('utf8');
  const c = JSON.parse(texto);
  if (!c.client_email || !c.private_key) throw new Error('GSC_CREDENCIAIS sem client_email ou private_key');
  return c;
}

export async function tokenGoogle(cred, f = fetch, scope = 'https://www.googleapis.com/auth/webmasters.readonly') {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const agora = Math.floor(Date.now() / 1000);
  const corpo = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: cred.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: agora, exp: agora + 3600 })}`;
  const assinatura = createSign('RSA-SHA256').update(corpo).sign(cred.private_key).toString('base64url');
  const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${corpo}.${assinatura}` }) });
  if (!r.ok) throw new Error(`token do Google recusado (${r.status})`);
  return (await r.json()).access_token;
}

const dataIso = (d) => d.toISOString().slice(0, 10);
export function janelas(dias, hoje = new Date()) {
  // O Search Console tem ~3 dias de atraso: a janela termina 3 dias antes de hoje.
  const fim = new Date(hoje); fim.setUTCDate(fim.getUTCDate() - 3);
  const ini = new Date(fim); ini.setUTCDate(ini.getUTCDate() - (dias - 1));
  const fimAnt = new Date(ini); fimAnt.setUTCDate(fimAnt.getUTCDate() - 1);
  const iniAnt = new Date(fimAnt); iniAnt.setUTCDate(iniAnt.getUTCDate() - (dias - 1));
  return { atual: [dataIso(ini), dataIso(fim)], anterior: [dataIso(iniAnt), dataIso(fimAnt)] };
}

export function resumir(linhas) {
  const t = { cliques: 0, impressoes: 0, posicaoPonderada: 0 };
  for (const l of linhas) { t.cliques += l.clicks; t.impressoes += l.impressions; t.posicaoPonderada += l.position * l.impressions; }
  return { cliques: t.cliques, impressoes: t.impressoes, ctr: t.impressoes ? t.cliques / t.impressoes : 0, posicao: t.impressoes ? t.posicaoPonderada / t.impressoes : null };
}

export async function searchConsole({ dias = 7, cred = lerCredenciais(), propriedade = process.env.GSC_PROPRIEDADE || 'sc-domain:adremai.com', fetch: f = fetch } = {}) {
  if (!cred) return { indisponivel: 'GSC_CREDENCIAIS não configurada' };
  const token = await tokenGoogle(cred, f);
  const base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(propriedade)}/searchAnalytics/query`;
  const consultar = async (corpo) => {
    await dormir(PAUSA_MS);
    const r = await f(base, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error(`Search Console ${r.status}`);
    return (await r.json()).rows || [];
  };
  const { atual, anterior } = janelas(dias);
  const porConsulta = (j) => consultar({ startDate: j[0], endDate: j[1], dimensions: ['query'], rowLimit: 1000, dataState: 'final' });
  const [qAtual, qAnterior, paginas, paginasAnt, paginaConsulta] = [await porConsulta(atual), await porConsulta(anterior),
    await consultar({ startDate: atual[0], endDate: atual[1], dimensions: ['page'], rowLimit: 100 }),
    await consultar({ startDate: anterior[0], endDate: anterior[1], dimensions: ['page'], rowLimit: 100 }),
    await consultar({ startDate: atual[0], endDate: atual[1], dimensions: ['page', 'query'], rowLimit: 1000 })];
  const caminho = (u) => u.replace(ORIGEM, '') || '/';
  const consultasPorPagina = {};
  for (const r of paginaConsulta.sort((a, b) => b.impressions - a.impressions)) {
    const c = caminho(r.keys[0]);
    const lista = (consultasPorPagina[c] ||= []);
    if (lista.length < 5) lista.push({ consulta: r.keys[1], impressoes: r.impressions, cliques: r.clicks, posicao: r.position });
  }
  let ia = null; // recursos de IA (AI Overviews, AI Mode): cliques e impressões, sem posição nem consulta
  try {
    const linhas = await consultar({ startDate: atual[0], endDate: atual[1], scope: 'generativeAi' });
    ia = { ...resumir(linhas.map((l) => ({ ...l, position: 0 }))), posicao: null }; // o Google não informa posição nesse recorte
  } catch { ia = null; }
  const separar = (rows) => ({ marca: resumir(rows.filter((r) => MARCA.test(r.keys[0]))), semMarca: resumir(rows.filter((r) => !MARCA.test(r.keys[0]))) });
  const anteriores = new Map(qAnterior.map((r) => [r.keys[0], r]));
  // Oportunidades: consultas sem a marca, com impressões, na posição 5–20 (páginas que podem subir com melhoria).
  const oportunidades = qAtual.filter((r) => !MARCA.test(r.keys[0]) && r.impressions >= 10 && r.position >= 5 && r.position <= 20)
    .sort((a, b) => b.impressions - a.impressions).slice(0, 15).map((r) => ({ consulta: r.keys[0], impressoes: r.impressions, posicao: r.position }));
  const novas = qAtual.filter((r) => !anteriores.has(r.keys[0]) && !MARCA.test(r.keys[0])).sort((a, b) => b.impressions - a.impressions).slice(0, 15)
    .map((r) => ({ consulta: r.keys[0], impressoes: r.impressions }));
  return {
    janela: atual, anterior, total: resumir(qAtual), totalAnterior: resumir(qAnterior), ...separar(qAtual), ia,
    topConsultas: qAtual.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions).slice(0, 20).map((r) => ({ consulta: r.keys[0], cliques: r.clicks, impressoes: r.impressions, posicao: r.position })),
    topPaginas: paginas.slice(0, 50).map((r) => ({ pagina: caminho(r.keys[0]), cliques: r.clicks, impressoes: r.impressions, posicao: r.position })),
    paginasAnterior: paginasAnt.slice(0, 50).map((r) => ({ pagina: caminho(r.keys[0]), cliques: r.clicks, impressoes: r.impressions, posicao: r.position })),
    consultasPorPagina,
    oportunidades, novas,
  };
}

// Queda relevante: menos 30% de cliques ou impressões, com base mínima para não alarmar por ruído.
export function quedas(gsc) {
  const out = [];
  if (!gsc?.total || !gsc?.totalAnterior) return out;
  for (const [k, rotulo, minimo] of [['impressoes', 'impressões', 100], ['cliques', 'cliques', 20]]) {
    const a = gsc.total[k], b = gsc.totalAnterior[k];
    if (b >= minimo && a < b * 0.7) out.push(`${rotulo} caíram ${Math.round((1 - a / b) * 100)}% (${b} → ${a})`);
  }
  return out;
}


// ---------- recomendações (regras, sem IA) ----------
// CTR esperado por posição: referência conservadora e aproximada (heurística de mercado, não dado do Adremai).
// Serve só para apontar páginas cujo título/descrição pode estar perdendo cliques; o fundador decide.
export function ctrEsperado(posicao) {
  if (posicao == null) return null;
  if (posicao < 1.5) return 0.25; if (posicao < 2.5) return 0.13; if (posicao < 3.5) return 0.09;
  if (posicao < 4.5) return 0.06; if (posicao < 5.5) return 0.045; if (posicao < 10.5) return 0.025; return 0.01;
}

// Amostra mínima para recomendar mudança: abaixo disso, a variação é ruído e mexer na página atrapalha a medição.
export const MINIMOS = { impressoesPagina: 100, impressoesConsulta: 30, quedaBase: 100 };

const slugDe = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/**
 * Regras determinísticas (sem IA). Cada recomendação tem `chave` estável (não duplica no histórico) e `tipo`.
 * @param {{ auditoria?: any, gsc?: any, psi?: any[], artigos?: { caminho: string, titulo?: string, publicadoEm: string }[], hoje?: Date }} p
 */
export function recomendar({ auditoria, gsc, psi, artigos = [], hoje = new Date() }) {
  const r = [];
  const add = (prioridade, tipo, chave, acao, porque, onde = '') => { if (!r.some((x) => x.chave === chave)) r.push({ prioridade, tipo, chave, acao, porque, onde }); };
  for (const x of auditoria?.problemas || []) if (x.nivel === 'critico') add(1, 'tecnico', `tecnico:${x.onde}:${x.oque}`.slice(0, 300), 'Corrigir antes de qualquer conteúdo', x.oque, x.onde);
  for (const p of psi || []) if (!p.erro && p.nota != null && p.nota < 70) add(2, 'desempenho', `psi:${p.url}`, 'Investigar desempenho', `nota ${p.nota} no celular (LCP ${p.laboratorio?.lcp_ms} ms)`, p.url);

  // Conteúdo, a partir das páginas públicas (não depende do Search Console).
  const arts = (auditoria?.paginas || []).filter((p) => p.artigo).map((p) => ({ caminho: new URL(p.url).pathname, ...p.artigo }));
  let links = 0;
  // Cada termo tem um dono: o artigo que o traz mais acima nas palavras-chave (empate = termo ambíguo, ignorado).
  const dono = new Map();
  for (const a of arts) a.palavras.forEach((t, i) => {
    if (t.length < 10 || !t.includes(' ')) return;
    const atual = dono.get(t);
    if (!atual || i < atual.i) dono.set(t, { caminho: a.caminho, i, empate: false });
    else if (i === atual.i && atual.caminho !== a.caminho) atual.empate = true;
  });
  for (const [termo, d] of dono) {
    if (links >= 6 || d.empate) continue;
    for (const origem of arts) {
      if (links >= 6 || origem.caminho === d.caminho || origem.linksTexto.includes(d.caminho) || !origem.texto.includes(termo)) continue;
      add(4, 'link_interno', `link:${origem.caminho}->${d.caminho}`, 'Adicionar link interno',
        `${origem.caminho} cita "${termo}" sem ligar para ${d.caminho}, o artigo sobre o tema; usar o trecho como âncora`, origem.caminho);
      links++;
    }
  }
  const ano = hoje.getUTCFullYear(), mes = hoje.getUTCMonth() + 1;
  for (const a of arts) {
    const anos = [...a.titulo.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
    for (const y of anos) {
      if (y < ano) add(2, 'atualizacao', `ano:${a.caminho}:${y}`, 'Atualizar texto com ano vencido', `o título fala de ${y}; atualizar valores e título para ${ano}`, a.caminho);
      else if (y === ano && mes >= 11) add(4, 'atualizacao', `ano:${a.caminho}:${y + 1}`, 'Preparar a versão do ano que vem', `o título fala de ${y}; em janeiro os valores mudam`, a.caminho);
    }
    const ref = a.modificado || a.publicado;
    if (ref && (hoje.getTime() - new Date(ref).getTime()) / 86400000 > 180)
      add(4, 'atualizacao', `revisao:${a.caminho}:${String(ref).slice(0, 7)}`, 'Revisar fontes e números', 'sem atualização há mais de 6 meses', a.caminho);
  }

  if (gsc && !gsc.indisponivel && !gsc.erro) {
    for (const q of quedas(gsc)) add(2, 'queda', `queda:${gsc.janela?.[1]}`, 'Entender a queda antes de mexer em conteúdo', `${q}; conferir cobertura no Search Console e mudanças recentes`, 'site');
    const antes = new Map((gsc.paginasAnterior || []).map((p) => [p.pagina, p]));
    for (const pg of gsc.topPaginas || []) {
      const esperado = ctrEsperado(pg.posicao); const ctr = pg.impressoes ? pg.cliques / pg.impressoes : 0;
      const principal = (gsc.consultasPorPagina?.[pg.pagina] || [])[0];
      if (pg.impressoes >= MINIMOS.impressoesPagina && esperado && ctr < esperado * 0.5) {
        const dica = principal ? `; consulta principal "${principal.consulta}" (${principal.impressoes} impressões): o título deve responder a ela` : '';
        add(3, 'titulo', `titulo:${pg.pagina}`, 'Reescrever título e descrição', `CTR ${pct(ctr)} na posição ${pos(pg.posicao)}, abaixo da metade do esperado (~${pct(esperado)})${dica}`, pg.pagina);
      }
      const a = antes.get(pg.pagina);
      if (a && a.impressoes >= MINIMOS.quedaBase && pg.impressoes < a.impressoes * 0.7)
        add(3, 'queda_pagina', `queda:${pg.pagina}:${gsc.janela?.[1]}`, 'Investigar queda da página', `impressões caíram de ${a.impressoes} para ${pg.impressoes}; conferir indexação e se outra página passou a competir pela mesma consulta`, pg.pagina);
    }
    for (const o of (gsc.oportunidades || []).filter((x) => x.impressoes >= MINIMOS.impressoesConsulta).slice(0, 5))
      add(4, 'crescimento', `crescer:${o.consulta}`, 'Fortalecer a página que já aparece', `"${o.consulta}" com ${o.impressoes} impressões na posição ${pos(o.posicao)}: responder a pergunta no primeiro parágrafo, completar o que falta e ligar de 2 ou 3 artigos relacionados`, o.consulta);
    for (const n of (gsc.novas || []).filter((x) => x.impressoes >= MINIMOS.impressoesConsulta).slice(0, 3))
      add(5, 'pauta', `pauta:${slugDe(n.consulta)}`, 'Avaliar pauta nova', `"${n.consulta}" apareceu com ${n.impressoes} impressões sem página pensada para ela`, n.consulta);
    const vistas = new Set((gsc.topPaginas || []).map((p) => p.pagina));
    for (const a of artigos) {
      const dias = (hoje.getTime() - new Date(a.publicadoEm).getTime()) / 86400000;
      if (dias >= 28 && !vistas.has(a.caminho)) add(3, 'indexacao', `indexacao:${a.caminho}`, 'Verificar indexação', `publicado há ${Math.floor(dias)} dias e sem impressões: inspecionar a URL no Search Console e reforçar links internos`, a.caminho);
    }
  }
  return r.sort((a, b) => a.prioridade - b.prioridade).slice(0, 15);
}

/** Consultas novas com volume suficiente viram sugestões de pauta, com a justificativa tirada dos dados. */
export function pautasDasConsultas(gsc) {
  if (!gsc || gsc.indisponivel || gsc.erro) return [];
  return (gsc.novas || []).filter((x) => x.impressoes >= MINIMOS.impressoesConsulta).slice(0, 5).map((n) => ({
    slug: slugDe(n.consulta), titulo: n.consulta.charAt(0).toUpperCase() + n.consulta.slice(1), palavra_chave: n.consulta,
    publico: 'A definir na aprovação: quem pesquisa isso e em que momento da empresa está.',
    justificativa: `A consulta "${n.consulta}" teve ${n.impressoes} impressões na janela ${gsc.janela?.join(' a ')} sem página do Adremai pensada para ela. É demanda real, medida, e não suposição.`,
    beneficio: 'Captar quem já procura o tema e ligar para os artigos e a página do Adremai mais próximos.',
    categoria: '', origem: 'monitor', dados: { impressoes: n.impressoes, janela: gsc.janela },
  }));
}

// ---------- conversões (métricas próprias do D1, só se configuradas) ----------
// Lê os totais agregados de metricas_diarias pela API HTTP do D1. Token com permissão só de leitura do D1
// (CLOUDFLARE_D1_TOKEN), conta e banco por variável. Sem as três, devolve null (métricas ainda desligadas: R35).
export async function metricasD1({ dias = 7, env = process.env, fetch: f = fetch } = {}) {
  const { CLOUDFLARE_ACCOUNT_ID: conta, CLOUDFLARE_D1_ID: banco, CLOUDFLARE_D1_TOKEN: token } = env;
  if (!conta || !banco || !token) return null;
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  const r = await f(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(conta)}/d1/database/${encodeURIComponent(banco)}/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql: 'SELECT dia, evento, caminho, canal, total FROM metricas_diarias WHERE dia >= ?1 ORDER BY dia', params: [desde] }),
  });
  if (!r.ok) throw new Error(`D1 ${r.status}`);
  return (await r.json()).result?.[0]?.results ?? [];
}

// ---------- relatório ----------

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const pos = (x) => (x == null ? 'sem dado' : x.toFixed(1));
/** @param {{ periodo: string, auditoria: any, gsc: any, psi: any[], artigos?: { caminho: string, titulo?: string, publicadoEm: string }[] }} p */
export function relatorio({ periodo, auditoria, gsc, psi, artigos = [] }) {
  const L = [];
  const criticos = auditoria.problemas.filter((x) => x.nivel === 'critico');
  const avisos = auditoria.problemas.filter((x) => x.nivel === 'aviso');
  L.push(`# Relatório ${periodo} de SEO · ${auditoria.quando.slice(0, 10)}`, '');
  L.push('Gerado por `npm run seo:monitor`. Só leitura: nada foi alterado no site.', '');
  L.push('## Saúde técnica', '', `- URLs no sitemap: ${auditoria.urls}`, `- Problemas críticos: ${criticos.length}`, `- Avisos: ${avisos.length}`, '');
  if (auditoria.problemas.length) {
    L.push('| Nível | Onde | O quê |', '|---|---|---|');
    for (const x of [...criticos, ...avisos]) L.push(`| ${x.nivel} | ${x.onde} | ${x.oque.replace(/\|/g, '/')} |`);
    L.push('');
  }
  L.push('### Redirecionamentos', '', '| De | Status | Para |', '|---|---|---|');
  for (const r of auditoria.redirecionamentos) L.push(`| ${r.de} | ${r.status} | ${r.destino ?? '-'} |`);
  L.push('');
  L.push('## Desempenho (PageSpeed, celular)', '');
  if (!psi?.length) L.push('Não consultado.', '');
  for (const r of psi || []) {
    if (r.erro) { L.push(`- ${r.erro}`); continue; }
    L.push(`- ${r.url}: nota ${r.nota}. Laboratório: LCP ${r.laboratorio.lcp_ms} ms, CLS ${r.laboratorio.cls}, TBT ${r.laboratorio.tbt_ms} ms. Campo (CrUX): ${r.campo.lcp_ms == null ? 'sem tráfego suficiente' : `LCP ${r.campo.lcp_ms} ms, INP ${r.campo.inp_ms} ms, CLS ${r.campo.cls}`}.`);
  }
  L.push('', '## Busca orgânica (Search Console)', '');
  if (!gsc || gsc.indisponivel || gsc.erro) L.push(`Sem dados: ${gsc?.indisponivel || gsc?.erro || 'não consultado'}. Ver docs/seo/analytics.md.`, '');
  else {
    L.push(`Janela ${gsc.janela.join(' a ')} contra ${gsc.anterior.join(' a ')}.`, '');
    L.push('| Recorte | Cliques | Impressões | CTR | Posição média |', '|---|---|---|---|---|');
    for (const [n, t] of [['Total', gsc.total], ['Período anterior', gsc.totalAnterior], ['Com a marca', gsc.marca], ['Sem a marca', gsc.semMarca]]) L.push(`| ${n} | ${t.cliques} | ${t.impressoes} | ${pct(t.ctr)} | ${pos(t.posicao)} |`);
    if (gsc.ia) L.push(`| Recursos de IA do Google | ${gsc.ia.cliques} | ${gsc.ia.impressoes} | ${pct(gsc.ia.ctr)} | não informada |`);
    L.push('');
    const q = quedas(gsc);
    if (q.length) L.push('**Queda relevante:** ' + q.join('; ') + '.', '');
    L.push('### Consultas principais', '', '| Consulta | Cliques | Impressões | Posição |', '|---|---|---|---|');
    for (const r of gsc.topConsultas) L.push(`| ${r.consulta} | ${r.cliques} | ${r.impressoes} | ${pos(r.posicao)} |`);
    L.push('', '### Páginas', '', '| Página | Cliques | Impressões | Posição |', '|---|---|---|---|');
    for (const r of gsc.topPaginas) L.push(`| ${r.pagina} | ${r.cliques} | ${r.impressoes} | ${pos(r.posicao)} |`);
    L.push('', '### Oportunidades (sem a marca, posição 5 a 20)', '');
    L.push(gsc.oportunidades.length ? gsc.oportunidades.map((o) => `- "${o.consulta}": ${o.impressoes} impressões, posição ${pos(o.posicao)}. Revisar a página que aparece e o título.`).join('\n') : 'Nenhuma ainda.');
    L.push('', '### Consultas novas (sem a marca)', '');
    L.push(gsc.novas.length ? gsc.novas.map((o) => `- "${o.consulta}": ${o.impressoes} impressões. Candidata a pauta se não houver página que responda bem.`).join('\n') : 'Nenhuma.');
    L.push('');
  }
  L.push('## O que fazer esta semana', '');
  const recs = recomendar({ auditoria, gsc, psi, artigos });
  if (!recs.length) L.push('Nada urgente nos dados. Seguir o calendário editorial (docs/seo/calendario-editorial.md).');
  else recs.forEach((x, i) => L.push(`${i + 1}. **${x.acao}**${x.onde ? ` (${x.onde})` : ''}: ${x.porque}.`));
  L.push('', 'Toda mudança em página pública passa por revisão do fundador.');
  return `${L.join('\n')}\n`;
}

export async function executar({ periodo = 'semanal', salvar = false, fetch: f = fetch } = {}) {
  const auditoria = await auditar({ fetch: f });
  const psi = [];
  for (const u of [`${ORIGEM}/`]) psi.push(await pagespeed(u, { fetch: f }));
  let gsc;
  try { gsc = await searchConsole({ dias: periodo === 'mensal' ? 28 : 7, fetch: f }); } catch (e) { gsc = { erro: String(e?.message || e).slice(0, 200) }; }
  // Artigos publicados lidos do próprio site (BlogPosting): funciona igual no Mac e no worker, sem os arquivos do repositório.
  const artigos = auditoria.paginas.filter((p) => p.artigo?.publicado)
    .map((p) => ({ caminho: new URL(p.url).pathname, titulo: p.artigo.titulo, publicadoEm: p.artigo.publicado }));
  const texto = relatorio({ periodo, auditoria, gsc, psi, artigos });
  let arquivo = null;
  if (salvar) {
    const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    arquivo = join(raiz, 'docs', 'seo', 'relatorios', `${auditoria.quando.slice(0, 10)}-${periodo}.md`);
    mkdirSync(dirname(arquivo), { recursive: true });
    writeFileSync(arquivo, texto);
  }
  const conversoes = await metricasD1({ dias: periodo === 'mensal' ? 28 : 7, fetch: f }).catch(() => null);
  const dados = { auditoria: { urls: auditoria.urls, problemas: auditoria.problemas, redirecionamentos: auditoria.redirecionamentos }, gsc, psi,
    recomendacoes: recomendar({ auditoria, gsc, psi, artigos }), conversoes };
  return { texto, arquivo, dados, pautas: pautasDasConsultas(gsc), criticos: auditoria.problemas.filter((x) => x.nivel === 'critico').length, avisos: auditoria.problemas.filter((x) => x.nivel === 'aviso').length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const periodo = args.includes('--periodo') ? args[args.indexOf('--periodo') + 1] : 'semanal';
  const r = await executar({ periodo: periodo === 'mensal' ? 'mensal' : 'semanal', salvar: args.includes('--salvar') });
  console.log(r.texto);
  if (r.arquivo) console.log(`salvo em ${r.arquivo}`);
  process.exit(r.criticos ? 1 : 0);
}
