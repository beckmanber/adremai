// Jornada das configurações no navegador: Menu → Configurações no portfólio (só Perfil) e na empresa
// (Empresa + Perfil), nome do perfil no menu, renomear a empresa com revisão, pausa, Esc, celular.
// Modo geral simulado: nenhuma chamada paga.
// Uso: BASE_URL=http://localhost:3000 OUT_DIR=… node --env-file=.env.local tests/e2e/settings-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";

const soft = (p) => p.then(() => true, () => false);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
let userId;
try {
  const email = `e2e-settings-${Date.now()}@example.com`;
  const password = randomUUID();
  const { data: created } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  userId = created.user.id;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text()); });
  const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`) });
  const dialog = () => page.getByRole("dialog");
  const openSettings = async () => {
    await page.getByRole("button", { name: "Menu" }).click();
    await page.getByRole("menuitem", { name: /Configurações/ }).click();
    return soft(dialog().waitFor({ timeout: 10000 }));
  };

  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  await page.waitForURL(`${BASE}/nova`, { timeout: 60000 });

  // Fora de uma empresa: só o Perfil.
  check("menu fora da empresa abre Configurações", await openSettings());
  const tabsOutside = await dialog().getByRole("tab").allInnerTexts();
  check("fora da empresa só há a aba Perfil", tabsOutside.length === 1 && /perfil/i.test(tabsOutside[0]), tabsOutside.join(","));
  await soft(dialog().getByLabel("Nome completo").waitFor({ timeout: 10000 }));
  check("e-mail do login aparece e não é editável", (await dialog().getByLabel("E-mail").inputValue()) === email && await dialog().getByLabel("E-mail").isDisabled());
  check("salvar começa desligado (nada mudou)", await dialog().getByRole("button", { name: "Salvar" }).isDisabled());
  await dialog().getByLabel("Nome completo").fill("  Ana   Teste ");
  await dialog().getByRole("button", { name: "Salvar" }).click();
  check("perfil salvo", await soft(dialog().getByText("Salvo.").waitFor({ timeout: 10000 })));
  await shot(page, "1-perfil-desktop");
  await page.keyboard.press("Escape");
  check("Esc fecha o diálogo", await soft(dialog().waitFor({ state: "detached", timeout: 5000 })));
  await page.getByRole("button", { name: "Menu" }).click();
  check("nome normalizado aparece no menu", await soft(page.getByRole("menu").getByText("Ana Teste", { exact: true }).waitFor({ timeout: 10000 })));
  await page.keyboard.press("Escape");

  // Dentro da empresa: Empresa + Perfil.
  await page.getByRole("button", { name: "Descrever minha ideia" }).click();
  await page.getByLabel("Qual é a ideia?").fill("SaaS de conciliação de pagamentos para fintechs");
  await page.getByLabel(/^Nome/).fill("Conciliar");
  await page.getByRole("button", { name: "Começar", exact: true }).click();
  await page.waitForURL(/\/empresas\//, { timeout: 60000 });
  check("menu da empresa abre Configurações", await openSettings());
  const tabs = await dialog().getByRole("tab").allInnerTexts();
  check("abas Empresa e Perfil, sem E-mails/Cobrança", tabs.length === 2 && /empresa/i.test(tabs[0]) && /perfil/i.test(tabs[1]), tabs.join(","));
  const nameBox = dialog().getByLabel("Nome da empresa");
  check("nome atual preenchido", (await nameBox.inputValue()) === "Conciliar");
  check("revisar desligado sem mudança", await dialog().getByRole("button", { name: "Revisar mudança" }).isDisabled());
  await shot(page, "2-empresa-desktop");
  await nameBox.fill("Conciliar Pro");
  await dialog().getByRole("button", { name: "Revisar mudança" }).click();
  check("revisão mostra antigo → novo", await soft(dialog().getByRole("group", { name: "Confirmar novo nome" }).getByText("Conciliar Pro").waitFor({ timeout: 5000 })));
  await shot(page, "3-revisao-desktop");
  await dialog().getByRole("button", { name: "Voltar" }).click();
  check("voltar não aplica", (await page.getByRole("heading", { level: 1 }).innerText()) === "Conciliar");
  await dialog().getByRole("button", { name: "Revisar mudança" }).click();
  await dialog().getByRole("button", { name: "Confirmar novo nome" }).click();
  check("renomeado com aviso", await soft(dialog().getByText(/Nome alterado/).waitFor({ timeout: 15000 })));
  const pauseBtn = dialog().getByRole("button", { name: /^(Pausar|Retomar)$/ });
  check("controle de pausa presente", (await pauseBtn.count()) === 1);
  if ((await pauseBtn.innerText()) === "Pausar" && await pauseBtn.isEnabled()) {
    await pauseBtn.click();
    check("pausar funciona e vira Retomar", await soft(dialog().getByRole("button", { name: "Retomar" }).waitFor({ timeout: 20000 })));
    await dialog().getByRole("button", { name: "Retomar" }).click();
    check("retomar funciona", await soft(dialog().getByText("Trabalho retomado.").waitFor({ timeout: 20000 })));
  } else check("pausa testável (havia trabalho em andamento)", false, await pauseBtn.innerText());
  await dialog().getByRole("tab", { name: "Perfil" }).click();
  check("aba Perfil dentro da empresa traz o nome salvo", await soft(dialog().getByLabel("Nome completo").waitFor({ timeout: 10000 }))
    && (await dialog().getByLabel("Nome completo").inputValue()) === "Ana Teste");
  await page.keyboard.press("Escape");
  check("título da empresa mostra o novo nome", await soft(page.getByRole("heading", { level: 1, name: "Conciliar Pro" }).waitFor({ timeout: 20000 })));
  await shot(page, "4-empresa-renomeada");

  // Celular.
  await page.setViewportSize({ width: 390, height: 844 });
  check("celular: Configurações abre", await openSettings());
  const box = await dialog().boundingBox();
  check("celular: diálogo cabe na tela", !!box && box.width <= 390 && box.x >= 0, box ? `${Math.round(box.width)}px` : "");
  await shot(page, "5-empresa-celular");
  await page.keyboard.press("Escape");

  check("sem erros de página", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
  if (userId) await admin.auth.admin.deleteUser(userId).catch(() => {});
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length}`);
process.exitCode = failed ? 1 : 0;
