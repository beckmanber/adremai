// Worker da landing de adremai.com. Roda antes dos arquivos estáticos (run_worker_first) para:
// mandar www.adremai.com para adremai.com com 301 (um endereço só para buscadores e IAs),
// atender /api/*, /confirmar e /sair, e entregar o resto de dist/ pelo binding ASSETS
// (os cabeçalhos de dist/_headers continuam valendo). Também roda a rotina diária de limpeza.
//
// Lista de pré-lançamento com dupla confirmação:
//   POST /api/lista            e-mail + Turnstile → grava "pendente" e manda o link de confirmação
//   GET  /confirmar?t=…        página com o botão (não confirma no GET: leitores de link clicam sozinhos)
//   POST /api/lista/confirmar  confirma, registra o consentimento e manda o e-mail de boas-vindas
//   GET  /sair?i=…&t=…         página com o botão para sair
//   POST /api/lista/sair       apaga a inscrição
// Segredos do Worker: TURNSTILE_SECRET, LISTA_SEGREDO (assina os links de sair), RESEND_API_KEY
// (só envio, restrita a mail.adremai.com). Sem Turnstile ou segredo, a inscrição fica fechada.

// Versões dos textos mostrados ao visitante (ficam gravadas em cada inscrição).
// Aviso ao lado do campo: 2026-11-18 (só lançamento); 2026-11-18.2 (+ novidades); 2026-11-18.3 (+ dupla confirmação e política).
import { classificarCanal, comCabecalhosDeBusca, contaComoVisita, permanente, registrar, apagarMetricasAntigas } from './seo.js';

const AVISO_VERSAO = '2026-11-18.3';
// Texto da página de confirmação, que pede o consentimento.
// 2026-11-18.1 (com frase da transferência internacional); 2026-11-18.2 (frase retirada por orientação do advogado do fundador; a transferência segue informada na Política).
const CONSENTIMENTO_VERSAO = '2026-11-18.2';

const LIMITE_CORPO = 4096; // bytes (o token do Turnstile pode passar de 2 KB)
const VALIDADE_LINK_MS = 7 * 24 * 60 * 60 * 1000;
const INTERVALO_REENVIO_MS = 10 * 60 * 1000;
const MAX_PEDIDOS = 3;
const MODELO_PEDIDO = 'confirmar-inscricao';
const MODELO_BOAS_VINDAS = 'confirmacao-lista';
// Parte local só com ASCII imprimível permitido em e-mail (sem controle, sem Unicode invisível),
// sem começar por ponto ou hífen (endereço que começa com "-" vira opção em linha de comando).
const EMAIL = /^(?![.-])[a-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,63}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const BASE = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin', // tokens na URL não vazam para outros sites; no-referrer faria o Origin virar null
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
// Endereço público fixo: links de e-mail nunca saem do cabeçalho Host da requisição.
// DESENVOLVIMENTO=1 só existe em .dev.vars (wrangler dev reescreve a URL para http://adremai.com).
// Sem a variável, vale o modo estrito de produção.
const ORIGEM_PUBLICA = 'https://adremai.com';
const emDesenvolvimento = env => env.DESENVOLVIMENTO === '1';
const CSP_API = "default-src 'none'; frame-ancestors 'none'";
const CSP_PAGINA = "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname === 'www.adremai.com') {
      url.hostname = 'adremai.com';
      url.protocol = 'https:';
      return new Response(null, { status: 301, headers: { Location: url.toString(), 'Strict-Transport-Security': BASE['Strict-Transport-Security'] } });
    }
    if (!emDesenvolvimento(env)) {
      // Só atende o próprio domínio. Host forjado não chega às rotas.
      if (url.hostname !== 'adremai.com') {
        return new Response('Misdirected Request', { status: 421, headers: { 'Cache-Control': 'no-store' } });
      }
      // A borda do Cloudflare já manda http para https; isto é a segunda trava.
      if (url.protocol !== 'https:') {
        url.protocol = 'https:';
        return new Response(null, { status: 301, headers: { Location: url.toString(), 'Strict-Transport-Security': BASE['Strict-Transport-Security'] } });
      }
    }
    try {
      switch (url.pathname) {
        case '/api/lista': return await inscrever(request, env, ctx, url);
        case '/api/lista/confirmar': return await confirmar(request, env, ctx, url);
        case '/api/lista/sair': return await sair(request, env, url);
        case '/confirmar': return await paginaConfirmar(request, env, url);
        case '/sair': return await paginaSair(request, env, url);
        default: {
          if (url.pathname.startsWith('/api/')) return json({ ok: false, erro: 'nao_encontrado' }, 404);
          // 307 do ASSETS (.html → URL limpa, /pasta → /pasta/) vira 301; páginas utilitárias ganham noindex.
          const resposta = comCabecalhosDeBusca(permanente(await env.ASSETS.fetch(request), request.method), url.pathname);
          if (env.METRICAS === '1' && contaComoVisita(request, resposta)) {
            ctx.waitUntil(registrar(env, 'visita', url.pathname, classificarCanal(request.headers.get('Referer'), url)).catch(() => {}));
          }
          return resposta;
        }
      }
    } catch (erro) {
      console.error('lista: erro inesperado', erro instanceof Error ? erro.message : 'desconhecido');
      return json({ ok: false, erro: 'indisponivel' }, 503);
    }
  },

  // Rotina diária: pendente sem confirmação há 7 dias é apagado.
  async scheduled(_evento, env) {
    console.log('lista: pendentes apagados', await apagarVencidos(env));
    console.log('métricas: dias vencidos apagados', await apagarMetricasAntigas(env));
  },
};

