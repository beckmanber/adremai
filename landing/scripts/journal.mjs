#!/usr/bin/env node
// Gerador do Adremai Journal e das páginas institucionais em Markdown (sem dependências).
//
//   node scripts/journal.mjs              publica: escreve em dist/ só o que está "publicado" e regera sitemap e RSS
//   node scripts/journal.mjs --previa     prévia: escreve em .previa/ TUDO (rascunhos com faixa e noindex)
//   node scripts/journal.mjs --previa --servir [porta]   prévia + servidor local com URLs limpas
//   node scripts/journal.mjs --verificar  só valida (falha se algo publicado não passar)
//
// Fluxo editorial: rascunho → revisao → publicado. Publicar exige revisor cadastrado em config.json
// (`revisores`) e datas. Nada é publicado no ar sem deploy, e deploy exige autorização do fundador.

import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ESTADOS = ['rascunho', 'revisao', 'publicado'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// Regras da marca que valem para todo texto público (CLAUDE.md, D30 e D39).
const PROIBIDOS = [
  [/\ba Adremai\b/i, 'use "o Adremai"'],
  [/\bda Adremai\b/i, 'use "do Adremai"'],
  [/\bna Adremai\b/i, 'use "no Adremai"'],
  [/\bsua cofundadora\b/i, 'use "seu cofundador"'],
  [/marcax/i, 'não citar a marcax'],
  [/\bNight Shift\b/i, 'use "Turno da noite"'],
  [/\bdez agentes\b/i, 'sem "dez agentes" no marketing'],
];

// ---------- utilidades ----------

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const slugify = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const DATA = /^\d{4}-\d{2}-\d{2}$/;
export function dataPorExtenso(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${a}`;
}
// Meio-dia de Brasília: data inequívoca para o Google (pede fuso no datePublished).
const isoComFuso = (d) => `${d}T12:00:00-03:00`;
const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// ---------- front matter ----------

// Subconjunto de YAML: `chave: valor` por linha; listas em JSON (["a", "b"]). Valor entre aspas é texto literal.
export function lerFrontMatter(texto, arquivo = '') {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(texto.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`${arquivo}: falta o cabeçalho entre ---`);
  const dados = {};
  for (const linha of m[1].split('\n')) {
    if (!linha.trim() || linha.trim().startsWith('#')) continue;
    const i = linha.indexOf(':');
    if (i < 1) throw new Error(`${arquivo}: linha inválida no cabeçalho: ${linha}`);
    const chave = linha.slice(0, i).trim();
    let valor = linha.slice(i + 1).trim();
    if (valor.startsWith('[')) valor = JSON.parse(valor);
    else if (/^".*"$/.test(valor)) valor = JSON.parse(valor);
    dados[chave] = valor;
  }
  return { dados, corpo: texto.replace(/\r\n/g, '\n').slice(m[0].length) };
}

// ---------- Markdown ----------

const URL_OK = /^(https:\/\/|http:\/\/|\/(?!\/)|#|mailto:)/;

/** @param {string} texto @param {string[]} [erros] */
export function inline(texto, erros = []) {
  const guardados = [];
  const guarda = (html) => `\u0000${guardados.push(html) - 1}\u0000`;
  let s = String(texto).replace(/`([^`]+)`/g, (_, c) => guarda(`<code>${esc(c)}</code>`));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, rotulo, url) => {
    if (!URL_OK.test(url)) { erros.push(`link com endereço não permitido: ${url}`); return guarda(esc(rotulo)); }
    const externo = /^https?:\/\//.test(url) && !url.startsWith('https://adremai.com');
    return guarda(`<a href="${esc(url)}"${externo ? ' rel="noopener"' : ''}>${inlineSimples(rotulo)}</a>`);
  });
  s = inlineSimples(s);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => guardados[Number(i)]);
}
function inlineSimples(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, '$1<em>$2</em>')
;
}

