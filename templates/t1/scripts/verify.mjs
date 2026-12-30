// Verificações funcionais e de conformidade contra o servidor em execução (BASE_URL).
// Roda DENTRO da sandbox; o relatório (JSON na última linha) é a evidência vinculada
// ao hash do pacote. Saída 0 só se todas passarem.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const SETUP = process.env.ADMIN_SETUP_TOKEN ?? "";
const site = JSON.parse(readFileSync(join(dir, "config", "site.json"), "utf8"));
const matrix = JSON.parse(readFileSync(join(dir, "config", "data-matrix.json"), "utf8"));
const checks = [];
const check = (id, rule, ok, detail = "") => checks.push({ id, rule, ok: !!ok, detail: String(detail).slice(0, 300) });

const jar = new Map();
async function http(path, { method = "GET", form, origin = BASE, headers = {} } = {}) {
  const h = { ...headers, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") };
  let body;
  if (form) {
    h["content-type"] = "application/x-www-form-urlencoded";
    if (origin) h.origin = origin;
    body = new URLSearchParams(form).toString();
  }
  const res = await fetch(BASE + path, { method, headers: h, body, redirect: "manual" });
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [kv] = c.split(";");
    const [k, v] = kv.split("=");
    if (/Max-Age=0/i.test(c)) jar.delete(k);
    else jar.set(k, v);
  }
  return { status: res.status, headers: res.headers, text: await res.text() };
}

async function waitReady() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) return true;
    } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

const validValues = () => Object.fromEntries(site.form.fields.map((f) => [f.key,
  f.type === "email" ? "pessoa.teste@exemplo.com" : f.type === "tel" ? "(11) 91234-5678" : f.type === "date" ? "2030-01-15"
    : f.type === "select" ? f.options[0] : `Teste ${f.label}`]));
const emailKey = site.form.fields.find((f) => f.type === "email" && f.required).key;