// Também roda a cada inscrição, para a limpeza não depender só do agendamento.
async function apagarVencidos(env) {
  const limite = new Date(Date.now() - VALIDADE_LINK_MS).toISOString();
  const r = await env.LISTA.prepare("DELETE FROM inscricoes WHERE estado = 'pendente' AND ultimo_pedido_em < ?1")
    .bind(limite).run();
  return r.meta?.changes ?? 0;
}

// ---------- inscrição ----------

async function inscrever(request, env, ctx, url) {
  if (request.method !== 'POST') return json({ ok: false, erro: 'metodo' }, 405, { Allow: 'POST' });
  const barrado = await portao(request, env, url, 'lista');
  if (barrado) return json({ ok: false, erro: barrado.erro }, barrado.status);
  if (!env.TURNSTILE_SECRET || !env.LISTA_SEGREDO) return json({ ok: false, erro: 'indisponivel' }, 503);

  let campos;
  try {
    campos = new URLSearchParams(await lerComLimite(request, LIMITE_CORPO));
  } catch {
    return json({ ok: false, erro: 'tamanho' }, 413);
  }

  // Armadilha para robôs: campo invisível que pessoas não preenchem. Finge sucesso.
  if (campos.get('empresa')) return json({ ok: true });

  const email = (campos.get('email') || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return json({ ok: false, erro: 'email' }, 400);

  if (!(await turnstileValido(env, campos.get('cf-turnstile-response'), request))) {
    return json({ ok: false, erro: 'verificacao' }, 400);
  }

  ctx.waitUntil(apagarVencidos(env).catch(() => {}));
  // Conversão agregada: página do formulário e canal da sessão (categoria fechada, sem dado pessoal).
  ctx.waitUntil(registrar(env, 'lista_pedido', caminhoDoFormulario(request), canalDoFormulario(campos.get('ref'))).catch(() => {}));
  const origem = campos.get('origem') === 'pagina' ? 'pagina' : 'dialogo';
  const canonico = caixaCanonica(email);
  const token = tokenAleatorio();
  const hash = await sha256(token);
  const expira = new Date(Date.now() + VALIDADE_LINK_MS).toISOString();
  const antes = new Date(Date.now() - INTERVALO_REENVIO_MS).toISOString();

  // Os limites (3 pedidos, 10 min entre eles, nada para quem já confirmou) valem por caixa de entrada,
  // não por grafia: vitima+1@gmail.com e v.itima@gmail.com caem na mesma caixa e somam juntos.
  // A condição fica dentro do próprio INSERT/UPDATE (um comando só, sem corrida entre leitura e escrita).
  const caixaLivre = `NOT EXISTS (SELECT 1 FROM inscricoes x WHERE x.email_canonico = ?7
         AND (x.estado = 'confirmado' OR x.ultimo_pedido_em >= ?8))
       AND (SELECT coalesce(sum(x.pedidos), 0) FROM inscricoes x WHERE x.email_canonico = ?7) < ?9`;

  let alvo = await env.LISTA.prepare(
    `INSERT INTO inscricoes (email, origem, aviso_versao, token_hash, token_expira_em, email_canonico)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE ${caixaLivre}
     ON CONFLICT(email) DO NOTHING RETURNING id`,
  ).bind(email, origem, AVISO_VERSAO, hash, expira, canonico, canonico, antes, MAX_PEDIDOS).first();

  if (!alvo) {
    // Já existe (ou a caixa chegou ao limite). Pendente pode receber um link novo dentro dos limites.
    // Confirmado não recebe nada. A resposta é sempre a mesma: não revela quem está na lista.
    alvo = await env.LISTA.prepare(
      `UPDATE inscricoes SET token_hash = ?1, token_expira_em = ?2, pedidos = pedidos + 1,
         ultimo_pedido_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), aviso_versao = ?3, email_canonico = ?7
       WHERE email = ?4 AND estado = 'pendente' AND pedidos < ?5 AND ultimo_pedido_em < ?6 AND ${caixaLivre}
       RETURNING id, pedidos`,
    ).bind(hash, expira, AVISO_VERSAO, email, MAX_PEDIDOS, antes, canonico, antes, MAX_PEDIDOS).first();
  }

  if (alvo) {
    const base = origemPublica(env, url);
    const variaveis = {
      CONFIRMAR_URL: `${base}/confirmar?t=${token}`,
      SAIR_URL: await linkSair(env, base, alvo.id),
    };
    ctx.waitUntil(
      enviar(env, email, MODELO_PEDIDO, variaveis, `pedido-lista/${alvo.id}/${alvo.pedidos ?? 1}`).then(id =>
        id && env.LISTA.prepare('UPDATE inscricoes SET pedido_email_id = ?1 WHERE id = ?2').bind(id, alvo.id).run(),
      ),
    );
  }
  return json({ ok: true });
}

// ---------- confirmação ----------

async function paginaConfirmar(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, erro: 'metodo' }, 405, { Allow: 'GET' });
  const token = url.searchParams.get('t') || '';
  if (!TOKEN.test(token)) return irPara(url, '/link-invalido');
  const linha = await env.LISTA.prepare(
    "SELECT id FROM inscricoes WHERE token_hash = ?1 AND estado = 'pendente' AND token_expira_em > ?2",
  ).bind(await sha256(token), new Date().toISOString()).first();
  if (!linha) return irPara(url, '/link-invalido');

  return pagina('Confirme sua inscrição · Adremai', `
    <form class="lista-form" action="/api/lista/confirmar" method="post">
      <small>PRÉ-LANÇAMENTO</small>
      <h2>Falta um clique<br><em>para entrar.</em></h2>
      <p>Confirme que quer receber o aviso de lançamento e novidades do Adremai de vez em quando.</p>
      <p class="lista-consentimento"><strong>Ao confirmar, você concorda que seu e-mail seja guardado e usado para esses avisos.</strong>
      Você pode sair quando quiser, pelo link em todo e-mail.</p>
      <input type="hidden" name="t" value="${token}">
      <button class="lista-button" type="submit">Confirmar inscrição <span aria-hidden="true">→</span></button>
      <p class="lista-aviso">Detalhes na <a href="/privacidade">Política de Privacidade</a>.</p>
    </form>`);
}