// Blocos: ## e ###, parágrafo, listas (- e 1.), citação (>), tabela (|), linha (---) e nota (:::nota Título ... :::).
/** @param {string} fonte @param {{ erros?: string[] }} [opcoes] */
export function markdown(fonte, { erros = [] } = {}) {
  const linhas = fonte.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  const titulos = [];
  const ids = new Set();
  let i = 0;
  const idUnico = (t) => { let base = slugify(t) || 'secao', id = base, n = 2; while (ids.has(id)) id = `${base}-${n++}`; ids.add(id); return id; };
  const fimDeBloco = (l) => l === undefined || !l.trim() || /^(#{1,6} |> ?|[-*] |\d+\. |\||---\s*$|:::)/.test(l);

  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,6}) (.+)$/.exec(l))) {
      const nivel = m[1].length;
      if (nivel === 1 || nivel > 3) erros.push(`título de nível ${nivel} não permitido no corpo ("${m[2]}"): use ## ou ###`);
      const n = Math.min(Math.max(nivel, 2), 3);
      const id = idUnico(m[2]);
      if (n === 2) titulos.push({ id, texto: m[2].replace(/[*`]/g, '') });
      html.push(`<h${n} id="${id}">${inline(m[2], erros)}</h${n}>`);
      i++; continue;
    }
    if (/^---\s*$/.test(l)) { html.push('<hr>'); i++; continue; }
    if ((m = /^:::nota\s*(.*)$/.exec(l))) {
      const dentro = [];
      i++;
      while (i < linhas.length && !/^:::\s*$/.test(linhas[i])) dentro.push(linhas[i++]);
      if (i >= linhas.length) erros.push('nota sem ::: de fechamento');
      i++;
      const titulo = m[1] ? `<p class="nota-titulo">${inline(m[1], erros)}</p>` : '';
      html.push(`<aside class="nota">${titulo}${markdown(dentro.join('\n'), { erros }).html}</aside>`);
      continue;
    }
    if (/^> ?/.test(l)) {
      const dentro = [];
      while (i < linhas.length && /^> ?/.test(linhas[i])) dentro.push(linhas[i++].replace(/^> ?/, ''));
      html.push(`<blockquote>${markdown(dentro.join('\n'), { erros }).html}</blockquote>`);
      continue;
    }
    if (/^([-*]|\d+\.) /.test(l)) {
      const ordenada = /^\d+\. /.test(l);
      const marca = ordenada ? /^\d+\. / : /^[-*] /;
      const itens = [];
      while (i < linhas.length && (marca.test(linhas[i]) || (/^\s{2,}\S/.test(linhas[i]) && itens.length))) {
        if (marca.test(linhas[i])) itens.push(linhas[i].replace(marca, ''));
        else itens[itens.length - 1] += ` ${linhas[i].trim()}`;
        i++;
      }
      const tag = ordenada ? 'ol' : 'ul';
      html.push(`<${tag}>${itens.map((t) => `<li>${inline(t, erros)}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^\|/.test(l)) {
      const bruto = [];
      while (i < linhas.length && /^\|/.test(linhas[i])) bruto.push(linhas[i++]);
      const celulas = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (bruto.length < 2 || !/^\|[\s:|-]+\|?$/.test(bruto[1].trim())) { erros.push('tabela sem linha separadora'); continue; }
      const cab = celulas(bruto[0]);
      const corpo = bruto.slice(2).map(celulas);
      html.push(`<div class="tabela"><table><thead><tr>${cab.map((c) => `<th scope="col">${inline(c, erros)}</th>`).join('')}</tr></thead><tbody>${
        corpo.map((r) => `<tr>${r.map((c, k) => (k === 0 ? `<th scope="row">${inline(c, erros)}</th>` : `<td>${inline(c, erros)}</td>`)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    const par = [];
    while (i < linhas.length && !(par.length && fimDeBloco(linhas[i])) && linhas[i].trim()) par.push(linhas[i++].trim());
    html.push(`<p>${inline(par.join(' '), erros)}</p>`);
  }
  return { html: html.join('\n'), titulos };
}

const palavras = (s) => (s.replace(/[#>*`|[\]()-]/g, ' ').match(/[\p{L}\p{N}]+/gu) || []).length;

// ---------- leitura e validação ----------

export function carregarConfig(raiz = RAIZ) {
  return JSON.parse(readFileSync(join(raiz, 'journal', 'config.json'), 'utf8'));
}

export function carregarArtigos(raiz = RAIZ, config = carregarConfig(raiz)) {
  const pasta = join(raiz, 'journal', 'artigos');
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const { dados, corpo } = lerFrontMatter(readFileSync(join(pasta, f), 'utf8'), f);
    const erros = [];
    const { html, titulos } = markdown(corpo, { erros });
    return { arquivo: f, slug: dados.slug || f.replace(/\.md$/, ''), ...dados, corpo, html, titulos, palavras: palavras(corpo), errosMarkdown: erros };
  });
}

// Devolve { erros, avisos }. Erro em artigo publicado impede a publicação; em rascunho vira aviso.
export function validar(artigos, config) {
  const erros = [], avisos = [];
  const cats = new Set(config.categorias.map((c) => c.slug));
  const autores = new Set(config.autores.map((a) => a.slug));
  const revisores = new Set((config.revisores || []).map((r) => r.slug));
  const slugs = new Map();
  const publicados = new Set(artigos.filter((a) => a.estado === 'publicado').map((a) => a.slug));
  for (const a of artigos) {
    const prob = [];
    const nome = a.arquivo;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug)) prob.push(`slug inválido: ${a.slug}`);
    if (slugs.has(a.slug)) prob.push(`slug repetido com ${slugs.get(a.slug)}`);
    slugs.set(a.slug, nome);
    if (!ESTADOS.includes(a.estado)) prob.push(`estado deve ser ${ESTADOS.join(', ')}`);
    for (const campo of ['titulo', 'descricao', 'categoria', 'autor', 'palavra_chave', 'intencao']) if (!a[campo]) prob.push(`falta ${campo}`);
    if (a.categoria && !cats.has(a.categoria)) prob.push(`categoria desconhecida: ${a.categoria}`);
    if (a.autor && !autores.has(a.autor)) prob.push(`autor desconhecido: ${a.autor}`);
    const tituloSeo = a.titulo_seo || a.titulo || '';
    if (tituloSeo.length > 62) prob.push(`título para busca longo (${tituloSeo.length} > 62): use titulo_seo`);
    const d = a.descricao || '';
    if (d.length < 70 || d.length > 160) prob.push(`descrição com ${d.length} caracteres (70 a 160)`);
    for (const [re, dica] of PROIBIDOS) {
      if (re.test(a.corpo) || re.test(a.titulo || '') || re.test(d)) prob.push(`texto proibido (${re.source}): ${dica}`);
    }
    prob.push(...a.errosMarkdown);
    if (a.palavras < 600) prob.push(`texto curto (${a.palavras} palavras): artigo raso não entra no Journal`);
    for (const m of a.corpo.matchAll(/\]\(\/journal\/([a-z0-9-]+)\)/g)) {
      if (!slugs.has(m[1]) && !artigos.some((x) => x.slug === m[1])) prob.push(`link para artigo inexistente: /journal/${m[1]}`);
      else if (a.estado === 'publicado' && !publicados.has(m[1])) prob.push(`link para artigo ainda não publicado: /journal/${m[1]}`);
    }
    if (a.estado === 'publicado') {
      if (!DATA.test(a.publicado_em || '')) prob.push('publicado sem publicado_em (AAAA-MM-DD)');
      if (a.atualizado_em && !DATA.test(a.atualizado_em)) prob.push('atualizado_em inválido');
      if (a.atualizado_em && a.atualizado_em < a.publicado_em) prob.push('atualizado_em anterior a publicado_em');
      if (!a.revisado_por) prob.push('publicado sem revisado_por: todo artigo passa por revisão humana');
      else if (!revisores.has(a.revisado_por)) prob.push(`revisor não cadastrado em config.json: ${a.revisado_por}`);
      if (!/^## Fontes/m.test(a.corpo) && a.sem_fontes !== 'sim') prob.push('artigo sem seção "## Fontes" (use sem_fontes: sim só quando não houver fato externo)');
    }
    const alvo = a.estado === 'publicado' ? erros : avisos;
    for (const p of prob) alvo.push(`${nome}: ${p}`);
  }
  // Descrições e títulos repetidos confundem a busca.
  const vistos = new Map();
  for (const a of artigos) for (const v of [a.titulo, a.descricao]) {
    if (!v) continue;
    if (vistos.has(v)) avisos.push(`${a.arquivo}: repete título ou descrição de ${vistos.get(v)}`);
    vistos.set(v, a.arquivo);
  }
  return { erros, avisos };
}

// ---------- modelos de página ----------

function cabecalho({ origem }, { titulo, descricao, caminho, tipo = 'website', robots = 'index, follow, max-image-preview:large, max-snippet:-1', imagem, extras = '', ld = [] }) {
  const url = `${origem}${caminho}`;
  const img = imagem || `${origem}/og.png`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#121310">`
    + `<title>${esc(titulo)}</title><meta name="description" content="${esc(descricao)}"><meta name="robots" content="${robots}">`
    + `<link rel="canonical" href="${esc(url)}"><link rel="icon" href="/symbol.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/logo.png">`
    + `<link rel="alternate" type="application/rss+xml" title="Adremai Journal" href="${origem}/journal/feed.xml">`
    + `<meta property="og:type" content="${tipo}"><meta property="og:site_name" content="Adremai"><meta property="og:locale" content="pt_BR">`
    + `<meta property="og:url" content="${esc(url)}"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(descricao)}">`
    + `<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">`
    + `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@Adremaiofficial"><meta name="twitter:title" content="${esc(titulo)}"><meta name="twitter:description" content="${esc(descricao)}"><meta name="twitter:image" content="${esc(img)}">`
    + extras + ld.map(jsonLd).join('')
    + `<link rel="preload" href="/fonts/fraunces-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/journal.css"></head>`;
}

function topo(config, ativo) {
  const nav = config._nav || { journal: true, sobre: true };
  const item = (href, rotulo, chave) => `<a href="${href}"${ativo === chave ? ' aria-current="page"' : ''}>${rotulo}</a>`;
  return `<header class="j-top"><div class="j-top-in"><a class="j-brand" href="/" aria-label="Adremai, página inicial"><img src="/marca.png" alt="Adremai" width="118" height="29"></a>`
    + `<nav aria-label="Principal">${nav.journal ? item('/journal/', 'Journal', 'journal') : ''}${nav.sobre ? item('/sobre', 'Sobre', 'sobre') : ''}<a class="j-nav-cta" href="/inscricao">Entrar na lista</a></nav></div></header>`;
}

function rodape(config) {
  const nav = config._nav || { journal: true, sobre: true };
  return `<footer class="j-foot"><div class="j-foot-in"><div><img src="/marca.png" alt="Adremai" width="112" height="27" loading="lazy"><p>Seu cofundador de IA.</p></div>`
    + `<nav class="mono" aria-label="Rodapé"><a href="/">Início</a>${nav.journal ? '<a href="/journal/">Journal</a><a href="/journal/feed.xml">RSS</a>' : ''}${nav.sobre ? '<a href="/sobre">Sobre</a>' : ''}<a href="/privacidade">Privacidade</a>`
    + `<a href="https://x.com/Adremaiofficial" rel="noopener me">X</a><a href="https://www.instagram.com/adremai/" rel="noopener me">Instagram</a></nav></div></footer>`;
}

function migalhas(config, itens) {
  const lista = itens.map((it, k) => (k === itens.length - 1
    ? `<li aria-current="page">${esc(it.nome)}</li>` : `<li><a href="${it.caminho}">${esc(it.nome)}</a></li>`)).join('');
  const ld = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: itens.map((it, k) => ({ '@type': 'ListItem', position: k + 1, name: it.nome, item: `${config.origem}${it.caminho}` })) };
  return { html: `<nav class="j-crumbs mono" aria-label="Você está em"><ol>${lista}</ol></nav>`, ld };
}

const faixaRascunho = (a) => (a.estado === 'publicado' ? '' : `<div class="j-rascunho mono" role="note">${a.estado === 'revisao' ? 'Em revisão' : 'Rascunho'} · não publicado · prévia interna</div>`);

const categoriaDe = (config, slug) => config.categorias.find((c) => c.slug === slug);
const autorDe = (config, slug) => config.autores.find((a) => a.slug === slug);
const revisorDe = (config, slug) => (config.revisores || []).find((r) => r.slug === slug);
const minutos = (a) => Math.max(1, Math.round(a.palavras / 220));
const dataExibida = (a) => a.publicado_em || a.previsto_para || null;

function compartilhar(url, titulo) {
  const u = encodeURIComponent(url), t = encodeURIComponent(titulo);
  return `<div class="j-share"><span class="mono">Compartilhar</span>`
    + `<a href="https://x.com/intent/post?text=${t}&amp;url=${u}" rel="noopener" target="_blank">X</a>`
    + `<a href="https://www.linkedin.com/sharing/share-offsite/?url=${u}" rel="noopener" target="_blank">LinkedIn</a>`
    + `<a href="https://wa.me/?text=${t}%20${u}" rel="noopener" target="_blank">WhatsApp</a>`
    + `<a href="mailto:?subject=${t}&amp;body=${u}">E-mail</a></div>`;
}

function chamada(a) {
  const titulo = a.cta_titulo || 'Tem uma ideia parada?';
  const texto = a.cta_texto || 'O Adremai é um cofundador de IA em pré-lançamento. Entre na lista gratuita e avisamos quando abrir.';
  return `<aside class="j-cta" aria-label="Sobre o Adremai"><span class="j-cta-ponto" aria-hidden="true"></span><p class="mono">Adremai</p><h2>${esc(titulo)}</h2><p>${esc(texto)}</p>`
    + `<a class="j-btn" href="/inscricao">Entrar na lista grátis <span aria-hidden="true">↗</span></a></aside>`;
}

const numero = (a, n) => String(a.numero ?? n ?? 0).padStart(2, '0');
const FIM = '<p class="j-fim" aria-hidden="true"><span></span></p>';
const comFim = (html) => (html.includes('<h2 id="fontes">') ? html.replace('<h2 id="fontes">', `${FIM}<h2 id="fontes">`) : html + FIM);
const mesAno = (iso) => { const [a, m] = iso.split('-').map(Number); return `${MESES[m - 1]} de ${a}`; };

function linhaArtigo(config, a, n) {
  const cat = categoriaDe(config, a.categoria);
  const data = dataExibida(a);
  return `<li class="j-row"><span class="j-row-n mono" aria-hidden="true">Nº ${numero(a, n)}</span>`
    + `<div class="j-row-main"><p class="j-row-cat mono">${esc(cat?.nome || '')}${a.estado !== 'publicado' ? ` · <span class="j-tag">${a.estado === 'revisao' ? 'revisão' : 'rascunho'}</span>` : ''}</p>`
    + `<h3><a href="/journal/${a.slug}">${esc(a.titulo)}</a></h3><p>${esc(a.descricao)}</p></div>`
    + `<p class="j-row-meta mono">${data ? `<time datetime="${data}">${dataPorExtenso(data)}</time>` : 'sem data'}<span>${minutos(a)} min</span></p></li>`;
}

export function paginaArtigo(config, a, todos) {
  const url = `${config.origem}/journal/${a.slug}`;
  const cat = categoriaDe(config, a.categoria);
  const autor = autorDe(config, a.autor);
  const revisor = revisorDe(config, a.revisado_por);
  // Sufixo da marca só até ~65 caracteres no total; título que já cita o Adremai dispensa a repetição.
  const base = a.titulo_seo || a.titulo;
  const tituloPagina = /adremai/i.test(base) ? base : `${base} · Adremai Journal`.length <= 65 ? `${base} · Adremai Journal` : `${base} · Adremai`;
  const crumbs = migalhas(config, [{ nome: 'Início', caminho: '/' }, { nome: 'Journal', caminho: '/journal/' }, { nome: cat.nome, caminho: `/journal/categoria/${cat.slug}` }, { nome: a.titulo, caminho: `/journal/${a.slug}` }]);
  const relacionados = relacionadosDe(a, todos).slice(0, 3);
  const ld = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting', '@id': `${url}#artigo`, headline: a.titulo, description: a.descricao,
    inLanguage: 'pt-BR', url, mainEntityOfPage: url, image: [`${config.origem}/og.png`], wordCount: a.palavras,
    articleSection: cat.nome, keywords: [a.palavra_chave, ...(a.palavras_relacionadas || [])].filter(Boolean).join(', '),
    ...(a.publicado_em ? { datePublished: isoComFuso(a.publicado_em), dateModified: isoComFuso(a.atualizado_em || a.publicado_em) } : {}),
    author: autor.tipo === 'Person' ? { '@type': 'Person', name: autor.nome, url: autor.url, ...(autor.sameAs ? { sameAs: autor.sameAs } : {}) } : { '@type': 'Organization', name: autor.nome, url: autor.url },
    publisher: { '@id': `${config.origem}/#organizacao` },
    isPartOf: { '@id': `${config.origem}/journal/#journal` },
  }, crumbs.ld];
  const robots = a.estado === 'publicado' ? undefined : 'noindex, nofollow';
  const datas = a.publicado_em
    ? `<span>Publicado em <time datetime="${a.publicado_em}">${dataPorExtenso(a.publicado_em)}</time></span>${a.atualizado_em && a.atualizado_em !== a.publicado_em ? `<span>Atualizado em <time datetime="${a.atualizado_em}">${dataPorExtenso(a.atualizado_em)}</time></span>` : ''}`
    : `<span>Sem data de publicação${a.previsto_para ? ` · previsto para ${dataPorExtenso(a.previsto_para)}` : ''}</span>`;
  const indice = a.titulos.length >= 3 && a.indice !== 'nao'
    ? `<nav class="j-toc" aria-label="Neste artigo"><p class="mono">Neste artigo</p><ol>${a.titulos.map((t) => `<li><a href="#${t.id}">${esc(t.texto)}</a></li>`).join('')}</ol></nav>` : '';
  return cabecalho(config, { titulo: tituloPagina, descricao: a.descricao, caminho: `/journal/${a.slug}`, tipo: 'article', robots, ld,
    extras: a.publicado_em ? `<meta property="article:published_time" content="${isoComFuso(a.publicado_em)}"><meta property="article:modified_time" content="${isoComFuso(a.atualizado_em || a.publicado_em)}"><meta property="article:section" content="${esc(cat.nome)}">` : '' })
    + `<body class="j j-artigo">${faixaRascunho(a)}${topo(config, 'journal')}<main>`
    + `<article class="j-art" aria-labelledby="titulo"><header class="j-art-head">${crumbs.html}`
    + `<p class="j-kicker mono"><span>Nº ${numero(a)}</span><a href="/journal/categoria/${cat.slug}">${esc(cat.nome)}</a></p>`
    + `<h1 id="titulo">${esc(a.titulo)}</h1><p class="j-dek">${esc(a.descricao)}</p>`
    + `<p class="j-byline mono"><span>Por ${esc(autor.nome)}</span>${revisor ? `<span>Revisado por ${esc(revisor.nome)}</span>` : ''}${datas}<span>${minutos(a)} min de leitura</span></p></header>`
    + `<div class="j-art-grid">${indice}<div class="j-prose">${comFim(a.html)}`
    + `<p class="j-como mono">Como este texto foi feito: escrito pela equipe do Adremai com apoio de inteligência artificial${revisor ? ` e revisado por ${esc(revisor.nome)}` : ''}. Fatos externos têm fonte no fim do texto.</p>`
    + `${compartilhar(url, a.titulo)}</div></div></article>`
    + chamada(a)
    + (relacionados.length ? `<section class="j-rel" aria-labelledby="rel-titulo"><h2 id="rel-titulo" class="mono">Continue lendo</h2><ol class="j-list">${relacionados.map((r, k) => linhaArtigo(config, r, k + 1)).join('')}</ol></section>` : '')
    + `</main>${rodape(config)}</body></html>\n`;
}

