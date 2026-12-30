// Testes do app T1 (node:test). Usam a configuração do pacote (config/) ou, no
// repositório da Adremai, o fixture de homologação do template.
import { strict as assert } from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createApp, validateSubmission } from "../lib/app.mjs";
import { contrast, validateConfig, validateMatrix } from "../lib/config.mjs";
import { parseFrameAncestors, securityHeaders } from "../lib/http.mjs";
import { loadDesign } from "../lib/design.mjs";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfgDir = existsSync(join(dir, "config", "site.json")) ? join(dir, "config") : join(dir, "test", "fixture");
const baseSite = JSON.parse(readFileSync(join(cfgDir, "site.json"), "utf8"));
const matrix = JSON.parse(readFileSync(join(cfgDir, "data-matrix.json"), "utf8"));
const clone = (x) => JSON.parse(JSON.stringify(x));
const emailKey = baseSite.form.fields.find((f) => f.type === "email" && f.required).key;
const valid = () => Object.fromEntries(baseSite.form.fields.map((f) => [f.key,
  f.type === "email" ? "ana@exemplo.com" : f.type === "tel" ? "(11) 91234-5678" : f.type === "date" ? "2030-01-01" : f.type === "select" ? f.options[0] : "texto"]));

async function boot(site, opts = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "t1-"));
  let clock = opts.now ?? Date.now();
  const app = createApp({ dir, site, matrix, dbPath: join(tmp, "app.db"), setupToken: "token-setup", now: () => clock, secret: "s", design: opts.design ?? null });
  const server = createServer(app.handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const jar = new Map();
  const http = async (path, { method = "GET", form, origin = base } = {}) => {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") };
    if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; if (origin) headers.origin = origin; }
    const res = await fetch(base + path, { method, headers, body: form ? new URLSearchParams(form).toString() : undefined, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(";")[0].split("="); if (/Max-Age=0/.test(c)) jar.delete(k); else jar.set(k, v); }
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  const login = async () => {
    await http("/painel/configurar", { method: "POST", form: { token: "token-setup", email: "dono@exemplo.com", senha: "senha-forte-123" } });
    await http("/painel/entrar", { method: "POST", form: { email: "dono@exemplo.com", senha: "senha-forte-123" } });
  };
  return { app, http, login, base, tick: (ms) => { clock += ms; }, close: () => { server.close(); app.db.close(); rmSync(tmp, { recursive: true, force: true }); } };
}

async function withApp(site, opts, fn) {
  const t = await boot(site, opts);
  try {
    await fn(t);
  } finally {
    t.close();
  }
}

describe("moldura só para o painel do Adremai", () => {
  it("aceita só origens https e localhost; descarta caminho, curinga, esquema estranho e excesso", () => {
    assert.deepEqual(parseFrameAncestors("https://app.adremai.com http://localhost:3000, http://127.0.0.1:3001"),
      ["https://app.adremai.com", "http://localhost:3000", "http://127.0.0.1:3001"]);
    assert.deepEqual(parseFrameAncestors("https://evil.example/path *  'self' javascript:alert(1) http://evil.example data: https://*.x.com"), []);
    assert.deepEqual(parseFrameAncestors(undefined), []);
    assert.equal(parseFrameAncestors(Array.from({ length: 9 }, (_, i) => `https://a${i}.example.com`).join(" ")).length, 5);
  });
  it("sem origem válida: frame-ancestors 'none' e X-Frame-Options DENY; com origem: só ela, sem X-Frame-Options", () => {
    const closed = securityHeaders({ https: true });
    assert.match(closed["Content-Security-Policy"], /frame-ancestors 'none'/);
    assert.equal(closed["X-Frame-Options"], "DENY");
    const open = securityHeaders({ https: true, frameAncestors: ["https://app.adremai.com"] });
    assert.match(open["Content-Security-Policy"], /frame-ancestors https:\/\/app\.adremai\.com;/);
    assert.equal(open["X-Frame-Options"], undefined);
  });
});

describe("configuração", () => {
  it("marca opcional: símbolo no cabeçalho e fontes no tema; SVG perigoso recusado", async () => {
    const s = clone(baseSite);
    s.brand = { logoSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle cx="4" cy="4" r="3" fill="#123456"/></svg>', headingFont: '"Space Grotesk", system-ui, sans-serif', bodyFont: '"Inter", system-ui, sans-serif' };
    validateConfig(s);
    await withApp(s, {}, async ({ http }) => {
      const home = await http("/");
      assert.match(home.text, /<span class="logo" aria-hidden="true"><svg xmlns/);
      assert.match((await http("/theme.css")).text, /--fonte-titulo:"Space Grotesk", system-ui, sans-serif;/);
    });
    for (const bad of ['<svg viewBox="0 0 1 1"><script>x</script></svg>', '<svg viewBox="0 0 1 1" onload="x()"/>', '<svg viewBox="0 0 1 1"><image href="https://x.io/a.png"/></svg>']) {
      assert.throws(() => validateConfig({ ...clone(baseSite), brand: { logoSvg: bad } }), /brand.logoSvg/);
    }
    assert.throws(() => validateConfig({ ...clone(baseSite), brand: { headingFont: "x;}body{display:none" } }), /brand.headingFont/);
  });
  it("aceita a configuração do pacote", () => { validateConfig(clone(baseSite)); validateMatrix(matrix); });
  it("recusa contraste insuficiente (acessibilidade)", () => {
    const s = clone(baseSite); s.theme.text = "#cccccc"; s.theme.background = "#ffffff";
    assert.throws(() => validateConfig(s), /contraste/);
    assert.ok(contrast("#111827", "#ffffff") > 4.5);
  });
  it("exige campo de e-mail obrigatório e recusa chaves reservadas", () => {
    const s = clone(baseSite); s.form.fields = s.form.fields.filter((f) => f.type !== "email");
    assert.throws(() => validateConfig(s), /e-mail obrigatório/);
    const r = clone(baseSite); r.form.fields.push({ key: "website", label: "x", type: "text", required: false });
    assert.throws(() => validateConfig(r), /reservada/);
  });
  it("recusa matriz sem base legal", () => {
    const m = clone(matrix); delete m[0].base_legal;
    assert.throws(() => validateMatrix(m), /base_legal/);
  });
});

describe("site público", () => {
  let t;
  before(async () => { t = await boot(clone(baseSite)); });
  after(() => t.close());

  it("páginas públicas com cabeçalhos de segurança e sem cookies", async () => {
    const r = await t.http("/");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.getSetCookie().length, 0);
    assert.match(r.text, /<html lang="pt-BR">/);
  });

  it("conteúdo da configuração é escapado (nunca HTML)", async () => {
    const s = clone(baseSite); s.pages.hero.title = '<script>alert(1)</script>';
    await withApp(s, {}, async (x) => {
      const r = await x.http("/");
      assert.ok(!r.text.includes("<script>alert(1)</script>"));
      assert.ok(r.text.includes("&lt;script&gt;"));
    });
  });

  it("envio válido é gravado; inválido mostra erro acessível; robô não grava", async () => {
    assert.equal((await t.http("/contato", { method: "POST", form: valid() })).status, 303);
    const bad = await t.http("/contato", { method: "POST", form: { ...valid(), [emailKey]: "x" } });
    assert.equal(bad.status, 400);
    assert.match(bad.text, /aria-invalid="true"/);
    await t.http("/contato", { method: "POST", form: { ...valid(), [emailKey]: "robo@exemplo.com", website: "spam" } });
    const rows = t.app.db.prepare("select email from requests").all().map((r) => r.email);
    assert.deepEqual(rows, ["ana@exemplo.com"]);
  });

  it("envio de outra origem é recusado", async () => {
    assert.equal((await t.http("/contato", { method: "POST", form: valid(), origin: "https://atacante.example" })).status, 403);
  });

  it("registro de acesso sem query string nem conteúdo do formulário", async () => {
    await t.http("/?email=segredo@exemplo.com");
    const logs = t.app.db.prepare("select path from access_log").all().map((r) => r.path);
    assert.ok(logs.includes("/"));
    assert.ok(logs.every((p) => !p.includes("segredo")));
  });

  it("política de privacidade lista exatamente as categorias da matriz e o aviso de rascunho", async () => {
    const r = await t.http("/privacidade");
    for (const row of matrix) assert.ok(r.text.includes(row.categoria.replace(/&/g, "&amp;")), row.categoria);
    assert.match(r.text, /aviso-rascunho/);
    assert.ok(r.text.includes(baseSite.privacy.contactEmail));
  });
});

describe("painel, direitos e retenção", () => {
  it("painel exige login; configuração inicial só com token; CSRF obrigatório", async () => {
    await withApp(clone(baseSite), {}, async (t) => {
      assert.equal((await t.http("/painel")).status, 303);
      assert.equal((await t.http("/painel/configurar?token=errado")).status, 403);
      await t.login();
      assert.equal((await t.http("/painel")).status, 200);
      assert.equal((await t.http("/painel/configurar?token=token-setup")).status, 404, "configuração é de uso único");
      await t.http("/contato", { method: "POST", form: valid() });
      const id = (await t.http("/painel")).text.match(/\/painel\/pedido\/([0-9a-f-]{36})/)[1];
      assert.equal((await t.http(`/painel/pedido/${id}/excluir`, { method: "POST", form: {} })).status, 403);
    });
  });

  it("pedido de eliminação apaga os dados do e-mail e registra o atendimento", async () => {
    await withApp(clone(baseSite), {}, async (t) => {
      await t.login();
      await t.http("/contato", { method: "POST", form: valid() });
      await t.http("/seus-dados", { method: "POST", form: { tipo: "eliminacao", email: "ANA@exemplo.com" } });
      const page = (await t.http("/painel/direitos")).text;
      const rid = page.match(/\/painel\/direitos\/([0-9a-f-]{36})/)[1];
      const csrf = page.match(/name="csrf" value="([^"]+)"/)[1];
      await t.http(`/painel/direitos/${rid}`, { method: "POST", form: { csrf, acao: "eliminar" } });
      assert.equal(t.app.db.prepare("select count(*) n from requests").get().n, 0);
      const rr = t.app.db.prepare("select status, outcome from rights_requests").get();
      assert.equal(rr.status, "atendido");
      assert.match(rr.outcome, /1 registro/);
    });
  });

  it("expurgo elimina pedidos só depois da retenção configurada", async () => {
    await withApp(clone(baseSite), { now: Date.UTC(2030, 0, 1) }, async (t) => {
      await t.http("/contato", { method: "POST", form: valid() });
      t.tick((baseSite.privacy.retentionDays - 1) * 86_400_000);
      assert.equal(t.app.purge().requests, 0);
      t.tick(2 * 86_400_000);
      assert.equal(t.app.purge().requests, 1);
    });
  });

  it("expurgo elimina registros de acesso só depois da retenção configurada", async () => {
    await withApp(clone(baseSite), { now: Date.UTC(2030, 0, 1) }, async (t) => {
      await t.http("/");
      const logDays = baseSite.privacy.accessLogRetentionDays ?? 30;
      t.tick((logDays - 1) * 86_400_000);
      assert.equal(t.app.purge().accessLog, 0);
      t.tick(2 * 86_400_000);
      assert.ok(t.app.purge().accessLog >= 1);
    });
  });

  it("exportação CSV neutraliza fórmulas", async () => {
    await withApp(clone(baseSite), {}, async (t) => {
      await t.login();
      const f = valid();
      const textKey = baseSite.form.fields.find((x) => x.type === "textarea" || x.type === "text").key;
      await t.http("/contato", { method: "POST", form: { ...f, [textKey]: "=HYPERLINK(1)" } });
      const csv = (await t.http("/painel/exportar.csv")).text;
      assert.ok(csv.includes(`"'=HYPERLINK(1)"`));
    });
  });
});