async function main() {
  check("F-READY", "funcional", await waitReady(), "servidor respondeu /healthz");

  const home = await http("/");
  check("F-HOME", "funcional", home.status === 200 && home.text.includes(site.business.name.replace(/&/g, "&amp;")), `HTTP ${home.status}`);
  check("C-LANG", "A11Y-LBI", /<html lang="pt-BR">/.test(home.text), "html lang");
  check("C-SKIP", "A11Y-LBI", home.text.includes('href="#conteudo"'), "link de pular para o conteúdo");
  check("C-A11Y-LINK", "A11Y-LBI", home.text.includes('href="/acessibilidade"'), "link de acessibilidade em destaque");
  const h = home.headers;
  check("C-HEADERS", "LGPD-SEG", /frame-ancestors 'none'/.test(h.get("content-security-policy") ?? "") && h.get("x-content-type-options") === "nosniff" && !!h.get("referrer-policy"),
    h.get("content-security-policy"));
  check("C-NO-COOKIES", "COOKIES", (home.headers.getSetCookie?.() ?? []).length === 0, "página pública não define cookie");
  if (site.analytics.enabled) {
    check("C-CONSENT-OFF", "COOKIES", !home.text.includes(site.analytics.scriptUrl) && home.text.includes("Rejeitar não necessários"), "sem script antes do aceite; banner com rejeitar");
  }

  const contact = await http("/contato");
  const labelsOk = site.form.fields.every((f) => contact.text.includes(`for="campo-${f.key}"`));
  check("F-FORM", "funcional", contact.status === 200 && labelsOk, "formulário com rótulos");
  check("C-PURPOSE", "LGPD-TRANSP", contact.text.includes('href="/privacidade"') && contact.text.includes("finalidade"), "aviso de finalidade com link da política");

  const ok = await http("/contato", { method: "POST", form: validValues() });
  check("F-SUBMIT", "funcional", ok.status === 303 && ok.headers.get("location") === "/contato/enviado", `HTTP ${ok.status}`);
  const bad = await http("/contato", { method: "POST", form: { ...validValues(), [emailKey]: "invalido" } });
  check("F-VALIDATION", "funcional", bad.status === 400 && bad.text.includes("aria-invalid"), `HTTP ${bad.status}`);
  const cross = await http("/contato", { method: "POST", form: validValues(), origin: "https://atacante.example" });
  check("C-ORIGIN", "LGPD-SEG", cross.status === 403, `HTTP ${cross.status}`);
  const bot = await http("/contato", { method: "POST", form: { ...validValues(), [emailKey]: "robo@exemplo.com", website: "spam" } });
  check("F-HONEYPOT", "funcional", bot.status === 303, "robô recebe resposta neutra");

  const privacy = await http("/privacidade");
  const missing = matrix.filter((r) => !privacy.text.includes(r.categoria.replace(/&/g, "&amp;"))).map((r) => r.categoria);
  check("C-PRIVACY-MATRIX", "LGPD-TRANSP", privacy.status === 200 && missing.length === 0, missing.length ? `ausentes: ${missing.join(", ")}` : "todas as categorias da matriz");
  check("C-PRIVACY-CONTACT", "LGPD-ENCARREGADO", privacy.text.includes(site.privacy.contactEmail), "contato de privacidade publicado");
  const legal = [privacy, await http("/cookies"), await http("/termos")];
  check("C-LEGAL-DRAFT", "JUR-REVISAO", legal.every((p) => p.status === 200 && p.text.includes("aviso-rascunho")), "aviso de rascunho em privacidade, cookies e termos");

  const panel = await http("/painel");
  check("F-ADMIN-AUTH", "LGPD-SEG", panel.status === 303 && panel.headers.get("location") === "/painel/entrar", "painel exige login");

  if (SETUP) {
    const pass = "senha-de-verificacao-123";
    await http(`/painel/configurar?token=${encodeURIComponent(SETUP)}`);
    const setup = await http("/painel/configurar", { method: "POST", form: { token: SETUP, email: "dono@exemplo.com", senha: pass } });
    const login = await http("/painel/entrar", { method: "POST", form: { email: "dono@exemplo.com", senha: pass } });
    check("F-ADMIN-LOGIN", "funcional", setup.status === 303 && login.status === 303 && jar.has("sessao"), `setup ${setup.status}, login ${login.status}`);
    const list = await http("/painel");
    check("F-ADMIN-LIST", "funcional", list.status === 200 && list.text.includes("pessoa.teste@exemplo.com") && !list.text.includes("robo@exemplo.com"),
      "pedido válido listado; robô descartado");
    const id = list.text.match(/\/painel\/pedido\/([0-9a-f-]{36})/)?.[1];
    const noCsrf = await http(`/painel/pedido/${id}/status`, { method: "POST", form: { estado: site.statuses[1].key } });
    check("C-CSRF", "LGPD-SEG", noCsrf.status === 403, `HTTP ${noCsrf.status}`);
    const detail = await http(`/painel/pedido/${id}`);
    const csrf = detail.text.match(/name="csrf" value="([^"]+)"/)?.[1];
    const st = await http(`/painel/pedido/${id}/status`, { method: "POST", form: { csrf, estado: site.statuses[1].key, notas: "ok" } });
    check("F-STATUS", "funcional", st.status === 303, `HTTP ${st.status}`);
    const csv = await http("/painel/exportar.csv");
    check("F-EXPORT", "funcional", csv.status === 200 && csv.text.includes("pessoa.teste@exemplo.com"), "CSV com o pedido");

    await http("/seus-dados", { method: "POST", form: { tipo: "eliminacao", email: "pessoa.teste@exemplo.com" } });
    const rights = await http("/painel/direitos");
    const rid = rights.text.match(/\/painel\/direitos\/([0-9a-f-]{36})/)?.[1];
    const csrf2 = rights.text.match(/name="csrf" value="([^"]+)"/)?.[1];
    await http(`/painel/direitos/${rid}`, { method: "POST", form: { csrf: csrf2, acao: "eliminar" } });
    const after = await http("/painel");
    check("C-RIGHTS-DELETE", "LGPD-DIREITOS", !after.text.includes("pessoa.teste@exemplo.com") && (await http("/painel/direitos")).text.includes("eliminado"),
      "eliminação apagou os pedidos e registrou o atendimento");
  } else {
    check("F-ADMIN-LOGIN", "funcional", false, "ADMIN_SETUP_TOKEN ausente: painel não verificado");
  }

  if (site.analytics.enabled) {
    await http("/privacidade/consentimento", { method: "POST", form: { escolha: "aceitar" } });
    const accepted = await http("/");
    await http("/privacidade/consentimento", { method: "POST", form: { escolha: "rejeitar" } });
    const rejected = await http("/");
    check("C-CONSENT-CONTROLS", "COOKIES", accepted.text.includes(site.analytics.scriptUrl) && !rejected.text.includes(site.analytics.scriptUrl),
      "script só com aceite; rejeição remove");
  }

  let limited = false;
  for (let i = 0; i < 8 && !limited; i++) limited = (await http("/contato", { method: "POST", form: validValues() })).status === 429;
  check("C-RATE-LIMIT", "LGPD-SEG", limited, "limite de envios por IP");

  const passed = checks.every((c) => c.ok);
  const report = { passed, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.id), checks };
  console.log(JSON.stringify(report));
  process.exit(passed ? 0 : 1);
}

main().catch((err) => {
  console.log(JSON.stringify({ passed: false, error: String(err?.message ?? err), checks }));
  process.exit(1);
});