// Relacionados: os indicados no cabeçalho primeiro, depois os da mesma categoria, depois os mais recentes.
export function relacionadosDe(a, todos) {
  const outros = todos.filter((x) => x.slug !== a.slug);
  const pedidos = (a.relacionados || []).map((s) => outros.find((x) => x.slug === s)).filter(Boolean);
  const mesmaCat = outros.filter((x) => x.categoria === a.categoria && !pedidos.includes(x));
  const resto = outros.filter((x) => !pedidos.includes(x) && !mesmaCat.includes(x));
  return [...pedidos, ...mesmaCat, ...resto];
}

const ordenar = (lista) => [...lista].sort((x, y) => (dataExibida(y) || '9999').localeCompare(dataExibida(x) || '9999') || (Number(y.numero) || 0) - (Number(x.numero) || 0) || x.titulo.localeCompare(y.titulo, 'pt-BR'));

function blocoDestaque(config, a) {
  const cat = categoriaDe(config, a.categoria);
  const data = dataExibida(a);
  return `<section class="j-destaque" aria-labelledby="destaque-tit"><p class="j-destaque-n mono" aria-hidden="true">Nº ${numero(a)}</p>`
    + `<div><p class="j-row-cat mono">Mais recente · ${esc(cat?.nome || '')}${a.estado !== 'publicado' ? ` · <span class="j-tag">${a.estado === 'revisao' ? 'revisão' : 'rascunho'}</span>` : ''}</p>`
    + `<h2 id="destaque-tit"><a href="/journal/${a.slug}">${esc(a.titulo)}</a></h2><p class="j-destaque-dek">${esc(a.descricao)}</p>`
    + `<p class="j-row-meta mono">${data ? `<time datetime="${data}">${dataPorExtenso(data)}</time>` : ''}<span>${minutos(a)} min de leitura</span></p></div></section>`;
}