describe("consentimento de cookies (quando há medição)", () => {
  it("script só carrega após aceite; rejeitar é tão fácil quanto aceitar; escolha revogável", async () => {
    const s = clone(baseSite);
    s.analytics = { enabled: true, scriptUrl: "https://medicao.example/script.js" };
    await withApp(s, {}, async (t) => {
      const first = await t.http("/");
      assert.ok(!first.text.includes("medicao.example/script.js"));
      assert.ok(first.text.includes("Rejeitar não necessários") && first.text.includes("Aceitar todos"));
      assert.ok(!/medicao\.example/.test(first.headers.get("content-security-policy")));
      await t.http("/privacidade/consentimento", { method: "POST", form: { escolha: "aceitar" } });
      const accepted = await t.http("/");
      assert.ok(accepted.text.includes("medicao.example/script.js"));
      assert.match(accepted.headers.get("content-security-policy"), /medicao\.example/);
      await t.http("/privacidade/consentimento", { method: "POST", form: { escolha: "rejeitar" } });
      assert.ok(!(await t.http("/")).text.includes("medicao.example/script.js"));
      assert.equal(t.app.db.prepare("select count(*) n from consent_log").get().n, 2);
    });
  });
});

describe("validação de envio", () => {
  it("valida tipos e obrigatórios", () => {
    const v = validateSubmission(baseSite, { ...valid(), [emailKey]: "" });
    assert.equal(v.ok, false);
    assert.ok(v.errors[emailKey]);
  });
});

