// Jornada da exclusão de conta (R16, ADR 0027) no navegador, contra o Supabase real: usuário descartável
// (e2e-erase-*@example.com), empresa simulada, todas as barreiras (botão → e-mail → ciência → pop-up final),
// Esc do pop-up sem fechar as Configurações, aviso em /entrar, login removido no Supabase Auth e banco expurgado.
// Modo geral simulado: nenhuma chamada paga.
// Uso: BASE_URL=http://localhost:3000 OUT_DIR=… node --env-file=.env.local tests/e2e/erase-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";

const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const soft = (p) => p.then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
let userId;
let erased = false;
let page;
try {
  const email = `e2e-erase-${Date.now()}@example.com`;
  const password = randomUUID();
  const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  userId = created.user.id;
  // Com ACCESS_LOG_TRUSTED_IP_HEADER=x-e2e-ip no servidor, o registro de acesso (R17) usa este IP de documentação.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR",
    extraHTTPHeaders: process.env.E2E_ACCESS_LOG === "1" ? { "x-e2e-ip": "203.0.113.77", "x-e2e-port": "51515" } : {} });
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // Depois da exclusão a sessão acabou: 401 do polling da tela é esperado.
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("404") && !(erased && m.text().includes("401"))) errors.push(m.text()); });
  const shot = (n) => page.screenshot({ path: join(OUT, `${n}.png`) });
  const settings = () => page.getByRole("dialog", { name: "Configurações" });

  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  await page.waitForURL((u) => ["/", "/nova"].includes(u.pathname), { timeout: 60000 });
  if (new URL(page.url()).pathname !== "/nova") await page.goto(`${BASE}/nova`);
  await page.getByRole("button", { name: "Descrever minha ideia" }).click();
  await page.getByLabel("Qual é a ideia?").fill("API de conciliação de notas fiscais para fintechs");
  await page.getByLabel(/^Nome/).fill("Notaria");
  await page.getByRole("button", { name: "Começar", exact: true }).click();
  await page.waitForURL(/\/empresas\//, { timeout: 60000 });
  const { rows: [ws] } = await db.query("select tenant_id from public.memberships where user_id = $1", [userId]);
  check("conta com workspace e empresa", !!ws);
  // O expurgo espera execução em andamento (lease válido); aqui a jornada espera o fluxo simulado parar, para provar o
  // caminho imediato. O caminho com espera está nos testes de banco (tests/db/erasure.test.ts).
  for (let i = 0; i < 90; i++) {
    const { rowCount } = await db.query("select 1 from public.runs where tenant_id = $1 and state = 'running' and lease_expires_at > now()", [ws.tenant_id]);
    if (!rowCount) break;
    await sleep(2000);
  }

  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("menuitem", { name: /Configurações/ }).click();
  await settings().getByRole("tab", { name: "Perfil" }).click();
  await settings().getByRole("button", { name: "Excluir conta…" }).click();
  const cont = settings().getByRole("button", { name: "Continuar" });
  const box = settings().getByRole("checkbox");
  check("1ª barreira: Continuar desligado sem e-mail", await cont.isDisabled());
  check("caixa de ciência só aparece com o e-mail certo", (await box.count()) === 0);
  await settings().getByLabel(/Digite .* para continuar/).fill("outra@pessoa.com");
  check("e-mail errado: sem caixa e Continuar desligado", (await box.count()) === 0 && await cont.isDisabled());
  await settings().getByLabel(/Digite .* para continuar/).fill(email.toUpperCase());
  check("e-mail certo: aparece a caixa de ciência", await soft(box.waitFor({ timeout: 5000 })));
  check("2ª barreira: Continuar desligado sem a ciência", await cont.isDisabled());
  await box.check();
  await shot("1-barreiras-desktop");
  await cont.click();
  const alert = page.getByRole("alertdialog", { name: "Tem certeza?" });
  check("3ª barreira: pop-up final", await soft(alert.waitFor({ timeout: 5000 })));
  check("pop-up diz que não tem volta", /não tem como voltar atrás/i.test(await alert.innerText()));
  check("foco começa em Cancelar", await page.evaluate(() => document.activeElement?.textContent?.trim() === "Cancelar"));
  await shot("2-popup-desktop");
  await page.keyboard.press("Escape");
  check("Esc fecha só o pop-up", await soft(alert.waitFor({ state: "detached", timeout: 5000 })) && await settings().isVisible());
  check("nada foi excluído ao cancelar", !(await db.query("select 1 from app_private.account_erasures where user_id = $1", [userId])).rowCount);

  await page.setViewportSize({ width: 390, height: 844 });
  await cont.click();
  await soft(alert.waitFor({ timeout: 5000 }));
  await shot("3-popup-celular");
  await alert.getByRole("button", { name: "Sim, excluir para sempre" }).click();
  erased = true;
  check("vai para /entrar com o aviso", await soft(page.waitForURL(/\/entrar\?conta=excluida/, { timeout: 30000 }))
    && await soft(page.getByRole("status").filter({ hasText: "Sua conta foi excluída" }).waitFor({ timeout: 10000 })));
  await shot("4-entrar-celular");

  // Expurgo e login: a rota faz logo depois da resposta.
  let e;
  for (let i = 0; i < 30; i++) {
    ({ rows: [e] } = await db.query("select db_purged_at, auth_deleted_at, last_error from app_private.account_erasures where user_id = $1", [userId]));
    if (e?.db_purged_at && e?.auth_deleted_at) break;
    await sleep(2000);
  }
  check("banco expurgado", !!e?.db_purged_at, e?.last_error ?? "");
  check("workspace apagado", !(await db.query("select 1 from public.workspaces where id = $1", [ws.tenant_id])).rowCount);
  check("login removido do Supabase Auth", !!e?.auth_deleted_at);
  const { data: gone } = await admin.auth.admin.getUserById(userId);
  check("Supabase Auth não acha mais o usuário", !gone?.user);
  if (process.env.E2E_ACCESS_LOG === "1") {
    const { rows: logs } = await db.query("select host(ip) ip, port from app_private.access_logs where user_id = $1", [userId]);
    check("registro de acesso gravado e mantido depois da exclusão (R17)", logs.some((l) => l.ip === "203.0.113.77" && l.port === 51515), JSON.stringify(logs.slice(0, 2)));
  }
  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  check("não entra mais com a senha antiga", !(await soft(page.waitForURL((u) => ["/", "/nova"].includes(u.pathname), { timeout: 8000 }))));
  check("sem erros no console", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  check("jornada sem exceção", false, e instanceof Error ? e.message.split("\n")[0] : String(e));
  await page?.screenshot({ path: join(OUT, "falha.png") }).catch(() => {});
  console.log("url na falha:", page?.url());
} finally {
  // Limpeza se a exclusão não chegou a acontecer (usuário descartável).
  if (userId && !erased) await admin.auth.admin.deleteUser(userId).catch(() => {});
  await browser.close();
  await db.end();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} ok`);
process.exit(failed.length ? 1 : 0);
