// Página inicial pública do app (quem não entrou vê isto em /). Texto e estrutura da landing de adremai.com
// (identidade v2, ADR 0037), com a lista de pré-lançamento trocada por entrar, começar e os planos.
// Os preços vêm do catálogo (src/lib/billing/catalog.ts); os benefícios seguem D35 (só o que funciona).
import { FREE_COMPANIES, PLANS, brlShort, monthlyEquivalent, planFeatures } from "@/lib/billing/catalog";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const DESCRIPTION = "O Adremai é seu cofundador de IA. Cria a marca e o site da sua empresa e continua trabalhando por ela todos os dias.";

function plansSection(): string {
  const cards = PLANS.map((p) => `
    <article class="plano${p.highlight ? " destaque" : ""}">
      <header><h3>${esc(p.name)}</h3>${p.highlight ? '<span class="mono selo">Recomendado</span>' : ""}</header>
      <p class="frase">${esc(p.tagline)}</p>
      <p class="preco"><span class="valor">${esc(brlShort(p.monthlyCents))}</span><span class="mono">/mês</span></p>
      <p class="anual mono">ou ${esc(brlShort(monthlyEquivalent(p)))}/mês no anual</p>
      <ul>${planFeatures(p).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
      <a class="plano-cta" href="/entrar?modo=criar">Começar <span aria-hidden="true">→</span></a>
    </article>`).join("");
  return `
<section id="planos" class="block wrap" aria-labelledby="planos-titulo">
  <div class="head"><span class="num">03</span><h2 id="planos-titulo">Comece grátis. <em>Assine quando quiser mais.</em></h2></div>
  <div class="gratis">
    <span class="mono">Sem cartão</span>
    <p><strong>${FREE_COMPANIES === 1 ? "A primeira empresa" : `As primeiras ${FREE_COMPANIES} empresas`} sai de graça:</strong> nome, identidade visual, documentos da marca e o site no ar. A assinatura entra quando você quer que seu cofundador continue trabalhando: tarefas, rotinas, posts e mais empresas.</p>
  </div>
  <div class="planos">${cards}
  </div>
  <p class="creditos">Cada plano traz créditos por mês. Um post no X custa 1 crédito; tarefas e rotinas mostram o preço antes de começar. Precisa de mais? Pacotes avulsos a partir de R$ 59. Cancele quando quiser.</p>
</section>`;
}

export function landingHtml(): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#121310">
<title>Adremai · Enquanto você vive, seu cofundador trabalha</title>
<meta name="description" content="${esc(DESCRIPTION)}">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/lp/symbol.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/lp/logo.png">
<link rel="stylesheet" href="/lp/brand.css"><link rel="stylesheet" href="/lp/edition.css"><link rel="stylesheet" href="/lp/app.css">
<script defer src="/lp/motion.js"></script></head><body id="inicio">
<header class="top"><div class="top-in"><a class="brand" href="#inicio" aria-label="Adremai, início"><img src="/lp/marca.png" alt="Adremai" width="118" height="29"></a><nav aria-label="Seções"><a href="#noite">O turno</a><a href="#painel">O painel</a><a href="#planos">Planos</a></nav><a class="entrar mono" href="/entrar">Entrar</a></div></header>
<main>
<section class="hero wrap" aria-labelledby="titulo">
  <p class="kicker mono">Seu cofundador de IA</p>
  <h1 id="titulo">Enquanto você vive,<br><em>seu cofundador <i>trabalha.</i></em></h1>
  <p class="sub">O Adremai cria sua marca e seu site. No dia a dia, <strong>encontra potenciais clientes, entra em contato pelo e-mail da empresa</strong>, responde mensagens e publica no X. Tudo isso por conta própria.</p>
  <a class="cta" href="/entrar?modo=criar">Criar minha empresa grátis <span aria-hidden="true">↗</span></a>
  <div class="horizon" aria-hidden="true"><span class="label left mono">23:11 · você encerra o dia</span><span class="label right mono">07:00 · veja o que avançou</span><div class="ponto"></div><div class="line"></div></div>
</section>
<div class="facts"><div class="wrap"><div class="fact"><span class="mono">Prospecção e e-mail</span><p><strong>Do primeiro contato à resposta.</strong> O Adremai procura quem pode comprar de você, escreve e envia a primeira mensagem pelo e-mail da sua empresa. Quando alguém responde ou chega uma nova consulta, ele mesmo dá retorno.</p></div><div class="fact"><span class="mono">Marca e site</span><p><strong>Seu site no ar, com editor incluso.</strong> Você conta a ideia numa conversa de cerca de 20 minutos. O Adremai pesquisa o mercado, cria o nome e a identidade visual e publica o site. Você pode editar a página quando quiser.</p></div><div class="fact"><span class="mono">Redes sociais</span><p><strong>Sua empresa publica no X.</strong> O Adremai escreve e publica os posts automaticamente no perfil da empresa. A publicação automática no Instagram e no LinkedIn chega em breve.</p></div></div></div>

