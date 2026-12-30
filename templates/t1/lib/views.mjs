// Renderização HTML. Todo texto de configuração passa por escape().
import { renderNodes } from "./design.mjs";
import { escape as e } from "./http.mjs";

const A11Y_ICON = `<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="4.5" r="2"/><path d="M5 8.5h14v2h-5v10h-2v-5h-0v5h-2v-10H5z"/></svg>`;

/** Links legais obrigatórios (protegidos no CSS base: o design não consegue escondê-los). */
export function legalLinks(site) {
  return `<nav class="legal-links" aria-label="Privacidade e documentos"><a href="/privacidade">Privacidade</a> <a href="/cookies">Cookies</a>${site.analytics.enabled
    ? ` <a href="/privacidade/preferencias">Preferências de cookies</a>` : ""} <a href="/termos">Termos</a> <a href="/seus-dados">Seus dados</a> <a href="/acessibilidade">Acessibilidade</a></nav>`;
}

/** Espaços reservados do design, preenchidos aqui com HTML seguro. */
export function designSlots(site, { form = "" } = {}) {
  const b = site.business;
  return {
    logo: site.brand?.logoSvg ? `<span class="logo" aria-hidden="true">${site.brand.logoSvg}</span>` : "",
    nome: `<span>${e(b.name)}</span>`,
    legal_links: legalLinks(site),
    contato_email: `<a href="mailto:${e(b.contactEmail)}">${e(b.contactEmail)}</a>`,
    ano: String(new Date().getFullYear()),
    form,
  };
}

/** Início da página (doctype até </head>), igual nos dois layouts; o desenhado acrescenta o CSS do design. */
function pageHead(site, title, analyticsScript, designed) {
  const b = site.business;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title ? `${title} · ${b.name}` : b.name)}</title>
<meta name="description" content="${e(b.tagline)}">
<link rel="stylesheet" href="/app.css">
<link rel="stylesheet" href="/theme.css">
${designed ? '<link rel="stylesheet" href="/site.css">\n' : ""}${analyticsScript}
</head>`;
}

function designedLayout(site, design, { title, body, consentBanner, analyticsScript, kind }) {
  const slots = designSlots(site);
  const inner = kind === "home" ? body : `<div class="${e(design.spec.page.prose_class)}">${body}</div>`;
  return `${pageHead(site, title, analyticsScript, true)}
<body class="site${kind === "admin" ? ` painel-${e(design.spec.painel?.tema ?? "claro")}` : ""}">
<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<header>${renderNodes(design.spec.chrome.header, slots, kind === "home" ? "" : "/")}</header>
${consentBanner}
<main id="conteudo" tabindex="-1">
${inner}
</main>
<footer>${renderNodes(design.spec.chrome.footer, slots, kind === "home" ? "" : "/")}</footer>
</body>
</html>`;
}

export function layout(site, { title, body, consentBanner = "", analyticsScript = "", design = null, kind = "text" }) {
  if (design) return designedLayout(site, design, { title, body, consentBanner, analyticsScript, kind });
  const b = site.business;
  return `${pageHead(site, title, analyticsScript, false)}
<body>
<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<header class="topo">
  <a class="marca" href="/">${site.brand?.logoSvg ? `<span class="logo" aria-hidden="true">${site.brand.logoSvg}</span>` : ""}<span>${e(b.name)}</span></a>
  <nav aria-label="Principal">
    <a href="/">Início</a>
    <a href="/contato">Contato</a>
    <a class="a11y" href="/acessibilidade">${A11Y_ICON}<span>Acessibilidade</span></a>
  </nav>
</header>
${consentBanner}
<main id="conteudo" tabindex="-1">
${body}
</main>
<footer class="rodape">
  <p>${e(b.legalName ?? b.name)}${b.document ? ` · ${e(b.document)}` : ""}${b.address ? ` · ${e(b.address)}` : ""} · <a href="mailto:${e(b.contactEmail)}">${e(b.contactEmail)}</a></p>
  <p><a href="/privacidade">Privacidade</a> · <a href="/cookies">Cookies</a>${site.analytics.enabled ? ` · <a href="/privacidade/preferencias">Preferências de cookies</a>` : ""} · <a href="/termos">Termos</a> · <a href="/seus-dados">Seus dados</a> · <a href="/acessibilidade">Acessibilidade</a></p>