export function paginaIndice(config, artigos, { categoria = null, indexavel = true } = {}) {
  const lista = ordenar(categoria ? artigos.filter((a) => a.categoria === categoria.slug) : artigos);
  const destaque = !categoria && lista.length > 2 ? lista[0] : null;
  const resto = destaque ? lista.slice(1) : lista;
  const recente = dataExibida(lista[0] || {}) || null;
  const edicao = `${recente ? `${mesAno(recente)} · ` : ''}${lista.length} ${lista.length === 1 ? 'texto' : 'textos'}`;
  const caminho = categoria ? `/journal/categoria/${categoria.slug}` : '/journal/';
  const itens = [{ nome: 'Início', caminho: '/' }, { nome: 'Journal', caminho: '/journal/' }];
  if (categoria) itens.push({ nome: categoria.nome, caminho });
  const crumbs = migalhas(config, itens);
  const usadas = new Set(artigos.map((a) => a.categoria));
  const cats = config.categorias.filter((c) => usadas.has(c.slug));
  const ld = [{
    '@context': 'https://schema.org', '@type': categoria ? 'CollectionPage' : 'Blog', '@id': `${config.origem}${caminho}#${categoria ? 'colecao' : 'journal'}`,
    name: categoria ? `${categoria.nome} · Adremai Journal` : config.nome, description: categoria ? categoria.descricao : config.descricao,
    url: `${config.origem}${caminho}`, inLanguage: 'pt-BR', publisher: { '@id': `${config.origem}/#organizacao` },
    ...(categoria ? { isPartOf: { '@id': `${config.origem}/journal/#journal` } } : {}),
  }, crumbs.ld];
  const titulo = categoria ? `${categoria.nome} · Adremai Journal` : 'Adremai Journal · Para quem quer tirar uma empresa do papel';
  return cabecalho(config, { titulo, descricao: categoria ? categoria.descricao : config.descricao, caminho, robots: indexavel ? undefined : 'noindex, follow', ld })
    + `<body class="j j-indice">${topo(config, 'journal')}<main>`
    + `<header class="j-mast">${crumbs.html}<p class="j-kicker mono">${categoria ? 'Adremai Journal · categoria' : 'Adremai Journal'}</p>`
    + `<h1>${categoria ? esc(categoria.nome) : 'Para quem quer<br><em>tirar uma empresa do papel.</em>'}</h1>`
    + `<p class="j-dek">${esc(categoria ? categoria.descricao : config.descricao)}</p><p class="j-edicao mono">${esc(edicao)}</p>`
    + `<nav class="j-cats mono" aria-label="Categorias"><a href="/journal/"${categoria ? '' : ' aria-current="page"'}>Tudo</a>${cats.map((c) => `<a href="/journal/categoria/${c.slug}"${categoria?.slug === c.slug ? ' aria-current="page"' : ''}>${esc(c.nome)}</a>`).join('')}</nav></header>`
    + (destaque ? blocoDestaque(config, destaque) : '')
    + `<section class="j-lista" aria-label="${destaque ? 'Mais textos' : 'Textos'}">${destaque ? '<h2 class="j-lista-tit mono">Mais textos</h2>' : ''}<ol class="j-list">${resto.map((a, k) => linhaArtigo(config, a, k + 1)).join('')}</ol></section>`
    + `</main>${rodape(config)}</body></html>\n`;
}

