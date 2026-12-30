// App T1: site com captação de pedidos e painel do titular. Runtime versionado do
// template (código da Adremai); o que varia por negócio é configuração e conteúdo.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createSession, endSession, hashPassword, validSession, verifyPassword, SESSION_HOURS } from "./auth.mjs";
import { openDb } from "./db.mjs";
import {
  cookie, escape as e, hmac, parseCookies, parseFrameAncestors, rateLimiter, readForm, safeEqual, sameOrigin, securityHeaders,
} from "./http.mjs";
import { accessibilityHtml, cookiesHtml, POLICY_VERSION, privacyHtml, termsHtml } from "./legal.mjs";
import { siteCss, renderNodes } from "./design.mjs";
import { consentBanner, contactBody, contactForm, designSlots, homeBody, layout } from "./views.mjs";

const DAY = 86_400_000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export function validateSubmission(site, form) {
  const values = {};
  const errors = {};
  for (const f of site.form.fields) {
    const v = String(form[f.key] ?? "").trim();
    values[f.key] = v;
    if (!v) {
      if (f.required) errors[f.key] = `Preencha ${f.label.toLowerCase()}.`;
      continue;
    }
    const max = f.type === "textarea" ? 4000 : f.type === "text" ? 200 : 254;
    if (v.length > max) errors[f.key] = `Use no máximo ${max} caracteres.`;
    else if (f.type === "email" && !EMAIL.test(v)) errors[f.key] = "Informe um e-mail válido, como nome@exemplo.com.";
    else if (f.type === "tel" && !/^[+()\d\s-]{8,20}$/.test(v)) errors[f.key] = "Informe um telefone com DDD.";
    else if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[f.key] = "Informe uma data válida.";
    else if (f.type === "select" && !f.options.includes(v)) errors[f.key] = "Escolha uma das opções.";
  }
  return { values, errors, ok: Object.keys(errors).length === 0 };
}

