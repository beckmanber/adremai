// Jornada F3 no navegador: Rotinas no painel → ligar o Turno da noite pela chave (o monitor de normas é backoffice, D30) →
// executar agora → tarefas e histórico → editar → pausar/retomar; desktop e celular.
// Modelo simulado; consulta externa desligada no app (padrão). Exige o app em BASE_URL.
// Uso: BASE_URL=http://localhost:3200 node --env-file=.env.local tests/e2e/routines-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";


const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
try {
  const email = `e2e-rotinas-${Date.now()}@example.com`;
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
  // Empresa sem a autorização de início (D36): o turno da noite prepara a tarefa pendente de autorizar o trabalho.
  const created = await page.evaluate(async () => (await (await fetch("/api/companies", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "guiado", idea: "Assessoria de mudanças para pequenas empresas", name: "Muda Fácil" }) })).json()));
  await page.goto(`${BASE}/empresas/${created.companyId}`);
  const companyUrl = page.url();

  // Rotinas no painel, por chave (09/11/2026): "Turno da noite", sem gaveta.
  const rot = page.locator("section#rotinas");
  await rot.getByRole("switch", { name: "Turno da noite" }).click();
  await rot.getByText("Ativado").waitFor({ timeout: 10000 });
  check("turno da noite ativado pela chave", true);
  await rot.getByRole("button", { name: "O que é o turno da noite?" }).click();
  const text = await rot.innerText();
  check("\"?\" explica: por volta da meia-noite, trabalho do dia e resumo na conversa", /por volta da meia-noite[\s\S]*resumo na conversa/.test(text));
  check("monitor de normas da plataforma não é oferecido ao cliente (backoffice, D30)", !/conformidade|Fontes oficiais/i.test(text));
  check("nenhuma chave de efeito externo (publicar, anunciar, comprar, conectar)", !/publicar|anunciar|comprar|conectar/i.test(text));

  await rot.getByRole("button", { name: "Rodar agora" }).click();
  // A conversa recebe o resumo do ciclo (resultado), não o andamento.
  const report = await page.getByText(/Turno da noite: 1 pendência/).first().waitFor({ timeout: 240000 }).then(() => true, () => false);
  check("resumo do turno da noite chega à conversa", report);
  await shot(page, "f3-01-rotinas-desktop");

  // As chaves ficam travadas enquanto o ciclo roda (mudar agora o interromperia).
  await page.waitForFunction(() => !document.querySelector('section#rotinas [role="switch"][aria-label="Tarefa da noite"]')?.hasAttribute("disabled"), null, { timeout: 120000 });
  await rot.getByRole("switch", { name: "Tarefa da noite" }).click();
  await page.waitForTimeout(500);
  check("tarefa da noite liga pela chave", (await rot.getByRole("switch", { name: "Tarefa da noite" }).getAttribute("aria-checked")) === "true");

  await rot.getByRole("switch", { name: "Turno da noite" }).click();
  await rot.getByText("Pausado").waitFor({ timeout: 10000 });
  check("desligar mostra Pausado e esconde Rodar agora", (await rot.getByRole("button", { name: "Rodar agora" }).count()) === 0);
  await rot.getByRole("switch", { name: "Turno da noite" }).click();
  await rot.getByText("Ativado").waitFor({ timeout: 10000 });
  check("religar volta a Ativado", true);

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR", storageState: await ctx.storageState() });
  const m = await mobile.newPage();
  m.on("pageerror", (e) => errors.push(e.message));
  await m.goto(companyUrl);
  await m.locator("section#rotinas").getByText("Turno da noite").first().waitFor();
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check("celular: aba Rotinas sem rolagem horizontal", !overflow);
  await m.screenshot({ path: join(OUT, "f3-02-rotinas-celular.png"), fullPage: true });
} catch (e) {
  check("jornada sem exceção", false, e instanceof Error ? e.message : String(e));
} finally {
  await browser.close();
}
check("sem erros de página no console", errors.length === 0, errors.slice(0, 3).join(" | "));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações`);
process.exit(failed ? 1 : 0);
