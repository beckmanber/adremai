// Jornada F1 no navegador: pedido → escopo (com lacuna) → construção → prévia em ORIGEM
// ISOLADA → ciência de compliance → aprovação → publicação (simulada). Exige o app em
// BASE_URL e o proxy da prévia em PREVIEW_ORIGIN. Sandbox e hospedagem SIMULADAS.
// Uso: node --env-file=.env.local tests/e2e/build-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";


const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
const t0 = Date.now();
try {
  const email = `e2e-build-${Date.now()}@example.com`;
  const password = randomUUID();
  await admin.auth.admin.createUser({ email, password, email_confirm: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text()); });
  const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`), caret: "initial" });

  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  await page.waitForURL(/\/(nova)?$/); // D38: sem empresas, o início é "Nova empresa"
  // Caminho de aceite MANUAL do escopo (empresa criada sem a autorização de início, D36): continua suportado.
  const created = await page.evaluate(async () => (await (await fetch("/api/companies", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "guiado", idea: "Floricultura de bairro com entrega de buquês e arranjos para eventos", name: "Flor de Lis" }) })).json()));
  await page.goto(`${BASE}/empresas/${created.companyId}`);
  // A autorização de trabalho fica no módulo "Trabalho do seu cofundador" (D29), não no chat.
  await page.getByRole("button", { name: "Abrir trabalho do seu cofundador" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: /decisões internas/ }).uncheck();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Construir o site/ }).uncheck();
  await page.getByRole("button", { name: "Autorizar e começar" }).click();
  await page.getByText(/Aguardando sua decisão|Trabalhando|Na fila|Preparando/).first().waitFor({ timeout: 20000 });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Descrever o site que você quer" }).click();
  // Pedido com função fora do T1: lacuna explícita, aceite só com ciência.
  await page.getByLabel("O que devemos construir?").fill("Site da floricultura para receber pedidos de buquês, com pagamento por Pix, e painel para eu acompanhar.");
  await page.getByRole("button", { name: "Interpretar pedido" }).click();
  await page.getByText("Fora do que construímos hoje:").waitFor({ timeout: 30000 });
  const accept = page.getByRole("button", { name: "Aceitar escopo e construir" });
  check("pedido com pagamento mostra lacuna e bloqueia o aceite sem ciência", await accept.isDisabled());
  await shot(page, "f1-01-escopo-lacuna");
  await page.getByText(/Entendo que as funções acima ficam para fases próprias/).click();
  await accept.click();
  // Espera na GAVETA do produto (o cartão do workspace se atualiza antes e não mostra commit).
  await page.getByRole("dialog").getByText(/commit [0-9a-f]{12}/).first().waitFor({ timeout: 120000 });
  check("construção conclui e mostra iterações, commit e execução simulada",
    (await page.getByText("construção simulada").count()) > 0 && (await page.getByText(/commit [0-9a-f]{12}/).count()) > 0
    && (await page.getByText(/Tentativas de construção \(\d+\)/).count()) > 0);
  await shot(page, "f1-02-build");

  await page.getByRole("button", { name: "Abrir prévia" }).click();
  const enter = page.getByRole("button", { name: /Entrar na prévia/ });
  await enter.waitFor({ timeout: 60000 });
  const [preview] = await Promise.all([ctx.waitForEvent("page"), enter.click()]);
  await preview.waitForLoadState();
  const previewOrigin = new URL(preview.url()).origin;
  check("prévia abre em origem isolada (outro host)", previewOrigin !== new URL(BASE).origin && new URL(previewOrigin).hostname !== new URL(BASE).hostname, previewOrigin);
  check("prévia simulada declara que não há servidor real", (await preview.textContent("body")).includes("execução SIMULADA"));
  const previewCookies = await ctx.cookies(previewOrigin);
  const platformCookies = await ctx.cookies(BASE);
  check("cookies da plataforma não são enviados à origem da prévia",
    !previewCookies.some((c) => platformCookies.some((p) => p.name === c.name && (p.name.startsWith("sb-") || p.name.startsWith("__Host-")))), previewCookies.map((c) => c.name).join(","));
  await shot(preview, "f1-03-previa");
  await preview.close();

  const gateBlock = page.getByText("pendências sem ciência registrada do titular");
  check("gate de compliance bloqueia sem ciência", (await gateBlock.count()) > 0);
  await page.getByRole("button", { name: "Registrar ciência das pendências" }).click();
  await page.getByRole("button", { name: "Pedir aprovação de publicação" }).click();
  await page.getByRole("button", { name: "Aprovar publicação" }).click();
  await page.getByRole("button", { name: "Publicar (simulado)" }).click();
  await page.getByText(/No ar: https:\/\/[0-9a-f]{12}\.simulado\.adremai\.invalid\/ \(publicação SIMULADA/).waitFor({ timeout: 20000 });
  check("publicação (simulada) concluída e rotulada como simulada", true);
  await shot(page, "f1-04-publicado");

  const href = await page.getByRole("link", { name: "Exportar código" }).first().getAttribute("href");
  const exp = await page.request.get(`${BASE}${href}`);
  const body = await exp.json();
  check("exportação do código traz arquivos e commit", exp.status() === 200 && body.files.length > 10 && /^[0-9a-f]{40}$/.test(body.build.commit_sha));
  check("sem erros de JavaScript", errors.length === 0, errors.slice(0, 2).join(" | "));
} catch (e) {
  check("jornada F1 sem exceção", false, e instanceof Error ? e.message.split("\n")[0] : String(e));
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: join(OUT, "f1-falha.png") }).catch(() => {});
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} verificações em ${Math.round((Date.now() - t0) / 1000)} s; capturas em ${OUT}`);
process.exit(failed.length ? 1 : 0);