// Página institucional (Markdown em journal/paginas/). Só "publicado" vai para dist/.
export function paginaInstitucional(config, p) {
  const caminho = `/${p.slug}`;
  const crumbs = migalhas(config, [{ nome: 'Início', caminho: '/' }, { nome: p.titulo, caminho }]);
  const ld = [{
    '@context': 'https://schema.org', '@type': p.tipo_pagina || 'WebPage', '@id': `${config.origem}${caminho}#pagina`, url: `${config.origem}${caminho}`,
    name: p.titulo_seo || p.titulo, description: p.descricao, inLanguage: 'pt-BR', isPartOf: { '@id': `${config.origem}/#site` },
    about: { '@id': `${config.origem}/#organizacao` }, ...(p.atualizado_em ? { dateModified: isoComFuso(p.atualizado_em) } : {}),
  }, crumbs.ld];
  return cabecalho(config, { titulo: `${p.titulo_seo || p.titulo} · Adremai`, descricao: p.descricao, caminho, robots: p.estado === 'publicado' ? undefined : 'noindex, nofollow', ld })
    + `<body class="j j-pagina">${faixaRascunho(p)}${topo(config, p.slug)}<main><article class="j-art" aria-labelledby="titulo"><header class="j-art-head">${crumbs.html}`
    + `<p class="j-kicker mono">${esc(p.kicker || 'Adremai')}</p><h1 id="titulo">${p.titulo_html || esc(p.titulo)}</h1><p class="j-dek">${esc(p.descricao)}</p>`
    + (p.atualizado_em ? `<p class="j-byline mono"><span>Atualizado em <time datetime="${p.atualizado_em}">${dataPorExtenso(p.atualizado_em)}</time></span></p>` : '')
    + `</header><div class="j-art-grid"><div class="j-prose">${p.html}</div></div></article>${chamada(p)}</main>${rodape(config)}</body></html>\n`;
}