export function createApp({ dir, site, matrix, dbPath, setupToken = null, now = () => Date.now(), https = false, secret, design = null }) {
  const db = openDb(dbPath);
  const css = readFileSync(join(dir, "public", "app.css"), "utf8");
  // Design próprio (já validado por loadDesign): folha do site e assets servidos pelo próprio site.
  const designCss = design ? siteCss(design) : null;
  const formClass = design?.spec.page.form_class ?? "";
  const contact = (opts = {}) => contactBody(site, { ...opts, formClass });
  const home = () => (design ? renderNodes(design.spec.home, designSlots(site, { form: contactForm(site, { formClass }) })) : homeBody(site));
  const emailField = site.form.fields.find((f) => f.type === "email" && f.required).key;
  const formLimiter = rateLimiter(5, 10 * 60_000);
  const loginLimiter = rateLimiter(10, 15 * 60_000);
  // Segunda barreira (a primeira é o roteador): limite geral por IP, envios por IP, tentativas por conta do titular
  // (ataque distribuído contra a senha) e no link de configuração do painel.
  const generalLimiter = rateLimiter(300, 60_000);
  const postLimiter = rateLimiter(20, 60_000);
  const accountLimiter = rateLimiter(20, 60 * 60_000);
  const setupLimiter = rateLimiter(10, 15 * 60_000);
  const allowedHosts = new Set((process.env.SITE_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean));
  // Moldura só para o painel do Adremai (aba Site): lista fechada vinda da hospedagem.
  const frameAncestors = parseFrameAncestors(process.env.FRAME_ANCESTORS);
  const DUMMY_HASH = hashPassword("senha-inexistente-para-igualar-o-tempo");
  const retentionMs = site.privacy.retentionDays * DAY;
  const accessLogMs = (site.privacy.accessLogRetentionDays ?? 30) * DAY;
  const csrfFor = (sessionToken) => hmac(secret, `csrf:${sessionToken}`);
  const statusKeys = new Set(site.statuses.map((s) => s.key));

  function purge(at = now()) {
    const r = db.prepare("delete from requests where retention_until < ?").run(at);
    const l = db.prepare("delete from access_log where ts < ?").run(at - accessLogMs);
    db.prepare("delete from sessions where expires_at < ?").run(at);
    return { requests: Number(r.changes), accessLog: Number(l.changes) };
  }

  function consentChoice(req) {
    const c = parseCookies(req).consentimento;
    return c === "aceitar" || c === "rejeitar" ? c : null;
  }

  function send(req, res, status, body, { type = "text/html; charset=utf-8", headers = {}, analytics = false } = {}) {
    const scriptSrc = analytics && site.analytics.enabled ? [new URL(site.analytics.scriptUrl).origin] : [];
    res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...securityHeaders({ https, scriptSrc, frameAncestors }), ...headers });
    res.end(body);
  }

  // Página pública: banner só quando há cookie não necessário e o titular ainda não escolheu.
  // O script de medição só é incluído depois de aceite (consentimento controla o carregamento).
  function page(req, res, title, body, status = 200, kind = "text") {
    const choice = consentChoice(req);
    const accepted = site.analytics.enabled && choice === "aceitar";
    const html = layout(site, {
      title, body, design, kind,
      consentBanner: site.analytics.enabled && !choice ? consentBanner() : "",
      analyticsScript: accepted ? `<script src="${e(site.analytics.scriptUrl)}" defer></script>` : "",
    });
    send(req, res, status, html, { analytics: accepted });
  }

  const redirect = (req, res, to, headers = {}) => send(req, res, 303, "", { headers: { Location: to, ...headers } });

  function adminSession(req) {
    const t = parseCookies(req).sessao;
    return validSession(db, t, now()) ? t : null;
  }

  function adminPage(req, res, title, body, sessionToken) {
    const html = layout(site, { title, design, kind: "admin", body: `
      <nav class="painel-nav" aria-label="Painel"><a href="/painel">Pedidos</a> <a href="/painel/direitos">Direitos dos titulares</a> <a href="/painel/exportar.csv">Exportar CSV</a>
      <form method="post" action="/painel/sair" class="inline"><input type="hidden" name="csrf" value="${csrfFor(sessionToken)}"><button class="link">Sair</button></form></nav>
      ${body}` });
    send(req, res, 200, html);
  }

  const statusLabel = (k) => site.statuses.find((s) => s.key === k)?.label ?? k;

  const trusted = (process.env.TRUSTED_CLIENT_IP_HEADER ?? "").toLowerCase();
  function clientIp(req) {
    const h = trusted ? req.headers[trusted] : undefined;
    const v = typeof h === "string" ? h.trim() : "";
    return /^[0-9a-f.:]{3,45}$/i.test(v) ? v : (req.socket.remoteAddress ?? "desconhecido");
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://local");
    const path = url.pathname;
    // Atrás de proxy que sobrescreve o cabeçalho (Fly Proxy: Fly-Client-IP), o IP do visitante vem dele; o servidor só
    // confia no cabeçalho quando TRUSTED_CLIENT_IP_HEADER manda (o app não tem IP público, só o proxy chega nele).
    const ip = clientIp(req);
    // HEAD responde como GET (o Node não envia o corpo).
    const method = req.method === "HEAD" ? "GET" : (req.method ?? "GET");
    res.on("finish", () => {
      // Registro de acesso (Marco Civil, art. 15): sem query string nem corpo.
      try {
        db.prepare("insert into access_log (ts, ip, method, path, status) values (?, ?, ?, ?, ?)").run(now(), ip, method, path.slice(0, 200), res.statusCode);
      } catch { /* banco fechado no encerramento */ }
    });

    if (method === "GET" && path === "/healthz") return send(req, res, 200, JSON.stringify({ ok: true }), { type: "application/json" });
    if (method !== "GET" && method !== "POST") return send(req, res, 405, "Método não permitido.", { type: "text/plain; charset=utf-8", headers: { Allow: "GET, HEAD, POST" } });
    if ((req.url ?? "").length > 2048) return send(req, res, 414, "Endereço longo demais.", { type: "text/plain; charset=utf-8" });
    if (allowedHosts.size && !allowedHosts.has(String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, ""))) {
      return send(req, res, 421, "Endereço não atendido por este site.", { type: "text/plain; charset=utf-8" });
    }
    if (generalLimiter(ip, now()) || (method === "POST" && postLimiter(ip, now()))) {
      return send(req, res, 429, "Muitos acessos em pouco tempo. Aguarde um minuto.", { type: "text/plain; charset=utf-8", headers: { "Retry-After": "60" } });
    }
    if (method === "GET" && path === "/app.css") return send(req, res, 200, css, { type: "text/css; charset=utf-8" });
    if (method === "GET" && path === "/theme.css") {
      const t = site.theme;
      const br = site.brand ?? {};
      const fonts = `${br.headingFont ? `--fonte-titulo:${br.headingFont};` : ""}${br.bodyFont ? `--fonte-texto:${br.bodyFont};` : ""}`;
      return send(req, res, 200, `:root{--primaria:${t.primary};--primaria-texto:${t.primaryText};--fundo:${t.background};--texto:${t.text};--acento:${t.accent};${fonts}}`,
        { type: "text/css; charset=utf-8" });
    }
    if (method === "GET" && path === "/site.css" && designCss) return send(req, res, 200, designCss, { type: "text/css; charset=utf-8" });
    if (method === "GET" && path.startsWith("/assets/") && design) {
      const a = design.assets.get(path.slice(8));
      if (!a) return send(req, res, 404, "Não encontrado.", { type: "text/plain; charset=utf-8" });
      res.writeHead(200, { "Content-Type": a.mediaType, "Cache-Control": "public, max-age=31536000, immutable", ...securityHeaders({ https, frameAncestors }) });
      return res.end(a.data);
    }
    if (method === "GET" && path === "/") return page(req, res, null, home(), 200, "home");
    if (method === "GET" && path === "/contato") return page(req, res, site.form.title, contact());
    if (method === "GET" && path === "/contato/enviado") return page(req, res, "Pedido enviado", `<h1>Pedido enviado</h1><p>${e(site.form.successMessage)}</p>`);
    if (method === "GET" && path === "/privacidade") return page(req, res, "Privacidade", privacyHtml(site, matrix));
    if (method === "GET" && path === "/cookies") return page(req, res, "Cookies", cookiesHtml(site));
    if (method === "GET" && path === "/termos") return page(req, res, "Termos", termsHtml(site));
    if (method === "GET" && path === "/acessibilidade") return page(req, res, "Acessibilidade", accessibilityHtml(site));

    if (method === "POST" && path === "/contato") {
      if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
      if (formLimiter(ip, now())) return page(req, res, site.form.title, contact({ general: "Muitos envios em pouco tempo. Tente de novo em alguns minutos." }), 429);
      const form = await readForm(req);
      if (!form) return send(req, res, 400, "Envio inválido.", { type: "text/plain; charset=utf-8" });
      // Armadilha para robôs: resposta igual à de sucesso, nada é gravado.
      if (form.website) return redirect(req, res, "/contato/enviado");
      const v = validateSubmission(site, form);
      if (!v.ok) return page(req, res, site.form.title, contact({ values: v.values, errors: v.errors, general: "Revise os campos destacados." }), 400);
      const at = now();
      db.prepare("insert into requests (id, created_at, updated_at, status, email, fields, retention_until) values (?, ?, ?, ?, ?, ?, ?)")
        .run(randomUUID(), at, at, site.statuses[0].key, v.values[emailField].toLowerCase(), JSON.stringify(v.values), at + retentionMs);
      return redirect(req, res, "/contato/enviado");
    }

    if (path === "/seus-dados") {
      if (method === "GET") {
        return page(req, res, "Seus dados", `
          <h1>Seus dados</h1>
          <p>Peça acesso, correção ou eliminação dos dados que você enviou. Responderemos pelo e-mail informado.</p>
          <form method="post" action="/seus-dados">
            <div class="campo"><label for="tipo">O que você quer?</label>
              <select id="tipo" name="tipo" required><option value="acesso">Acessar meus dados</option><option value="correcao">Corrigir meus dados</option><option value="eliminacao">Eliminar meus dados</option><option value="revogacao">Revogar consentimento</option></select></div>
            <div class="campo"><label for="email-direitos">E-mail usado no envio</label><input id="email-direitos" name="email" type="email" required autocomplete="email"></div>
            <div class="campo"><label for="detalhes">Detalhes <span class="opcional">(opcional)</span></label><textarea id="detalhes" name="detalhes" rows="3" maxlength="1000"></textarea></div>
            <div class="armadilha" aria-hidden="true"><label for="website">Não preencha</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
            <button class="botao" type="submit">Enviar pedido</button>
          </form>`);
      }
      if (method === "POST") {
        if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
        if (formLimiter(`direitos:${ip}`, now())) return send(req, res, 429, "Muitos pedidos. Tente mais tarde.", { type: "text/plain; charset=utf-8" });
        const form = await readForm(req);
        const kind = ["acesso", "correcao", "eliminacao", "revogacao"].includes(form?.tipo) ? form.tipo : null;
        const email = String(form?.email ?? "").trim().toLowerCase();
        if (form?.website) return page(req, res, "Pedido registrado", `<h1>Pedido registrado</h1><p>Recebemos seu pedido. A resposta virá pelo e-mail informado.</p>`);
        if (!kind || !EMAIL.test(email)) return send(req, res, 400, "Pedido inválido.", { type: "text/plain; charset=utf-8" });
        db.prepare("insert into rights_requests (id, created_at, kind, email, details) values (?, ?, ?, ?, ?)")
          .run(randomUUID(), now(), kind, email, String(form.detalhes ?? "").slice(0, 1000));
        return page(req, res, "Pedido registrado", `<h1>Pedido registrado</h1><p>Recebemos seu pedido. A resposta virá pelo e-mail informado.</p>`);
      }
    }

    if (site.analytics.enabled && method === "POST" && path === "/privacidade/consentimento") {
      if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
      const form = await readForm(req);
      const choice = form?.escolha === "aceitar" ? "aceitar" : "rejeitar";
      db.prepare("insert into consent_log (id, ts, choice, policy_version) values (?, ?, ?, ?)").run(randomUUID(), now(), choice, POLICY_VERSION);
      return redirect(req, res, req.headers.referer && sameOrigin(req) ? new URL(req.headers.referer).pathname : "/",
        { "Set-Cookie": cookie("consentimento", choice, { maxAge: 365 * 86400, secure: https }) });
    }
    if (site.analytics.enabled && method === "GET" && path === "/privacidade/preferencias") {
      const choice = consentChoice(req);
      return page(req, res, "Preferências de cookies", `
        <h1>Preferências de cookies</h1>
        <p>Escolha atual: <strong>${choice === "aceitar" ? "medição de visitas permitida" : "somente necessários"}</strong>. Você pode mudar a qualquer momento.</p>
        <form method="post" action="/privacidade/consentimento">
          <button class="botao" name="escolha" value="rejeitar">Somente necessários</button>
          <button class="botao" name="escolha" value="aceitar">Permitir medição de visitas</button>
        </form>`);
    }

    // --- Painel do titular -------------------------------------------------
    if (path.startsWith("/painel")) {
      const hasOwner = !!db.prepare("select 1 from owner").get();
      if (path === "/painel/configurar") {
        const tk = method === "GET" ? url.searchParams.get("token") : null;
        if (hasOwner || !setupToken) return send(req, res, 404, "Não encontrado.", { type: "text/plain; charset=utf-8" });
        if (setupLimiter(ip, now())) return send(req, res, 429, "Muitas tentativas. Aguarde.", { type: "text/plain; charset=utf-8", headers: { "Retry-After": "900" } });
        if (method === "GET") {
          if (!safeEqual(tk ?? "", setupToken)) return send(req, res, 403, "Link de configuração inválido.", { type: "text/plain; charset=utf-8" });
          return page(req, res, "Configurar painel", `
            <h1>Configurar acesso ao painel</h1>
            <form method="post" action="/painel/configurar">
              <input type="hidden" name="token" value="${e(tk)}">
              <div class="campo"><label for="email-dono">Seu e-mail</label><input id="email-dono" name="email" type="email" required autocomplete="email"></div>
              <div class="campo"><label for="senha-nova">Senha (mínimo de 10 caracteres)</label><input id="senha-nova" name="senha" type="password" minlength="10" required autocomplete="new-password"></div>
              <button class="botao" type="submit">Salvar</button>
            </form>`);
        }
        if (method === "POST") {
          if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
          const form = await readForm(req);
          if (!form || !safeEqual(form.token ?? "", setupToken)) return send(req, res, 403, "Link de configuração inválido.", { type: "text/plain; charset=utf-8" });
          if (!EMAIL.test(form.email ?? "") || String(form.senha ?? "").length < 10) return send(req, res, 400, "E-mail ou senha inválidos.", { type: "text/plain; charset=utf-8" });
          db.prepare("insert into owner (id, email, pass, created_at) values (1, ?, ?, ?)").run(form.email.toLowerCase(), hashPassword(form.senha), now());
          return redirect(req, res, "/painel/entrar");
        }
      }
      if (path === "/painel/entrar") {
        if (method === "GET") {
          return page(req, res, "Entrar no painel", `
            <h1>Entrar no painel</h1>
            <form method="post" action="/painel/entrar">
              <div class="campo"><label for="email-login">E-mail</label><input id="email-login" name="email" type="email" required autocomplete="email"></div>
              <div class="campo"><label for="senha-login">Senha</label><input id="senha-login" name="senha" type="password" required autocomplete="current-password"></div>
              <button class="botao" type="submit">Entrar</button>
            </form>`);
        }
        if (method === "POST") {
          if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
          if (loginLimiter(ip, now())) return send(req, res, 429, "Muitas tentativas. Aguarde.", { type: "text/plain; charset=utf-8" });
          const form = await readForm(req);
          const owner = db.prepare("select email, pass from owner").get();
          const email = String(form?.email ?? "").toLowerCase().slice(0, 254);
          if (accountLimiter(`conta:${email}`, now())) return send(req, res, 429, "Muitas tentativas para esta conta. Aguarde.", { type: "text/plain; charset=utf-8" });
          // Sempre roda o scrypt: o tempo da resposta não revela se o e-mail é o do titular.
          const match = !!owner && email === owner.email;
          const ok = verifyPassword(String(form?.senha ?? ""), match ? owner.pass : DUMMY_HASH) && match && !!form;
          if (!ok) return send(req, res, 401, "E-mail ou senha incorretos.", { type: "text/plain; charset=utf-8" });
          const t = createSession(db, now());
          return redirect(req, res, "/painel", { "Set-Cookie": cookie("sessao", t, { maxAge: SESSION_HOURS * 3600, path: "/painel", sameSite: "Strict", secure: https }) });
        }
      }

      const session = adminSession(req);
      if (!session) return redirect(req, res, "/painel/entrar");
      let form = null;
      if (method === "POST") {
        if (!sameOrigin(req)) return send(req, res, 403, "Origem recusada.", { type: "text/plain; charset=utf-8" });
        form = await readForm(req);
        if (!form || !safeEqual(form.csrf ?? "", csrfFor(session))) return send(req, res, 403, "Requisição recusada (CSRF).", { type: "text/plain; charset=utf-8" });
      }
      const csrf = `<input type="hidden" name="csrf" value="${csrfFor(session)}">`;

      if (method === "POST" && path === "/painel/sair") {
        endSession(db, session);
        return redirect(req, res, "/", { "Set-Cookie": cookie("sessao", "", { maxAge: 0, path: "/painel", sameSite: "Strict", secure: https }) });
      }
      if (method === "GET" && path === "/painel") {
        const filter = url.searchParams.get("estado");
        const rows = (filter && statusKeys.has(filter)
          ? db.prepare("select * from requests where status = ? order by created_at desc").all(filter)
          : db.prepare("select * from requests order by created_at desc").all());
        const items = rows.map((r) => {
          const f = JSON.parse(r.fields);
          return `<tr><td><a href="/painel/pedido/${e(r.id)}">${e(new Date(r.created_at).toISOString().slice(0, 16).replace("T", " "))}</a></td><td>${e(r.email)}</td><td>${e(statusLabel(r.status))}</td><td>${e(Object.values(f).join(" · ").slice(0, 80))}</td></tr>`;
        }).join("");
        return adminPage(req, res, "Pedidos", `
          <h1>Pedidos</h1>
          <p>${rows.length} pedido(s). Filtrar: ${site.statuses.map((s) => `<a href="/painel?estado=${e(s.key)}">${e(s.label)}</a>`).join(" · ")} · <a href="/painel">todos</a></p>
          <table><caption>Pedidos recebidos</caption><thead><tr><th scope="col">Recebido</th><th scope="col">E-mail</th><th scope="col">Estado</th><th scope="col">Resumo</th></tr></thead><tbody>${items}</tbody></table>`, session);
      }
      const m = path.match(/^\/painel\/pedido\/([0-9a-f-]{36})(\/(status|excluir))?$/);
      if (m) {
        const r = db.prepare("select * from requests where id = ?").get(m[1]);
        if (!r) return send(req, res, 404, "Pedido não encontrado.", { type: "text/plain; charset=utf-8" });
        if (method === "POST" && m[3] === "status") {
          if (!statusKeys.has(form.estado)) return send(req, res, 400, "Estado inválido.", { type: "text/plain; charset=utf-8" });
          const at = now();
          db.prepare("update requests set status = ?, notes = ?, updated_at = ?, retention_until = ? where id = ?")
            .run(form.estado, String(form.notas ?? r.notes).slice(0, 2000), at, at + retentionMs, r.id);
          return redirect(req, res, `/painel/pedido/${r.id}`);
        }
        if (method === "POST" && m[3] === "excluir") {
          db.prepare("delete from requests where id = ?").run(r.id);
          return redirect(req, res, "/painel");
        }
        if (method === "GET" && !m[2]) {
          const f = JSON.parse(r.fields);
          const dl = site.form.fields.map((x) => `<dt>${e(x.label)}</dt><dd>${e(f[x.key] ?? "")}</dd>`).join("");
          return adminPage(req, res, "Pedido", `
            <h1>Pedido</h1><dl>${dl}</dl>
            <form method="post" action="/painel/pedido/${e(r.id)}/status">${csrf}
              <div class="campo"><label for="estado">Estado</label><select id="estado" name="estado">${site.statuses.map((s) => `<option value="${e(s.key)}"${s.key === r.status ? " selected" : ""}>${e(s.label)}</option>`).join("")}</select></div>
              <div class="campo"><label for="notas">Anotações internas</label><textarea id="notas" name="notas" rows="3" maxlength="2000">${e(r.notes)}</textarea></div>
              <button class="botao" type="submit">Salvar</button></form>
            <form method="post" action="/painel/pedido/${e(r.id)}/excluir">${csrf}<button class="botao perigo" type="submit">Excluir pedido</button></form>`, session);
        }
      }
      if (method === "GET" && path === "/painel/exportar.csv") {
        const rows = db.prepare("select * from requests order by created_at").all();
        const cols = site.form.fields.map((x) => x.key);
        const q = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
        // Neutraliza fórmulas em planilhas (=, +, -, @).
        const cell = (s) => q(/^[=+\-@]/.test(String(s ?? "")) ? `'${s}` : s);
        const csv = ["recebido,estado," + cols.join(","), ...rows.map((r) => {
          const f = JSON.parse(r.fields);
          return [new Date(r.created_at).toISOString(), r.status, ...cols.map((c) => f[c])].map(cell).join(",");
        })].join("\n");
        return send(req, res, 200, csv, { type: "text/csv; charset=utf-8", headers: { "Content-Disposition": 'attachment; filename="pedidos.csv"' } });
      }
      if (method === "GET" && path === "/painel/direitos") {
        const rows = db.prepare("select * from rights_requests order by created_at desc").all();
        const items = rows.map((r) => `<li><strong>${e(r.kind)}</strong> · ${e(r.email)} · ${e(new Date(r.created_at).toISOString().slice(0, 10))} · ${e(r.status)}${r.outcome ? ` (${e(r.outcome)})` : ""}
          ${r.status === "aberto" ? `<form method="post" action="/painel/direitos/${e(r.id)}" class="inline">${csrf}
            ${r.kind === "eliminacao" ? `<button class="botao perigo" name="acao" value="eliminar">Eliminar dados deste e-mail</button>` : ""}
            <button class="botao" name="acao" value="concluir">Marcar como atendido</button></form>` : ""}</li>`).join("");
        return adminPage(req, res, "Direitos dos titulares", `<h1>Pedidos de direitos dos titulares</h1><p>Prazo de resposta: atenda o quanto antes e registre aqui.</p><ul>${items || "<li>Nenhum pedido.</li>"}</ul>`, session);
      }
      const d = path.match(/^\/painel\/direitos\/([0-9a-f-]{36})$/);
      if (d && method === "POST") {
        const r = db.prepare("select * from rights_requests where id = ? and status = 'aberto'").get(d[1]);
        if (!r) return send(req, res, 404, "Pedido não encontrado.", { type: "text/plain; charset=utf-8" });
        let outcome = "atendido";
        if (form.acao === "eliminar") {
          const n = db.prepare("delete from requests where email = ?").run(r.email).changes;
          outcome = `${n} registro(s) eliminado(s)`;
        }
        db.prepare("update rights_requests set status = 'atendido', handled_at = ?, outcome = ? where id = ?").run(now(), outcome, r.id);
        return redirect(req, res, "/painel/direitos");
      }
      return send(req, res, 404, "Não encontrado.", { type: "text/plain; charset=utf-8" });
    }

    return page(req, res, "Não encontrado", "<h1>Página não encontrada</h1><p><a href=\"/\">Voltar ao início</a></p>", 404);
  }

  return {
    db, purge,
    async handler(req, res) {
      try {
        await handle(req, res);
      } catch (err) {
        console.error("[erro]", err instanceof Error ? err.message : err);
        if (!res.headersSent) send(req, res, 500, "Erro interno.", { type: "text/plain; charset=utf-8" });
      }
    },
  };
}