<section id="noite" class="block wrap" aria-labelledby="noite-titulo">
  <div class="intro"><div class="head"><span class="num">01</span><h2 id="noite-titulo">O turno <em>da noite</em></h2></div>
  <p class="lede">Toda noite, o Adremai retoma as tarefas e rotinas da sua empresa.</p>
  <canvas class="clock" width="600" height="600" aria-hidden="true"></canvas></div><div class="night">
  <p class="lede"><strong>Neste exemplo, uma startup fictícia vende um sistema de reservas de mesas para restaurantes.</strong> Acompanhe como o Adremai trabalharia para ela durante uma noite.</p>
    <div class="night-head mono"><span>Exemplo fictício · software para restaurantes</span><span>23:11 → 07:00</span></div>
    <ol><li><time>23:11</time><span class="tag mono">Prioridade</span><h3>Chegar a mais restaurantes</h3><p>A equipe encerra o dia com uma meta para a semana. Quer apresentar seu sistema de reservas a restaurantes independentes.</p></li><li><time>23:31</time><span class="tag mono">Prospecção</span><h3>Quem ainda faz tudo por telefone?</h3><p>O Adremai encontra restaurantes que recebem reservas por telefone e procura o contato comercial de cada um.</p></li><li><time>00:47</time><span class="tag mono">Primeiro contato</span><h3>O convite sai pelo e-mail da startup</h3><p>Ele escreve para cada restaurante, apresenta o sistema e convida o responsável a conhecer o produto.</p></li><li><time>02:30</time><span class="tag mono">Caixa de entrada</span><h3>Uma dúvida de ontem ganha resposta</h3><p>Uma gerente quer saber se pode testar o sistema em duas unidades. O Adremai consulta as condições do teste e responde por e-mail.</p></li><li><time>04:15</time><span class="tag mono">Pesquisa</span><h3>Como a concorrência cobra?</h3><p>Ele compara os preços de outros sistemas de reservas e salva as fontes nos documentos da empresa.</p></li><li><time>05:40</time><span class="tag mono">Publicação no X</span><h3>Uma dúvida vira post</h3><p>O Adremai publica no perfil da startup um passo a passo para gerenciar as reservas de duas unidades.</p></li><li><time>07:00</time><span class="tag mono">Painel</span><h3>A equipe retoma a conversa</h3><p>O dono de um restaurante pediu uma demonstração. No painel, a equipe vê o pedido e o que já foi conversado.</p></li></ol>
  </div>
</section>

<section id="painel" class="block wrap" aria-labelledby="painel-titulo">
  <div class="head"><span class="num">02</span><h2 id="painel-titulo">O que avançou <em>e o que vem agora</em></h2></div>
  <div class="panel">
    <div class="dash" role="img" aria-label="Painel da startup fictícia de software para restaurantes com convites enviados, e-mail respondido, pesquisa salva, post publicado e uma demonstração a agendar.">
      <div class="dash-head"><h3>Resumo do turno da startup</h3><span class="mono">Exemplo fictício · software para restaurantes · 07:00</span></div>
      <ul><li><span>Convites para restaurantes</span><span class="st mono">Enviados ✓</span></li><li><span>Dúvida sobre o teste</span><span class="st mono">Respondida ✓</span></li><li><span>Comparativo de preços</span><span class="st mono">Salvo ✓</span></li><li><span>Post no X</span><span class="st mono">Publicado ✓</span></li><li><span>Agendar a demonstração</span><span class="st mono">A seguir</span></li></ul>
    </div>
    <div class="panel-copy">
<p>De manhã, você já sabe <strong>quem respondeu, o que foi publicado e o que precisa da sua atenção.</strong></p>
<p>Ao longo do dia, acompanhe as tarefas em curso, consulte as pesquisas e ajuste o plano da empresa.</p>
<div class="who"><span class="mono">Converse com o Adremai</span><p>Nesse exemplo, a equipe poderia pedir “Procure só restaurantes da nossa cidade”. O Adremai ajustaria a busca para os próximos contatos.</p></div>
</div></div></section>
${plansSection()}
<section id="comecar" aria-labelledby="comecar-titulo">
  <div class="comecar-copy">
    <small class="mono">Da ideia à empresa no ar</small>
    <h2 id="comecar-titulo"><span>O que você deixaria</span><em>com o Adremai?</em></h2>
    <p>Conte a ideia, ou deixe seu cofundador ter uma. A marca e o site saem de graça.</p>
    <a class="cta" href="/entrar?modo=criar">Criar minha empresa grátis <span aria-hidden="true">↗</span></a>
    <p class="ja">Já tem conta? <a href="/entrar">Entrar</a></p>
  </div>
</section></main>
<footer><div class="wrap foot">
  <div><img src="/lp/marca.png" alt="Adremai" width="112" height="27"><p class="tag">Seu cofundador de IA.</p></div>
  <div class="mono"><a href="/legal/termos">Termos</a> · <a href="/legal/privacidade">Privacidade</a> · <a href="#inicio">Voltar ao início ↑</a></div>
</div></footer></body></html>`;
}