async function confirmar(request, env, ctx, url) {
  if (request.method !== 'POST') return json({ ok: false, erro: 'metodo' }, 405, { Allow: 'POST' });
  const barrado = await portao(request, env, url, 'confirmar');
  if (barrado) return irPara(url, barrado.status === 429 ? '/link-invalido#limite' : '/link-invalido');
  let token;
  try {
    token = new URLSearchParams(await lerComLimite(request, 512)).get('t') || '';
  } catch {
    return irPara(url, '/link-invalido');
  }
  if (!TOKEN.test(token)) return irPara(url, '/link-invalido');

  const linha = await env.LISTA.prepare(
    `UPDATE inscricoes SET estado = 'confirmado', confirmado_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       consentimento_versao = ?1, token_hash = NULL, token_expira_em = NULL
     WHERE token_hash = ?2 AND estado = 'pendente' AND token_expira_em > ?3
     RETURNING id, email`,
  ).bind(CONSENTIMENTO_VERSAO, await sha256(token), new Date().toISOString()).first();
  if (!linha) return irPara(url, '/link-invalido');

  const variaveis = { SAIR_URL: await linkSair(env, origemPublica(env, url), linha.id) };
  ctx.waitUntil(
    enviar(env, linha.email, MODELO_BOAS_VINDAS, variaveis, `boas-vindas-lista/${linha.id}`).then(id =>
      id && env.LISTA.prepare('UPDATE inscricoes SET boas_vindas_id = ?1 WHERE id = ?2').bind(id, linha.id).run(),
    ),
  );
  ctx.waitUntil(registrar(env, 'lista_confirmada', '/confirmar', 'direto').catch(() => {}));
  return irPara(url, '/lista-confirmada');
}

