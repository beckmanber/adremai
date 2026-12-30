// Jornada real no navegador (Chrome do sistema via playwright-core) contra o app
// rodando em BASE_URL e o Supabase de TESTE. Cria dois usuários confirmados pela API
// admin (chave secret, só neste script local), percorre o fluxo simulado e salva
// capturas em OUT_DIR. Uso: node --env-file=.env.local tests/e2e/journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, login, results } from "./harness.mjs";


async function user(tag) {
  const email = `e2e-${tag}-${Date.now()}@example.com`;
  const password = randomUUID();
  const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  return { email, password };
}

const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`);
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const consoleErrors = [];
async function newPage(viewport) {
  const ctx = await browser.newContext({ viewport, locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`${viewport.width}px: ${m.text()}`); });
  page.on("pageerror", (e) => consoleErrors.push(`${viewport.width}px pageerror: ${e.message}`));
  return page;
}
async function signIn(page, u) {
  await page.goto(`${BASE}/`);
  await page.waitForURL(/\/entrar/);
  await login(page, u.email, u.password);
  // D38: sem empresas, o início é "Nova empresa"; com empresas, o portfólio.
  await page.waitForURL(/\/(nova)?$/);
}
// caret: "initial": o padrão do Playwright injeta caret-color nos campos, o que gera falso
// "hydration mismatch" se a captura acontece antes de o React hidratar a página.
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: false, caret: "initial" });
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

const t0 = Date.now();
try {
  const ana = await user("ana");
  const bruno = await user("bruno");

  // ---------------- Desktop ----------------
  const page = await newPage({ width: 1440, height: 900 });
  await page.goto(`${BASE}/empresas/${randomUUID()}`);
  check("sem sessão, página protegida redireciona para /entrar", page.url().includes("/entrar"));
  await shot(page, "01-entrar-desktop");
  await signIn(page, ana);
  check("login com e-mail e senha leva a \"Nova empresa\" quando ainda não há empresas", await page.waitForURL(`${BASE}/nova`, { timeout: 15000 }).then(() => true, () => false), page.url());
  await page.getByRole("heading", { name: "Nova empresa" }).waitFor();
  await shot(page, "02-inicio-desktop");

  await page.getByRole("button", { name: /Jogar o dado/ }).click();
  // Tela de criação (fundador, 28/11/2026): a pessoa fica nela até tudo pronto; o painel não abre antes.
  await page.waitForURL(/\/empresas\/[0-9a-f-]{36}\/criando$/);
  const companyUrl = page.url().replace(/\/criando$/, "");
  const api = companyUrl.replace("/empresas/", "/api/companies/");
  await page.getByRole("heading", { name: /Sua marca está/ }).waitFor();
  await page.getByText(/^Etapa \d de 8/).waitFor({ timeout: 15000 });
  check("dado leva à tela de criação com as etapas reais", true);
  await shot(page, "03-criacao-desktop");
  check("tela de criação sem rolagem horizontal", await noOverflow(page));
  const peek = await newPage({ width: 1280, height: 800 });
  await signIn(peek, ana);
  await peek.goto(companyUrl);
  // Com streaming, o redirecionamento do servidor chega depois do primeiro byte.
  check("painel com a criação em andamento volta para a tela de criação",
    await peek.waitForURL(/\/criando$/, { timeout: 15000 }).then(() => true, () => false), peek.url());
  await peek.context().close();
  // Pausa: o aviso aparece na própria tela, com "Continuar"; o painel continua fechado.
  const paused = await page.request.post(`${api}/control`, { headers: { origin: BASE }, data: { action: "pause" } });
  check("pausar pela API durante a criação", paused.ok(), String(paused.status()));
  await page.getByRole("button", { name: "Continuar" }).waitFor({ timeout: 20000 });
  check("pausa aparece na tela de criação com Continuar", true);
  await shot(page, "04-pausado-desktop");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByText("Abrindo o painel da sua empresa…").waitFor({ timeout: 300000 });
  check("criação simulada chega ao fim na tela de criação", (await page.getByText("8 de 8 etapas").count()) === 1);
  check("tela pronta sem botão para abrir o painel", (await page.getByRole("link", { name: /Abrir minha empresa/ }).count()) === 0);
  await shot(page, "05-criacao-pronta-desktop");
  // Fundador, 11/12/2026: terminou, o painel abre sozinho, sem clique.
  await page.waitForURL(companyUrl, { timeout: 15000 });
  await page.getByText("Empresa pronta (simulação)").first().waitFor({ timeout: 30000 });
  check("painel pronto abre sozinho ao terminar", true);
  await page.keyboard.press("Escape");
  await shot(page, "05-concluido-desktop");

  // Mudar o nome invalida dependentes e o fluxo refaz. Sem módulo "Decisões" (D30): a mudança
  // parte do documento que usa a decisão.
  await page.getByRole("button", { name: "Ver todos os documentos" }).click();
  await page.getByRole("dialog").getByRole("listitem").filter({ hasText: "Identidade de marca" }).first().getByRole("button").click();
  await page.getByRole("dialog").getByRole("button", { name: "nome", exact: true }).click();
  await page.getByRole("textbox", { name: /^Nome/ }).fill("Casa Miolo");
  await page.getByRole("button", { name: "Registrar decisão" }).click();
  await page.getByText(/^Combinado: nome agora é/).first().waitFor({ timeout: 15000 });
  check("decisão nova lista na conversa as entregas que precisam ser refeitas", true);
  await page.keyboard.press("Escape");
  // Versões desatualizadas ficam na biblioteca de documentos, marcadas.
  await page.getByRole("button", { name: "Ver todos os documentos" }).click();
  await page.getByRole("dialog").getByText("desatualizado", { exact: true }).first().waitFor({ timeout: 15000 });
  await shot(page, "06-invalidacao-desktop");
  await page.keyboard.press("Escape");
  await page.getByText("Empresa pronta (simulação)").first().waitFor({ timeout: 240000 });
  check("fluxo refaz só o afetado e volta à prévia", (await page.getByRole("heading", { level: 1 }).textContent()) === "Casa Miolo");

  // D38: o painel não pede aprovação de entregas; o portão de prontidão continua no servidor.
  check("painel sem pedido de aprovação das entregas", (await page.getByRole("button", { name: /Prontidão do negócio|Revisar as entregas/ }).count()) === 0);
  const claim = await page.request.post(`${companyUrl.replace("/empresas/", "/api/companies/")}/readiness/claim`, { headers: { origin: BASE }, data: { gate: "pronto_para_revisao" } });
  check("prontidão recusa declarar pronto com entregas simuladas (servidor)", claim.ok() && (await claim.json()).satisfied === false);

  await page.getByLabel("Mensagem para seu cofundador").fill("Quero focar em bairros da zona norte.");
  await page.keyboard.press("Enter");
  await page.getByText(/^Anotei no contexto da empresa/).first().waitFor({ timeout: 15000 });
  check("mensagem enviada com Enter recebe resposta (simulada) na conversa", true);
  await shot(page, "08-conversa-desktop");
  check("desktop sem rolagem horizontal", await noOverflow(page));

  // ---------------- Celular ----------------
  const mobile = await newPage({ width: 390, height: 844 });
  await signIn(mobile, ana);
  await mobile.getByRole("heading", { name: "Seu portfólio" }).waitFor(); // D38: portfólio em cartões no celular
  await shot(mobile, "09-inicio-celular");
  check("início no celular sem rolagem horizontal", await noOverflow(mobile));
  // Criação já terminada: a tela de criação manda direto para o painel.
  await mobile.goto(`${companyUrl}/criando`);
  check("tela de criação terminada leva direto ao painel", await mobile.waitForURL(companyUrl, { timeout: 15000 }).then(() => true, () => false), mobile.url());
  await mobile.getByRole("button", { name: /^Conversa/ }).click();
  await shot(mobile, "10-conversa-celular");
  check("conversa no celular sem rolagem horizontal", await noOverflow(mobile));
  await mobile.getByRole("button", { name: "Painel" }).click();
  for (const [btn, file] of [["Abrir trabalho do seu cofundador", "11-trabalho-celular"], ["Ver todos os documentos", "14-documentos-celular"]]) {
    await mobile.getByRole("button", typeof btn === "string" ? { name: btn, exact: true } : { name: btn }).click();
    await mobile.getByRole("dialog").waitFor();
    await shot(mobile, file);
    check(`${typeof btn === "string" ? btn : "Prontidão"} no celular sem rolagem horizontal`, await noOverflow(mobile));
    await mobile.keyboard.press("Escape");
  }

  // ---------------- Isolamento entre contas ----------------
  const other = await newPage({ width: 1280, height: 800 });
  await signIn(other, bruno);
  const res = await other.goto(companyUrl);
  const html = await other.content();
  // Com streaming (cacheComponents), o notFound chega depois do cabeçalho: HTTP 200 + noindex.
  // O que importa: nenhum dado da empresa no HTML e a API responde 404.
  check("outro usuário não vê a empresa (página não encontrada, sem nenhum dado no HTML)",
    html.includes("Não encontramos") && !html.includes("Casa Miolo") && !html.includes("Trabalho autorizado") && /noindex/.test(html),
    `HTTP ${res.status()}`);
  const apiRes = await other.request.get(`${companyUrl.replace("/empresas/", "/api/companies/")}/state`);
  check("outro usuário recebe 404 também na API", apiRes.status() === 404);
  const forged = await other.request.post(`${companyUrl.replace("/empresas/", "/api/companies/")}/decisions`, {
    headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { topic: "nome", value: "Invasor" } });
  check("requisição de outra origem é recusada (CSRF)", forged.status() === 403);
  await shot(other, "15-isolamento-desktop");

  // ---------------- Teclado ----------------
  await other.goto(`${BASE}/`);
  await other.getByRole("heading", { name: /Nova empresa|Seu portfólio/ }).waitFor();
  let reached = false;
  for (let i = 0; i < 25 && !reached; i++) {
    await other.keyboard.press("Tab");
    reached = await other.evaluate(() => document.activeElement?.textContent?.includes("Jogar o dado") ?? false);
  }
  const focusVisible = reached && await other.evaluate(() => getComputedStyle(document.activeElement).outlineStyle !== "none");
  if (reached) await other.keyboard.press("Enter");
  await other.waitForURL(/\/empresas\//, { timeout: 15000 }).catch(() => {});
  check("teclado: Tab alcança “Jogar o dado” com foco visível e Enter inicia", reached && focusVisible && /\/empresas\//.test(other.url()));

  const relevant = consoleErrors.filter((e) => !e.includes("404"));
  check("sem erros de JavaScript no console", relevant.length === 0, relevant.slice(0, 3).join(" | "));
} catch (e) {
  check("jornada concluída sem exceção", false, e instanceof Error ? `${e.message.split("\n")[0]} @ ${(e.stack ?? "").split("\n").find((l) => l.includes("journey.mjs"))?.trim() ?? ""}` : String(e));
  for (const [i, ctx] of browser.contexts().entries()) {
    for (const p of ctx.pages()) await p.screenshot({ path: join(OUT, `falha-${i}.png`) }).catch(() => {});
  }
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações em ${Math.round((Date.now() - t0) / 1000)} s; capturas em ${OUT}`);
process.exit(failed.length ? 1 : 0);
