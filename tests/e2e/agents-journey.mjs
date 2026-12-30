// Jornada A1 no navegador: empresa real pede a análise liberada (custo à vista); empresa fictícia →
// laboratório (só operador, D37) → análise → resultado com modelo, custo e critérios → documento; celular.
// Modo simulado (ADREMAI_PROVIDER_MODE=mock): nenhuma chamada de modelo. Exige o app em BASE_URL.
// Uso: BASE_URL=http://localhost:3200 node --env-file=.env.local tests/e2e/agents-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: false } });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
try {
  const email = `e2e-agentes-${Date.now()}@example.com`;
  const password = randomUUID();
  const { data: created } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text()); });
  const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`), caret: "initial" });

  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  await page.waitForURL(/\/(nova)?$/); // D38: sem empresas, o início é "Nova empresa"
  await page.getByRole("button", { name: "Descrever minha ideia" }).click();
  await page.getByLabel("Qual é a ideia?").fill("SaaS de cobrança recorrente para agências digitais");
  await page.getByLabel(/^Nome/).fill("Cobrafy");
  await page.getByRole("button", { name: "Começar", exact: true }).click();
  await page.waitForURL(/\/empresas\//);
  const realUrl = page.url();

  // Empresa real (D32, D37): o analista liberado é uma ação do cliente, com custo à vista; sem laboratório.
  await page.getByRole("button", { name: "Pedir uma análise de contexto" }).click({ timeout: 20000 });
  const realDlg = page.getByRole("dialog");
  check("empresa real: pedir análise mostra custo e duração e só inicia após confirmar",
    await realDlg.getByRole("button", { name: "Iniciar análise" }).waitFor({ timeout: 5000 }).then(() => true, () => false) && /Custo/.test(await realDlg.innerText()));
  await realDlg.getByRole("button", { name: "Cancelar" }).click();
  check("empresa real: sem laboratório nem painel de agentes no painel do cliente",
    (await page.getByRole("button", { name: "Abrir agentes" }).count()) === 0 && !/Laboratório/.test(await page.getByRole("main", { name: "Painel da empresa" }).innerText()));

  // Empresa fictícia no workspace do usuário (como o script agent-lab faz).
  const userId = created.user.id;
  const { rows: [m] } = await pool.query("select tenant_id from public.memberships where user_id = $1 and role = 'owner'", [userId]);
  const { rows: [c] } = await pool.query("select public.create_synthetic_company($1, $2, $3, $4) id", [userId, m.tenant_id, "Padaria Grão Fino (fictícia)",
    JSON.stringify({ nome: "Padaria Grão Fino (fictícia)", setor: "Padaria artesanal", proposta: "Pão de fermentação natural entregue até as 8h", publico: "Famílias do bairro", metricas: "120 assinantes" })]);
  await page.goto(`${BASE}/empresas/${c.id}`);
  await page.getByText("Empresa fictícia").first().waitFor();
  check("cabeçalho marca a empresa como fictícia", true);
  check("cliente não vê o laboratório nem em empresa fictícia", (await page.getByRole("button", { name: "Abrir agentes" }).count()) === 0);
  // O laboratório é ferramenta interna (D37): só operadores, concedidos pelo banco.
  await pool.query("insert into app_private.platform_operators (user_id, note) values ($1, 'e2e-agentes')", [userId]);
  await page.reload();
  await page.getByRole("button", { name: "Abrir agentes" }).click({ timeout: 20000 });
  const panel = page.getByRole("dialog");
  await panel.getByText("Laboratório de agentes").waitFor();
  const intro = await panel.innerText();
  check("aviso: só contexto, sem internet, sem código/contas/limites; modo simulado sem custo",
    /não pesquisa na internet, não mexe em código, contas ou limites/.test(intro) && /modo simulado \(sem custo\)/.test(intro));
  await panel.getByText(/Contexto da empresa \(v1, sintético\)/).click();
  check("contexto sintético versionado visível", /proposta: Pão de fermentação natural/.test(await panel.innerText()));

  await panel.getByLabel("Pedido").fill("Analise o posicionamento e proponha uma estratégia inicial de crescimento.");
  await panel.getByRole("button", { name: "Executar (simulado, sem custo)" }).click();
  await panel.getByText("aceita nos critérios").first().waitFor({ timeout: 30000 });
  const card = await panel.locator("article").first().innerText();
  check("execução simulada concluída, sem fingir chamada de modelo (modelo previsto e custo zero visíveis)",
    /Nenhum modelo chamado \(simulação; modelo previsto: claude-sonnet-5-5\)/.test(card) && /custo US\$\s?0,00/.test(card) && !/tokens de entrada/.test(card), card.slice(0, 160));
  check("resultado marcado como simulação e lacunas apontadas", /simulação/.test(card) && /O que falta saber/.test(card));
  const tasksTxt = await panel.getByRole("region", { name: "Tarefas propostas" }).innerText().catch(() => "");
  check("tarefas internas propostas para o fundador decidir", /Definir/.test(tasksTxt));
  await shot(page, "a1-01-agentes-desktop");
  await panel.locator("article").first().screenshot({ path: join(OUT, "a1-03-resultado-desktop.png") });
  await page.keyboard.press("Escape");
  const chatTxt = await page.getByRole("complementary", { name: "Conversa com seu cofundador" }).innerText();
  check("relatório técnico do agente fica fora da conversa (D37); o resultado está em Documentos",
    !/Analista de contexto e estratégia inicial|aceita nos critérios/.test(chatTxt)
    && await page.getByRole("region", { name: "Documentos", exact: true }).getByText(/Análise de contexto/).first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  // Celular: sem rolagem horizontal.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR", storageState: await ctx.storageState() });
  const mp = await mobile.newPage();
  mp.on("pageerror", (e) => errors.push(e.message));
  await mp.goto(`${BASE}/empresas/${c.id}`);
  await mp.getByRole("button", { name: "Abrir agentes" }).click();
  await mp.getByText("aceita nos critérios").first().waitFor({ timeout: 15000 });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("celular: aba Agentes sem rolagem horizontal", overflow <= 0, `overflow=${overflow}`);
  await shot(mp, "a1-02-agentes-celular");
  check("sem erros no console", errors.length === 0, errors.slice(0, 3).join(" | "));
  await pool.query("delete from app_private.platform_operators where user_id = $1", [userId]);
  void realUrl;
} finally {
  await browser.close();
  await pool.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações`);
process.exit(failed ? 1 : 0);