// "ref" vem do lista.js: domínio de origem da primeira página da sessão, "utm" ou vazio. Só a categoria é guardada.
function canalDoFormulario(ref) {
  if (ref === 'utm') return 'campanha';
  return /^[a-z0-9.-]{1,253}$/i.test(ref || '') ? classificarCanal(`https://${ref}/`) : 'direto';
}

function caminhoDoFormulario(request) {
  try {
    const r = new URL(request.headers.get('Referer') || '');
    return r.hostname === 'adremai.com' ? r.pathname : '/outro';
  } catch {
    return '/outro';
  }
}

// ---------- sair da lista ----------

async function paginaSair(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, erro: 'metodo' }, 405, { Allow: 'GET' });
  const id = url.searchParams.get('i') || '';
  const token = url.searchParams.get('t') || '';
  if (!(await assinaturaSairValida(env, id, token))) return irPara(url, '/link-invalido');
  return pagina('Sair da lista · Adremai', `
    <form class="lista-form" action="/api/lista/sair" method="post">
      <small>PRÉ-LANÇAMENTO</small>
      <h2>Quer mesmo<br><em>sair da lista?</em></h2>
      <p>Ao confirmar, apagamos seu e-mail da lista de pré-lançamento do Adremai e você não recebe mais nossos avisos.</p>
      <input type="hidden" name="i" value="${id}">
      <input type="hidden" name="t" value="${token}">
      <button class="lista-button" type="submit">Sair da lista <span aria-hidden="true">→</span></button>
      <p class="lista-aviso">Mudou de ideia? É só fechar esta página.</p>
    </form>`);
}

async function sair(request, env, url) {
  if (request.method !== 'POST') return json({ ok: false, erro: 'metodo' }, 405, { Allow: 'POST' });
  const barrado = await portao(request, env, url, 'sair');
  if (barrado) return irPara(url, '/link-invalido');
  let campos;
  try {
    campos = new URLSearchParams(await lerComLimite(request, 512));
  } catch {
    return irPara(url, '/link-invalido');
  }
  const id = campos.get('i') || '';
  if (!(await assinaturaSairValida(env, id, campos.get('t') || ''))) return irPara(url, '/link-invalido');
  // Link válido de inscrição já apagada também termina na confirmação de saída.
  await env.LISTA.prepare('DELETE FROM inscricoes WHERE id = ?1').bind(Number(id)).run();
  return irPara(url, '/lista-saida');
}

// ---------- proteções comuns ----------

// Origem, formato, tamanho e limite por minuto (chave = IP, só na memória do Cloudflare; o IP não é gravado).
async function portao(request, env, url, acao) {
  if (request.headers.get('Origin') !== origemPublica(env, url)) return { status: 403, erro: 'origem' };
  const tipo = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (tipo !== 'application/x-www-form-urlencoded') return { status: 415, erro: 'formato' };
  if (Number(request.headers.get('Content-Length') || 0) > LIMITE_CORPO) return { status: 413, erro: 'tamanho' };
  if (env.LISTA_RATE) {
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const { success } = await env.LISTA_RATE.limit({ key: `${acao}:${ip}` });
    if (!success) return { status: 429, erro: 'limite' };
  }
  return null;
}

// Produção: links e Origin sempre https://adremai.com. Desenvolvimento: a origem da própria requisição.
function origemPublica(env, url) {
  return emDesenvolvimento(env) ? url.origin : ORIGEM_PUBLICA;
}