</footer>
</body>
</html>`;
}

const paragraphs = (text) => String(text).split(/\n{2,}/).map((p) => `<p>${e(p)}</p>`).join("");

export function homeBody(site) {
  const p = site.pages;
  return `
  <section class="destaque">
    <h1>${e(p.hero.title)}</h1>
    <p class="subtitulo">${e(p.hero.subtitle)}</p>
    <p><a class="botao" href="/contato">${e(p.hero.cta)}</a></p>
  </section>
  ${p.services.length ? `<section aria-labelledby="servicos"><h2 id="servicos">Serviços</h2><ul class="servicos">${p.services.map((s) =>
    `<li><h3>${e(s.name)}</h3><p>${e(s.description)}</p></li>`).join("")}</ul></section>` : ""}
  ${p.sections.map((s) => `<section><h2>${e(s.title)}</h2>${paragraphs(s.body)}</section>`).join("")}`;
}

export function fieldHtml(f, value = "", error = null) {
  const id = `campo-${f.key}`;
  const err = error ? `<p class="erro" id="${id}-erro">${e(error)}</p>` : "";
  const aria = `${f.required ? " required" : ""}${error ? ` aria-invalid="true" aria-describedby="${id}-erro"` : ""}`;
  const label = `<label for="${id}">${e(f.label)}${f.required ? "" : " <span class=\"opcional\">(opcional)</span>"}</label>`;
  if (f.type === "textarea") return `<div class="campo">${label}<textarea id="${id}" name="${f.key}" rows="5" maxlength="4000"${aria}>${e(value)}</textarea>${err}</div>`;
  if (f.type === "select") {
    const opts = f.options.map((o) => `<option${o === value ? " selected" : ""}>${e(o)}</option>`).join("");
    return `<div class="campo">${label}<select id="${id}" name="${f.key}"${aria}><option value="">Selecione</option>${opts}</select>${err}</div>`;
  }
  const type = { text: "text", email: "email", tel: "tel", date: "date" }[f.type];
  const auto = { email: ' autocomplete="email"', tel: ' autocomplete="tel"' }[f.type] ?? "";
  return `<div class="campo">${label}<input id="${id}" name="${f.key}" type="${type}" value="${e(value)}" maxlength="${f.type === "text" ? 200 : 254}"${auto}${aria}>${err}</div>`;
}

export function contactForm(site, { values = {}, errors = {}, formClass = "" } = {}) {
  const f = site.form;
  return `<form method="post" action="/contato" novalidate${formClass ? ` class="${e(formClass)}"` : ""}>
    ${f.fields.map((x) => fieldHtml(x, values[x.key], errors[x.key])).join("")}
    <div class="armadilha" aria-hidden="true"><label for="website">Não preencha</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
    <p class="finalidade" id="finalidade">${e(f.purposeNotice)} Saiba mais na <a href="/privacidade">política de privacidade</a>.</p>
    <button class="botao" type="submit">${e(f.submitLabel)}</button>
  </form>`;
}

export function contactBody(site, { values = {}, errors = {}, general = null, formClass = "" } = {}) {
  const f = site.form;
  if (formClass) return `
  <h1>${e(f.title)}</h1>
  <p>${e(f.intro)}</p>
  ${general ? `<p class="erro" role="alert">${e(general)}</p>` : ""}
  ${contactForm(site, { values, errors, formClass })}`;
  return `
  <h1>${e(f.title)}</h1>
  <p>${e(f.intro)}</p>
  ${general ? `<p class="erro" role="alert">${e(general)}</p>` : ""}
  <form method="post" action="/contato" novalidate>
    ${f.fields.map((x) => fieldHtml(x, values[x.key], errors[x.key])).join("")}
    <div class="armadilha" aria-hidden="true"><label for="website">Não preencha</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
    <p class="finalidade" id="finalidade">${e(f.purposeNotice)} Saiba mais na <a href="/privacidade">política de privacidade</a>.</p>
    <button class="botao" type="submit">${e(f.submitLabel)}</button>
  </form>`;
}

export function consentBanner() {
  return `
  <aside class="consentimento" aria-labelledby="consentimento-titulo">
    <h2 id="consentimento-titulo">Cookies</h2>
    <p>Usamos um cookie de medição de visitas somente se você aceitar. Os necessários ficam sempre ativos. <a href="/cookies">Saiba mais</a>.</p>
    <form method="post" action="/privacidade/consentimento">
      <button class="botao" name="escolha" value="rejeitar">Rejeitar não necessários</button>
      <button class="botao" name="escolha" value="aceitar">Aceitar todos</button>
      <a class="botao secundario" href="/privacidade/preferencias">Selecionar cookies</a>
    </form>
  </aside>`;
}