// ---------- sitemap, RSS e llms.txt ----------

export function sitemap(config, publicados, paginasPublicadas, categoriasIndexaveis) {
  const urls = [];
  const add = (caminho, lastmod) => urls.push(`  <url><loc>${esc(config.origem + caminho)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`);
  const paginas = new Set(paginasPublicadas.map((p) => `/${p.slug}`));
  for (const p of config.paginas_estaticas) {
    if (p.caminho !== '/' && !['/inscricao', '/privacidade'].includes(p.caminho) && !paginas.has(p.caminho)) continue; // página gerada ainda não publicada
    add(p.caminho, p.atualizado_em);
  }
  if (publicados.length) {
    const ultima = publicados.map((a) => a.atualizado_em || a.publicado_em).sort().at(-1);
    add('/journal/', ultima);
    for (const c of categoriasIndexaveis) {
      add(`/journal/categoria/${c.slug}`, publicados.filter((a) => a.categoria === c.slug).map((a) => a.atualizado_em || a.publicado_em).sort().at(-1));
    }
    for (const a of ordenar(publicados)) add(`/journal/${a.slug}`, a.atualizado_em || a.publicado_em);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

export function rss(config, publicados) {
  const dataRss = (d) => new Date(`${d}T12:00:00-03:00`).toUTCString();
  const itens = ordenar(publicados).slice(0, 30).map((a) => `    <item><title>${esc(a.titulo)}</title><link>${config.origem}/journal/${a.slug}</link><guid isPermaLink="true">${config.origem}/journal/${a.slug}</guid><pubDate>${dataRss(a.publicado_em)}</pubDate><category>${esc(categoriaDe(config, a.categoria).nome)}</category><description>${esc(a.descricao)}</description></item>`);
  const ultima = publicados.length ? dataRss(publicados.map((a) => a.atualizado_em || a.publicado_em).sort().at(-1)) : null;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${esc(config.nome)}</title>\n    <link>${config.origem}/journal/</link>\n    <atom:link href="${config.origem}/journal/feed.xml" rel="self" type="application/rss+xml"/>\n    <description>${esc(config.descricao)}</description>\n    <language>pt-BR</language>\n${ultima ? `    <lastBuildDate>${ultima}</lastBuildDate>\n` : ''}${itens.join('\n')}\n  </channel>\n</rss>\n`;
}

// Troca o trecho entre marcadores (<!--journal:inicio--> ... <!--journal:fim-->) num arquivo existente.
export function trocarEntreMarcadores(texto, conteudo, inicio = '<!--journal:inicio-->', fim = '<!--journal:fim-->') {
  const a = texto.indexOf(inicio), b = texto.indexOf(fim);
  if (a < 0 || b < a) return null;
  return texto.slice(0, a + inicio.length) + conteudo + texto.slice(b);
}

// ---------- construção ----------

export function construir({ raiz = RAIZ, previa = false, destino } = {}) {
  const config = carregarConfig(raiz);
  const artigos = carregarArtigos(raiz, config);
  const paginas = carregarPaginas(raiz);
  const { erros, avisos } = validar(artigos, config);
  for (const p of paginas) for (const e of p.errosMarkdown) (p.estado === 'publicado' ? erros : avisos).push(`${p.arquivo}: ${e}`);
  if (erros.length) return { ok: false, erros, avisos };

  const visiveis = previa ? artigos : artigos.filter((a) => a.estado === 'publicado');
  // Numeração editorial: ordem de publicação (Nº 01 é o primeiro texto).
  // Número de edição: o do front matter (`numero`), fixo depois de publicado; sem ele, a ordem de data.
  const usados = new Set(visiveis.map((a) => Number(a.numero)).filter(Boolean));
  let proximo = 1;
  [...visiveis].sort((x, y) => (dataExibida(x) || '9999').localeCompare(dataExibida(y) || '9999') || x.slug.localeCompare(y.slug))
    .forEach((a) => { if (Number(a.numero)) { a.numero = Number(a.numero); return; } while (usados.has(proximo)) proximo++; a.numero = proximo; usados.add(proximo); });
  const publicados = artigos.filter((a) => a.estado === 'publicado');
  const paginasVisiveis = previa ? paginas : paginas.filter((p) => p.estado === 'publicado');
  config._nav = { journal: visiveis.length > 0, sobre: paginasVisiveis.some((p) => p.slug === 'sobre') };
  const out = destino || (previa ? join(raiz, '.previa') : join(raiz, 'dist'));
  const dist = join(raiz, 'dist');

  if (previa) {
    rmSync(out, { recursive: true, force: true });
    const pastaJournal = join(dist, 'journal');
    cpSync(dist, out, { recursive: true, filter: (src) => src !== pastaJournal && !src.startsWith(`${pastaJournal}${sep}`) });
  }
  // dist/journal/ é sempre regerado do zero: artigo despublicado some.
  rmSync(join(out, 'journal'), { recursive: true, force: true });
  const escritos = [];
  const escrever = (rel, conteudo) => { const f = join(out, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, conteudo); escritos.push(rel); };

  const indexaveis = config.categorias.filter((c) => publicados.filter((a) => a.categoria === c.slug).length >= (config.categoria_minimo_para_indexar ?? 3));
  if (visiveis.length) {
    escrever('journal/index.html', paginaIndice(config, visiveis));
    for (const c of config.categorias) {
      if (!visiveis.some((a) => a.categoria === c.slug)) continue;
      escrever(`journal/categoria/${c.slug}.html`, paginaIndice(config, visiveis, { categoria: c, indexavel: indexaveis.includes(c) }));
    }
    for (const a of visiveis) escrever(`journal/${a.slug}.html`, paginaArtigo(config, a, visiveis));
    escrever('journal/feed.xml', rss(config, publicados));
  }
  for (const p of paginas) {
    const f = `${p.slug}.html`;
    if (paginasVisiveis.includes(p)) escrever(f, paginaInstitucional(config, p));
    else if (!previa && existsSync(join(out, f)) && readFileSync(join(out, f), 'utf8').includes('class="j j-pagina"')) rmSync(join(out, f));
  }
  escrever('sitemap.xml', sitemap(config, publicados, paginas.filter((p) => p.estado === 'publicado'), indexaveis));

  // Links na landing e no llms.txt (entre marcadores): aparecem só quando há o que mostrar.
  const linkJournal = visiveis.length ? ' · <a href="/journal/">Journal</a>' : '';
  const linkSobre = paginasVisiveis.some((p) => p.slug === 'sobre') ? ' · <a href="/sobre">Sobre</a>' : '';
  const idx = join(out, 'index.html');
  if (existsSync(idx)) {
    const novo = trocarEntreMarcadores(readFileSync(idx, 'utf8'), `${linkSobre}${linkJournal}`);
    if (novo === null) avisos.push('index.html sem os marcadores <!--journal:inicio--><!--journal:fim--> no rodapé');
    else {
      // Cabeçalho da landing: Journal ao lado das seções, só quando há texto visível.
      const comNav = trocarEntreMarcadores(novo, visiveis.length ? '<a href="/journal/">Journal</a>' : '', '<!--journal-nav:inicio-->', '<!--journal-nav:fim-->');
      writeFileSync(idx, comNav ?? novo);
    }
  }
  const llms = join(out, 'llms.txt');
  if (existsSync(llms)) {
    const linhas = [];
    if (paginasVisiveis.some((p) => p.slug === 'sobre')) linhas.push(`- [Sobre o Adremai](${config.origem}/sobre): o que o Adremai é, a visão, como ele vai trabalhar para a sua empresa e quem está por trás.`);
    if (visiveis.length) {
      linhas.push(`- [Adremai Journal](${config.origem}/journal/): guias e ensaios para quem quer tirar uma empresa do papel.`);
      for (const a of ordenar(visiveis)) linhas.push(`  - [${a.titulo}](${config.origem}/journal/${a.slug}): ${a.descricao}`);
    }
    const novo = trocarEntreMarcadores(readFileSync(llms, 'utf8'), linhas.length ? `\n${linhas.join('\n')}\n` : '\n', '<!-- journal:inicio -->', '<!-- journal:fim -->');
    if (novo !== null) writeFileSync(llms, novo);
  }
  const quebrados = verificarLinksInternos(out, escritos.filter((f) => f.endsWith('.html')).concat('index.html'));
  if (quebrados.length) return { ok: false, erros: quebrados, avisos, escritos, destino: out };
  return { ok: true, erros, avisos, escritos, destino: out, publicados: publicados.length, visiveis: visiveis.length };
}

// Todo href interno de uma página gerada precisa existir na pasta de saída (arquivo, .html ou index.html).
export function verificarLinksInternos(pasta, arquivos) {
  const quebrados = [];
  const existe = (c) => [c, `${c}.html`, join(c, 'index.html')].some((x) => existsSync(join(pasta, x)) && statSync(join(pasta, x)).isFile());
  for (const rel of new Set(arquivos)) {
    const f = join(pasta, rel);
    if (!existsSync(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/href="(\/[^"#?]*)/g)) {
      const alvo = decodeURIComponent(m[1]);
      if (alvo === '/' || alvo.startsWith('/api/')) continue;
      if (!existe(alvo)) quebrados.push(`${rel}: link interno quebrado ${alvo}`);
    }
  }
  return quebrados;
}

export function carregarPaginas(raiz = RAIZ) {
  const pasta = join(raiz, 'journal', 'paginas');
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta).filter((f) => f.endsWith('.md')).map((f) => {
    const { dados, corpo } = lerFrontMatter(readFileSync(join(pasta, f), 'utf8'), f);
    const erros = [];
    const { html } = markdown(corpo, { erros });
    for (const [re, dica] of PROIBIDOS) if (re.test(corpo)) erros.push(`texto proibido (${re.source}): ${dica}`);
    return { arquivo: f, slug: f.replace(/\.md$/, ''), ...dados, html, errosMarkdown: erros };
  });
}

// ---------- servidor da prévia ----------

const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
export function servir(pasta, porta = 8787) {
  const server = createServer((req, res) => {
    const caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (caminho.includes('..')) { res.writeHead(400).end(); return; }
    const candidatos = [caminho, `${caminho}.html`, join(caminho, 'index.html')];
    for (const c of candidatos) {
      const f = join(pasta, c);
      if (existsSync(f) && statSync(f).isFile()) {
        res.writeHead(200, { 'Content-Type': TIPOS[extname(f)] || 'application/octet-stream' });
        res.end(readFileSync(f));
        return;
      }
    }
    res.writeHead(404, { 'Content-Type': TIPOS['.html'] }).end(readFileSync(join(pasta, '404.html')));
  });
  server.listen(porta, '127.0.0.1');
  return server;
}

// ---------- linha de comando ----------

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const previa = args.includes('--previa');
  if (args.includes('--verificar')) {
    const config = carregarConfig();
    const { erros, avisos } = validar(carregarArtigos(RAIZ, config), config);
    for (const a of avisos) console.log(`aviso  ${a}`);
    for (const e of erros) console.error(`ERRO   ${e}`);
    process.exit(erros.length ? 1 : 0);
  }
  const r = construir({ previa });
  for (const a of r.avisos) console.log(`aviso  ${a}`);
  if (!r.ok) { for (const e of r.erros) console.error(`ERRO   ${e}`); process.exit(1); }
  console.log(`${previa ? 'prévia' : 'publicação'}: ${r.visiveis} artigo(s) (${r.publicados} publicado(s)), ${r.escritos.length} arquivo(s) em ${r.destino}`);
  if (args.includes('--servir')) {
    const porta = Number(args[args.indexOf('--servir') + 1]) || 8787;
    servir(r.destino, porta);
    console.log(`prévia em http://127.0.0.1:${porta}/journal/`);
  }
}