// Caixa de entrada real por trás da grafia: sem a etiqueta "+…" e, no Gmail, sem pontos.
// Usada só para limitar envios; o endereço gravado e usado no envio continua o digitado.
function caixaCanonica(email) {
  const arroba = email.lastIndexOf('@');
  let local = email.slice(0, arroba).split('+')[0];
  let dominio = email.slice(arroba + 1);
  if (dominio === 'googlemail.com') dominio = 'gmail.com';
  if (dominio === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${dominio}`;
}

async function turnstileValido(env, resposta, request) {
  if (!resposta || resposta.length > 2048) return false;
  const corpo = new FormData();
  corpo.append('secret', env.TURNSTILE_SECRET);
  corpo.append('response', resposta);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) corpo.append('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: corpo, signal: AbortSignal.timeout(8000),
    });
    const dados = await r.json();
    if (dados.success !== true) return false;
    // Fora do localhost, o desafio precisa ter sido resolvido neste domínio e neste formulário
    // (a chave de teste do desenvolvimento responde com hostname example.com e sem action).
    if (emDesenvolvimento(env)) return true;
    return dados.hostname === 'adremai.com' && dados.action === 'lista';
  } catch {
    return false; // falha fechada: sem verificação, sem inscrição
  }
}

// ---------- e-mail (Resend, modelos publicados lá) ----------

async function enviar(env, para, modelo, variaveis, chave) {
  if (!env.RESEND_API_KEY) return null;
  const espera = [0, 1000, 4000];
  for (let tentativa = 0; tentativa < espera.length; tentativa++) {
    if (espera[tentativa]) await new Promise(r => setTimeout(r, espera[tentativa]));
    let resposta;
    try {
      resposta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': chave,
        },
        body: JSON.stringify({ to: [para], template: { id: modelo, variables: variaveis } }),
      });
    } catch {
      continue; // erro de rede: tenta de novo
    }
    if (resposta.ok) {
      const { id } = await resposta.json().catch(() => ({}));
      return typeof id === 'string' ? id : 'enviado';
    }
    // 429 e 5xx valem nova tentativa; outros 4xx são erro de configuração e não melhoram repetindo.
    if (resposta.status !== 429 && resposta.status < 500) {
      console.error('lista: Resend recusou', { modelo, status: resposta.status });
      return null;
    }
  }
  console.error('lista: e-mail não enviado', { modelo });
  return null;
}

// ---------- links e tokens ----------

function tokenAleatorio() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256(texto) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function chaveSair(env) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(env.LISTA_SEGREDO), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// Link de sair assinado (HMAC do id): vale para sempre e não precisa ficar guardado.
async function linkSair(env, origem, id) {
  const assinatura = new Uint8Array(await crypto.subtle.sign('HMAC', await chaveSair(env), new TextEncoder().encode(`sair:${id}`)));
  return `${origem}/sair?i=${id}&t=${base64url(assinatura)}`;
}

async function assinaturaSairValida(env, id, token) {
  if (!env.LISTA_SEGREDO || !/^[1-9][0-9]{0,15}$/.test(id) || !TOKEN.test(token)) return false;
  const bytes = Uint8Array.from(atob(token.replace(/-/g, '+').replace(/_/g, '/') + '='), c => c.charCodeAt(0));
  // verify compara em tempo constante.
  return crypto.subtle.verify('HMAC', await chaveSair(env), bytes, new TextEncoder().encode(`sair:${id}`));
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- respostas ----------

async function lerComLimite(request, limite) {
  if (!request.body) return '';
  const leitor = request.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) {
      await leitor.cancel();
      throw new Error('corpo grande demais');
    }
    partes.push(value);
  }
  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    bytes.set(p, pos);
    pos += p.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function json(dados, status = 200, extra = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { ...BASE, 'Content-Security-Policy': CSP_API, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

function irPara(url, caminho) {
  return new Response(null, { status: 303, headers: { ...BASE, 'Content-Security-Policy': CSP_API, Location: `${url.origin}${caminho}` } });
}

// Páginas do Worker: só texto fixo; os valores interpolados já passaram pelas expressões acima
// (token base64url de 43 caracteres, id numérico), então não carregam HTML.
function pagina(titulo, corpo) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#121310"><link rel="icon" href="/symbol.svg" type="image/svg+xml"><title>${titulo}</title><link rel="stylesheet" href="/lista.css"></head><body class="lista-page"><main>${corpo}<a href="/">← Voltar ao Adremai</a></main></body></html>`;
  return new Response(html, {
    headers: { ...BASE, 'Content-Security-Policy': CSP_PAGINA, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