// Design próprio do site (D41): renderização, conformidade preservada e validação no runtime.
// No pacote gerado não há fixture: o design real do pacote já é validado por loadConfig na inicialização.
describe("design próprio do site", { skip: !existsSync(join(dir, "test", "fixture", "design.json")) }, () => {
  const designFile = join(dir, "test", "fixture", "design.json");
  const rawDesign = () => JSON.parse(readFileSync(designFile, "utf8"));
  const fontB64 = Buffer.from("wOF2-fonte-de-teste").toString("base64");
  const load = (d) => loadDesign(d, (f) => (f === "font-sora.b64" ? fontB64 : ""), baseSite.business.contactEmail);

  it("home, cabeçalho e rodapé do design; links legais e finalidade continuam; páginas legais com a identidade", async () => {
    await withApp(clone(baseSite), { design: load(rawDesign()) }, async ({ http }) => {
      const home = await http("/");
      assert.equal(home.status, 200);
      assert.match(home.text, /<body class="site">/);
      assert.match(home.text, /<h1>A reunião termina\. A ata já está pronta\.<\/h1>/);
      assert.match(home.text, /<link rel="stylesheet" href="\/site.css">/);
      assert.match(home.text, /<nav class="legal-links"[^>]*><a href="\/privacidade">Privacidade<\/a>.*<a href="\/acessibilidade">Acessibilidade<\/a><\/nav>/);
      assert.match(home.text, /Dados ilustrativos/);
      assert.doesNotMatch(home.text, /<h2 id="servicos">/);
      const priv = await http("/privacidade");
      assert.match(priv.text, /<div class="texto">[\s\S]*Política de privacidade/i);
      assert.match(priv.text, /class="legal-links"/);
      const contato = await http("/contato");
      assert.match(contato.text, /<form method="post" action="\/contato" novalidate class="formulario">/);
      assert.match(contato.text, /<p class="finalidade"/);
      const css = await http("/site.css");
      assert.match(css.headers.get("content-type"), /text\/css/);
      assert.match(css.text, /@font-face\{font-family:"Sora";src:url\(\/assets\/font-sora\) format\("woff2"\)/);
      assert.match(css.text, /:root\{--cor-fundo:#f3f4f0;.*--fonte-titulo:"Sora"/);
      const font = await http("/assets/font-sora");
      assert.equal(font.headers.get("content-type"), "font/woff2");
      assert.equal((await http("/assets/nao-existe")).status, 404);
      assert.match(home.headers.get("content-security-policy"), /default-src 'self'/);
    });
  });

  it("painel com o tema do design", async () => {
    await withApp(clone(baseSite), { design: load(rawDesign()) }, async ({ http, login }) => {
      await login();
      const p = await http("/painel");
      assert.match(p.text, /<body class="site painel-claro">/);
      assert.match(p.text, /class="painel-nav"/);
    });
  });

  it("o runtime recusa design perigoso ou que esconde conteúdo, mesmo que tenha passado pela plataforma", () => {
    const bad = [
      (d) => { d.home.push({ tag: "script", text: "alert(1)" }); },
      (d) => { d.home.push({ tag: "a", attrs: { href: "https://evil.example" }, text: "x" }); },
      (d) => { d.home.push({ tag: "div", attrs: { onclick: "x()" } }); },
      (d) => { d.home.push({ tag: "p", class: "finalidade", text: "x" }); },
      (d) => { d.css += ".rodape{display:none}"; },
      (d) => { d.css += ".legal-links{opacity:0}"; },
      (d) => { d.css += ".a{background:url(https://evil.example/x.png)}"; },
      (d) => { d.css += "@import url(x.css);"; },
      (d) => { d.css += ".a{color:red!important}"; },
      (d) => { d.css += ".a::after{content:'Promoção'}"; },
      (d) => { d.css += ".a{position:absolute;left:-9999px}"; },
      (d) => { d.assets[0].family = 'Sora";}body{display:none'; },
      (d) => { d.css += ".a{behavior:url(x.htc)}"; },
      (d) => { d.css += ".a{-ms-behavior:x}"; },
    ];
    for (const mutate of bad) {
      const d = rawDesign();
      mutate(d);
      assert.throws(() => load(d), /design inválido/);
    }
    assert.doesNotThrow(() => load(rawDesign()));
    const smooth = rawDesign();
    smooth.css += "html{scroll-behavior:smooth}";
    assert.doesNotThrow(() => load(smooth));
  });

  it("texto do design é sempre escapado", async () => {
    const d = rawDesign();
    d.home[0].children[0].text = "<img src=x onerror=alert(1)>";
    await withApp(clone(baseSite), { design: load(d) }, async ({ http }) => {
      const home = await http("/");
      assert.match(home.text, /&lt;img src=x onerror=alert\(1\)&gt;/);
      assert.doesNotMatch(home.text, /<img src=x/);
    });
  });

  it("âncoras do cabeçalho e do rodapé levam à home quando a página não é a home", async () => {
    const d = rawDesign();
    d.chrome.header.push({ tag: "a", attrs: { href: "#perguntas" }, text: "Perguntas" });
    d.home.push({ tag: "section", id: "perguntas", children: [{ tag: "h2", text: "Perguntas" }] });
    await withApp(clone(baseSite), { design: load(d) }, async ({ http }) => {
      assert.match((await http("/")).text, /<header>[\s\S]*<a href="#perguntas">Perguntas<\/a>[\s\S]*<\/header>/);
      assert.match((await http("/contato")).text, /<header>[\s\S]*<a href="\/#perguntas">Perguntas<\/a>[\s\S]*<\/header>/);
      assert.match((await http("/privacidade")).text, /<a href="\/#perguntas">Perguntas<\/a>/);
    });
  });
});

describe("tema padrão não vaza para o site com design próprio", () => {
  it("regras de cabeçalho, rodapé, main, destaque e serviços valem só sem body.site", () => {
    const css = readFileSync(join(dir, "public", "app.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const theme = /(^|[\s,])(\.topo|\.rodape|\.marca|\.destaque|\.subtitulo|\.servicos|main)(?![\w-])/;
    const leaks = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(","))
      .map((s) => s.trim()).filter((s) => theme.test(s) && !s.startsWith(":where(body:not(.site))") && !s.startsWith(".site "));
    assert.deepEqual(leaks, []);
  });
});

describe("IP do visitante atrás do proxy", () => {
  it("só usa o cabeçalho confiável quando configurado, e só se parecer um IP", async () => {
    const ipOf = async (env, header) => {
      const prev = process.env.TRUSTED_CLIENT_IP_HEADER;
      if (env) process.env.TRUSTED_CLIENT_IP_HEADER = env; else delete process.env.TRUSTED_CLIENT_IP_HEADER;
      try {
        const t = await boot(clone(baseSite));
        try {
          await fetch(t.base + "/", { headers: header ? { "fly-client-ip": header } : {} });
          await new Promise((r) => setTimeout(r, 20));
          return t.app.db.prepare("select ip from access_log order by rowid desc limit 1").get().ip;
        } finally { t.close(); }
      } finally { if (prev === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER; else process.env.TRUSTED_CLIENT_IP_HEADER = prev; }
    };
    assert.equal(await ipOf("fly-client-ip", "203.0.113.9"), "203.0.113.9");
    assert.notEqual(await ipOf(null, "203.0.113.9"), "203.0.113.9");
    assert.notEqual(await ipOf("fly-client-ip", "<script>"), "<script>");
  });
});

describe("proteções contra abuso", () => {
  it("cabeçalhos de segurança completos", async () => {
    await withApp(clone(baseSite), {}, async ({ http }) => {
      const r = await http("/");
      for (const h of ["content-security-policy", "x-content-type-options", "x-frame-options", "cross-origin-opener-policy", "cross-origin-resource-policy", "permissions-policy", "referrer-policy"]) {
        assert.ok(r.headers.get(h), `falta ${h}`);
      }
      assert.match(r.headers.get("permissions-policy"), /browsing-topics=\(\)/);
    });
  });

  it("métodos fora de GET/HEAD/POST, URL longa e enxurrada de acessos são barrados", async () => {
    await withApp(clone(baseSite), {}, async ({ base }) => {
      assert.equal((await fetch(base + "/", { method: "DELETE" })).status, 405);
      assert.equal((await fetch(base + "/", { method: "HEAD" })).status, 200);
      assert.equal((await fetch(base + "/" + "a".repeat(2100))).status, 414);
      let last;
      for (let i = 0; i < 305; i++) last = await fetch(base + "/healthz-nao"); // conta no limite geral
      assert.equal(last.status, 429);
      assert.equal(last.headers.get("retry-after"), "60");
    });
  });

  it("senha do titular: limite por conta mesmo com IPs diferentes", async () => {
    const prev = process.env.TRUSTED_CLIENT_IP_HEADER;
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-adremai-client-ip";
    try {
      await withApp(clone(baseSite), {}, async ({ base, login }) => {
        await login();
        let last;
        for (let i = 0; i < 22; i++) {
          last = await fetch(base + "/painel/entrar", { method: "POST", redirect: "manual",
            headers: { "content-type": "application/x-www-form-urlencoded", origin: base, "x-adremai-client-ip": `203.0.113.${i + 1}` },
            body: new URLSearchParams({ email: "dono@exemplo.com", senha: `errada-${i}` }).toString() });
        }
        assert.equal(last.status, 429);
      });
    } finally { if (prev === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER; else process.env.TRUSTED_CLIENT_IP_HEADER = prev; }
  });

  it("pedido de direitos com armadilha preenchida não é gravado", async () => {
    await withApp(clone(baseSite), {}, async ({ app, http }) => {
      const r = await http("/seus-dados", { method: "POST", form: { tipo: "eliminacao", email: "ana@exemplo.com", website: "spam" } });
      assert.equal(r.status, 200);
      assert.equal(app.db.prepare("select count(*) n from rights_requests").get().n, 0);
    });
  });

  it("com SITE_HOSTS, outro Host é recusado", async () => {
    process.env.SITE_HOSTS = "loja.adremai.site";
    try {
      await withApp(clone(baseSite), {}, async ({ base }) => {
        assert.equal((await fetch(base + "/")).status, 421);
      });
    } finally { delete process.env.SITE_HOSTS; }
  });
});
