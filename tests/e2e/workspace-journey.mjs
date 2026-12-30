// Jornada W1 no navegador (D29, D30, D37, D38): painel centrado na empresa (Seu cofundador, O negócio,
// Site, Tarefas, Documentos, Rotinas), terminal de atividade fora da conversa, fila de tarefas sempre
// abastecida, mudança pela conversa, portfólio em tabela e nova empresa no menu, tarefas do roadmap com estado verificado, site com verificação
// antes de abrir e recuperação da prévia expirada, conversa sem diagnóstico interno, portfólio,
// área interna 404 para cliente, celular e isolamento. D35: módulos não terminados ficam fora da tela.
// D30: sem módulo "Decisões" (decisões dentro dos documentos), monitor de normas
// fora do workspace e backoffice inexistente para clientes. D40: documentos editoriais lidos só no
// Adremai (sem PDF), Roadmap com progresso, Guia de design com cores copiáveis, Perfil e Missão.
// Modo geral simulado: nenhuma chamada paga.
// Uso: BASE_URL=http://localhost:3400 OUT_DIR=… node --env-file=.env.local tests/e2e/workspace-journey.mjs
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright-core";
import { BASE, CHROME, OUT, admin, check, login, results } from "./harness.mjs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: false } });
const soft = (p) => p.then(() => true, () => false);

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const errors = [];
try {
  const email = `e2e-workspace-${Date.now()}@example.com`;
  const password = randomUUID();
  const { data: created } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  if (process.env.DEBUG_REQ) {
    const t = new Map();
    page.on("request", (r) => t.set(r, Date.now()));
    page.on("requestfinished", async (r) => { const ms = Date.now() - t.get(r); if (ms > 4000 || r.method() === "POST") console.log(`  [req] ${ms}ms ${r.method()} ${r.url().replace(BASE, "")} ${(await r.response())?.status()}`); });
    page.on("requestfailed", (r) => console.log(`  [req] falhou ${r.method()} ${r.url().replace(BASE, "")} ${r.failure()?.errorText}`));
  }
  page.on("console", (m) => { if (m.type() === "error" && !m.text().includes("404")) errors.push(m.text()); });
  const shot = (p, n) => p.screenshot({ path: join(OUT, `${n}.png`), caret: "initial" });
  const dialog = () => page.getByRole("dialog");

  await page.goto(`${BASE}/entrar`);
  await login(page, email, password);
  // D38: portfólio vazio leva direto a "Nova empresa" (criar não fica no portfólio).
  await page.waitForURL(`${BASE}/nova`);
  await page.getByRole("button", { name: "Descrever minha ideia" }).click();
  await page.getByLabel("Qual é a ideia?").fill("Floricultura de bairro com entrega no mesmo dia");
  await page.getByLabel(/^Nome/).fill("Flora Viva");
  await page.getByRole("button", { name: "Começar", exact: true }).click();
  await page.waitForURL(/\/empresas\//);
  const companyUrl = page.url();

  const main = page.getByRole("main", { name: "Painel da empresa" });
  const chat = page.getByRole("complementary", { name: "Conversa com seu cofundador" });
  const card = (n) => main.getByRole("region", { name: n, exact: true });
  const tasksCard = card("Tarefas");
  const terminal = page.getByRole("region", { name: "Atividade do seu cofundador" });
  const site = card("Site");
  // D36: começar já autoriza: o andamento aparece sem segunda tela.
  check("começar autoriza e inicia o trabalho sem segunda tela", await soft(card("Seu cofundador").getByText(/Pesquisa e direção/).first().waitFor({ timeout: 20000 })));

  // --- Estrutura centrada na empresa (D37) --------------------------------------------------------
  await page.getByRole("button", { name: "Menu" }).click();
  check("nome da empresa em destaque e menu com Seu portfólio e Nova empresa", (await page.getByRole("heading", { level: 1 }).innerText()).length > 0
    && await soft(page.getByRole("menuitem", { name: /Seu portfólio/ }).waitFor({ timeout: 5000 })) && (await page.getByRole("menuitem", { name: /Nova empresa/ }).count()) === 1);
  await page.keyboard.press("Escape");
  check("terminal de atividade no topo mostra o andamento", await soft(terminal.getByText(/Pesquisando|Montando|Criando|Escrevendo|Defini|pronta|pronto|autorizado/).first().waitFor({ timeout: 20000 })));
  const heads = await main.getByRole("heading", { level: 2 }).allInnerTexts();
  const want = ["Seu cofundador", "O negócio", "Site", "Tarefas", "Documentos", "Rotinas"];
  check("painel com Seu cofundador, O negócio, Site, Tarefas, Documentos e Rotinas", want.every((w) => heads.includes(w)), heads.join(" | "));
  check("sem diagnóstico interno no painel (agentes, laboratório, custo de IA)", !heads.some((h) => /Agentes de IA|Laborat/.test(h))
    && !/laboratório|Não se aplica a empresa fictícia|tokens|chamada\(s\) de modelo/i.test(await main.innerText()));
  // D43: Mídia e Meta Ads ficam visíveis com botões desativados ("Em breve"); nada mais "em desenvolvimento".
  check("Mídia e Meta Ads com botões desativados; nenhum outro módulo inacabado (D35/D43)", !heads.some((h) => /X \(Twitter\)|Media|Business/.test(h))
    && !/em desenvolvimento/i.test(await main.innerText()) && await card("Meta Ads").getByRole("button", { name: /Conectar conta de anúncios/ }).isDisabled()
    && await card("Mídia").getByRole("button", { name: /Imagem/ }).isDisabled());
  check("sem módulo \"Decisões\" na navegação (D30)", !heads.some((h) => /^Decis/.test(h)) && (await main.getByRole("button", { name: /decisões/i }).count()) === 0);
  check("nomenclatura: \"seu cofundador\", nunca \"cofundadora\"", !/cofundadora/i.test(await page.locator("body").innerText()) && /Seu cofundador/.test(await main.innerText()));
  const box = { main: await main.boundingBox(), chat: await chat.boundingBox() };
  check("chat é coluna lateral à direita e menor que o painel", !!box.chat && !!box.main && box.chat.x > box.main.x && box.chat.width < box.main.width / 2,
    `chat ${Math.round(box.chat?.width ?? 0)}px × painel ${Math.round(box.main?.width ?? 0)}px`);
  await shot(page, "w1-01-painel-desktop");

  // --- Trabalho autorizado no início: documentos, roadmap, site construído e prévia ---------------
  check("o site chega a construído e testado, com prévia aberta", await soft(site.getByRole("button", { name: /Abrir site/ }).waitFor({ timeout: 900000 }))
    && /Prévia privada · aberta até/.test(await site.innerText()) && !/sandbox real|Detalhes técnicos/.test(await site.innerText()));
  check("o trabalho gera documentos com nomes claros", await soft(card("Documentos").getByText("Roadmap").waitFor({ timeout: 30000 }))
    && await soft(card("Documentos").getByText(/Perfil da empresa/).waitFor({ timeout: 30000 })) && !/ v1\b/.test(await card("Documentos").innerText()));
  await page.waitForTimeout(1500);
  const chatText = await chat.innerText();
  check("conversa coerente com o estado: sem diagnóstico, sem dizer que falta construir", !/crit[ée]rios|REPROVADO|tokens|chamada\(s\) de modelo/i.test(chatText)
    && !/aceite o escopo para eu construir/i.test(chatText), chatText.split("\n").slice(-3).join(" | "));
  // D38: andamento ("criando…", "pronto") no terminal, nunca na conversa; nada pede aprovação.
  check("conversa sem logs de andamento (ficam no terminal)", !/Criando nomes|Montando o escopo|Escrevendo voz|Construindo o site na sandbox|Testes aprovados/.test(chatText)
    && /Sua empresa|Tudo aparece pronto no painel/.test(chatText));
  check("nada pede aprovação das entregas", !/aguardando sua revisão|Revisar as entregas|Aprove ou peça ajustes|Prontidão do negócio|preciso da sua autorização/i.test(await page.locator("body").innerText()));

  // --- Tarefas (D44): só o que o Adremai faz sozinho; pop-up com Ativar, Ativar depois e Apagar ---------
  const ideas = await tasksCard.getByRole("listitem").allInnerTexts();
  check("fila com 4 tarefas executáveis, só títulos, nada que dependa do cliente",
    ideas.length === 4 && !ideas.some((t) => /Divulgar|grupos|Conversar com|escolher →/i.test(t)), ideas.map((t) => t.split("\n")[0]).join(" | "));
  const moreBefore = Number((await tasksCard.innerText()).match(/\+ (\d+) tarefa/)?.[1] ?? 0);
  await tasksCard.getByRole("button", { name: /Novas tarefas/ }).click();
  let moreAfter = moreBefore;
  // Banco remoto: a resposta pode levar vários segundos.
  for (let i = 0; i < 90 && moreAfter <= moreBefore; i++) {
    await page.waitForTimeout(500);
    moreAfter = Number((await tasksCard.innerText()).match(/\+ (\d+) tarefa/)?.[1] ?? 0);
  }
  check("\"Novas tarefas\" acrescenta propostas à fila", moreAfter > moreBefore, `${moreBefore} → ${moreAfter}`);
  // Apagar: sai e não volta; outra entra no lugar.
  const gone = (await tasksCard.getByRole("listitem").nth(3).innerText()).split("\n")[0];
  await tasksCard.getByRole("listitem").nth(3).getByRole("button").click();
  check("pop-up da tarefa: Ativar tarefa, Ativar depois e Apagar tarefa", await soft(dialog().getByRole("button", { name: "Ativar tarefa" }).waitFor({ timeout: 5000 }))
    && await dialog().getByRole("button", { name: "Ativar depois" }).isVisible() && await dialog().getByRole("button", { name: "Apagar tarefa" }).isVisible()
    && !/Marcar como concluída|Concluir/.test(await dialog().innerText()));
  page.once("dialog", (d) => d.accept());
  await dialog().getByRole("button", { name: "Apagar tarefa" }).click();
  await page.waitForTimeout(500);
  check("tarefa apagada sai da fila na hora (otimista)", !(await tasksCard.innerText()).includes(gone), gone);
  // Ativar: o Adremai executa sozinho e a entrega aparece em Documentos.
  const pick = tasksCard.getByRole("listitem").first();
  const pickTitle = (await pick.innerText()).split("\n")[0];
  await pick.getByRole("button").click();
  await dialog().getByRole("button", { name: "Ativar tarefa" }).click();
  let doneTask = false;
  for (let i = 0; i < 180 && !doneTask; i++) { await page.waitForTimeout(1000); doneTask = !(await tasksCard.innerText()).includes(pickTitle); }
  check("tarefa ativada é feita pelo Adremai e sai da fila", doneTask, pickTitle);
  check("a conversa avisa que a tarefa foi feita", await soft(chat.getByText(/Terminei a tarefa/).first().waitFor({ timeout: 15000 })));
  await main.getByRole("button", { name: "Ver todas as tarefas" }).click();
  check("\"Ver todas\" separa a fila das feitas", await soft(dialog().getByText(/Feitas \(\d+\)/).waitFor({ timeout: 5000 })));
  await page.keyboard.press("Escape");

  // --- Site: verificar antes de abrir; prévia encerrada e recuperação ------------------------------
  const [popup] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }), site.getByRole("button", { name: /Abrir site/ }).click()]);
  await popup.waitForURL((u) => !u.href.startsWith("about:"), { timeout: 15000 }).catch(() => {});
  check("abrir o site verifica a prévia e abre a origem isolada (simulada, com aviso)", await soft(site.getByText(/prévia é simulada/).waitFor({ timeout: 10000 }))
    && !popup.url().startsWith(BASE), popup.url().split("?")[0]);
  await popup.close();
  await shot(page, "w1-02-site-previa");
  const companyId = companyUrl.split("/empresas/")[1];
  await pool.query("update public.previews set expires_at = now() - interval '1 minute' where company_id = $1 and status = 'ativa'", [companyId]);
  await page.reload();
  await site.getByText(/Versão \d+ pronta · ainda sem endereço público/).waitFor({ timeout: 20000 });
  check("prévia expirada: o cartão volta à ficha, sem texto de log e sem oferecer entrar", (await site.getByRole("button", { name: /Abrir site/ }).count()) === 0
    && !/encerrou|sandbox real|Detalhes técnicos/.test(await site.innerText()));
  await site.getByRole("button", { name: "Mais opções" }).click();
  await site.getByRole("menuitem", { name: /Nova prévia/ }).click();
  check("nova prévia mostra duração e custo antes de pedir", /Fica aberta por 30 minutos, sem custo \(prévia simulada\)/.test(await site.innerText()));
  await shot(page, "w1-03-nova-previa-custo");
  await site.getByRole("button", { name: "Abrir uma nova prévia" }).click();
  check("recuperação: a nova prévia abre e o site volta a poder ser aberto",
    await soft(site.getByText(/Abrindo uma nova prévia/).waitFor({ timeout: 10000 })) && await soft(site.getByRole("button", { name: /Abrir site/ }).waitFor({ timeout: 240000 })));
  await site.getByRole("button", { name: "Mais opções" }).click();
  await site.getByRole("menuitem", { name: /Detalhes da construção/ }).click();
  const prod = await dialog().innerText().catch(() => "");
  check("produto em linguagem de cliente: sem 'O que devemos construir?' quando já há site; tentativas recolhidas",
    await soft(dialog().getByText(/Escopo v1/).first().waitFor({ timeout: 30000 })) && !/O que devemos construir/.test(await dialog().innerText()) && /Tentativas de construção/.test(await dialog().innerText()), prod.slice(0, 80));
  await page.keyboard.press("Escape");

  // --- Documentos (D40): leitor editorial, sem PDF; Roadmap, Guia de design, Perfil e Missão --------
  const docsCard = card("Documentos");
  const firstDoc = await docsCard.getByRole("listitem").first().innerText();
  check("lista: Roadmap no topo com progresso verificado", /^Roadmap/.test(firstDoc) && /\d de \d resultados concluídos/.test(firstDoc), firstDoc.replace(/\n/g, " "));
  const docsText = await docsCard.innerText();
  check("lista com Perfil, Missão e Guia de design", /Perfil da empresa/.test(docsText) && /Missão/.test(docsText) && /Guia de design/.test(docsText));
  check("nenhum link de PDF no painel", (await page.locator('a[href*="format=pdf"]').count()) === 0 && !/Baixar PDF|Abrir PDF/.test(await page.locator("body").innerText()));
  await docsCard.getByRole("listitem").filter({ hasText: /^Roadmap/ }).getByRole("button").click();
  check("Roadmap: progresso, barra e resultados que abrem as tarefas", await soft(dialog().getByRole("progressbar").waitFor({ timeout: 45000 }))
    && (await dialog().locator("summary").count()) >= 3);
  await dialog().locator("summary").first().click();
  check("Roadmap: tarefas visíveis, sem marcação de simulação no meio do texto", /tarefas/.test(await dialog().innerText()) && !/\[Simulação\]/.test(await dialog().innerText()));
  await page.keyboard.press("Escape");
  await docsCard.getByRole("listitem").filter({ hasText: /Pesquisa de mercado/ }).getByRole("button").click();
  check("documento abre em leitor editorial (título, linha de registro, seções), marcado como simulação, sem PDF",
    await soft(dialog().getByText(/Conteúdo simulado/).waitFor({ timeout: 30000 })) && await soft(dialog().getByRole("heading", { level: 2, name: /^Pesquisa de mercado — / }).waitFor({ timeout: 30000 }))
    && /Registrado em/i.test(await dialog().innerText()) && (await dialog().getByRole("heading", { name: "Sinais de mercado" }).count()) === 1
    && !/[{}]"/.test(await dialog().innerText()) && (await dialog().getByRole("link", { name: /PDF/ }).count()) === 0);
  await dialog().getByRole("button", { name: "Todos os documentos" }).click();
  await dialog().getByRole("tablist").waitFor();
  const libCount = await dialog().getByRole("listitem").count();
  check("biblioteca completa em modal, com abas", libCount >= 10 && (await dialog().getByRole("tab").count()) === 3, `${libCount} documentos`);
  await dialog().getByRole("tab", { name: "Relatórios" }).click();
  check("aba Relatórios separa as análises", (await dialog().getByRole("listitem").count()) < libCount);
  await dialog().getByRole("tab", { name: "Todos" }).click();
  await dialog().getByRole("listitem").filter({ hasText: /Perfil da empresa/ }).first().getByRole("button").click();
  check("Perfil da empresa: o que é, para quem e ofertas", await soft(dialog().getByRole("heading", { name: "O que a empresa é" }).waitFor({ timeout: 15000 }))
    && (await dialog().getByRole("heading", { name: "Para quem" }).count()) === 1);
  await dialog().getByRole("button", { name: "Todos os documentos" }).click();
  await dialog().getByRole("listitem").filter({ hasText: /^Missão/ }).first().getByRole("button").click();
  check("Missão: missão, o que constrói e para onde vai", await soft(dialog().getByRole("heading", { name: "Para onde vamos" }).waitFor({ timeout: 15000 })));
  await dialog().getByRole("button", { name: "Todos os documentos" }).click();
  await dialog().getByRole("listitem").filter({ hasText: "Guia de design" }).first().getByRole("button").click();
  check("Guia de design: cartões de cor do tema claro e escuro, tipografia e forma",
    await soft(dialog().getByRole("heading", { level: 2, name: "Guia de design" }).waitFor({ timeout: 15000 }))
    && (await dialog().getByRole("region", { name: "Tema claro" }).count()) === 1 && (await dialog().getByRole("region", { name: "Tema escuro" }).count()) === 1
    && (await dialog().getByRole("heading", { name: "Forma" }).count()) === 1);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  const firstCopy = dialog().getByRole("button", { name: /^Copiar #[0-9a-f]{6}$/ }).first();
  const hex = (await firstCopy.getAttribute("aria-label")).replace("Copiar ", "");
  await firstCopy.click();
  check("Copiar põe o hex na área de transferência e confirma", await soft(firstCopy.getByText("Copiado").waitFor({ timeout: 3000 }))
    && (await page.evaluate(() => navigator.clipboard.readText())) === hex, hex);
  check("arquivos da marca continuam (símbolo e cores)", (await dialog().getByRole("link", { name: "Baixar símbolo (SVG)" }).count()) <= 1
    && (await dialog().getByRole("link", { name: /Baixar cores e fontes/ }).count()) === 1);
  check("decisões aparecem dentro do documento que depende delas (D30)", await soft(dialog().getByText("Decisões que embasam este documento").waitFor({ timeout: 5000 })));
  await shot(page, "w1-04-documento-marca");
  await dialog().getByRole("button", { name: "nome", exact: true }).click();
  check("alterar decisão a partir do documento abre o editor em contexto", await soft(dialog().getByRole("heading", { name: "Decidir nome" }).waitFor({ timeout: 5000 })));
  await page.keyboard.press("Escape");
  check("fechar volta ao painel sem perder o chat", (await dialog().count()) === 0 && await chat.isVisible());

  // --- ?doc= abre o documento no leitor (a página de apresentação foi removida pelo fundador, 28/11/2026) ---
  const st = await (await page.request.get(`${companyUrl.replace("/empresas/", "/api/companies/")}/state`)).json();
  const anyDoc = st.artifacts.find((a) => a.status === "valido");
  await page.goto(`${companyUrl}?doc=${anyDoc.id}`);
  check("?doc= abre o documento no leitor do workspace", await soft(dialog().getByText(/Registrado em/i).waitFor({ timeout: 15000 })));
  check("sem página de apresentação do negócio", (await page.request.get(`${companyUrl}/apresentacao`)).status() === 404);
  await page.goto(companyUrl);

  // --- Rotinas: chaves no painel, "Turno da noite" (09/11/2026) ---------------------------------------
  const rot = card("Rotinas");
  await rot.getByRole("switch", { name: "Turno da noite" }).click();
  check("turno da noite: ligar pela chave mostra Ativado", await soft(rot.getByText("Ativado").waitFor({ timeout: 10000 })));
  await rot.getByRole("button", { name: "O que é o turno da noite?" }).click();
  check("\"?\" explica o turno da noite em português", /Uma vez por dia[\s\S]*resumo na conversa/.test(await rot.innerText()));
  await rot.getByRole("switch", { name: "Turno da noite" }).click();
  check("turno da noite: desligar mostra Pausado", await soft(rot.getByText("Pausado").waitFor({ timeout: 10000 })));
  check("rotinas do cliente sem monitor de normas da plataforma (backoffice, D30)", !/conformidade|Fontes oficiais/i.test(await rot.innerText()));

  // --- Chat lateral --------------------------------------------------------------------------
  await chat.getByLabel("Mensagem para seu cofundador").fill("Quero focar em entregas no Dia das Mães.");
  await chat.getByRole("button", { name: "Enviar mensagem" }).click();
  check("chat lateral envia mensagem sem sair do painel", await soft(chat.getByText("Quero focar em entregas no Dia das Mães.").waitFor({ timeout: 10000 }))
    && await card("Site").isVisible());
  // D38: discordou, diz na conversa e o cofundador muda (decisão do fundador; entregas afetadas refeitas).
  await chat.getByLabel("Mensagem para seu cofundador").fill("Não gostei do nome. Muda o nome para Flora Bela");
  await chat.getByRole("button", { name: "Enviar mensagem" }).click();
  check("mudança pela conversa: responde e troca o nome", await soft(chat.getByText(/^Combinado: nome agora é “Flora Bela”/).waitFor({ timeout: 60000 }))
    && await soft(page.getByRole("heading", { level: 1, name: "Flora Bela" }).waitFor({ timeout: 60000 })));
  check("as entregas afetadas são refeitas", await soft(card("Documentos").getByText(/Guia de design/).first().waitFor({ timeout: 60000 }))
    && await soft(terminal.getByText(/Criando a identidade visual|identidade visual está pronta/).first().waitFor({ timeout: 60000 })));

  // --- Portfólio, isolamento e área interna ---------------------------------------------------------
  const userId = created.user.id;
  const { rows: [m] } = await pool.query("select tenant_id from public.memberships where user_id = $1 and role = 'owner'", [userId]);
  const { rows: [{ c }] } = await pool.query("select public.create_company($1, $2, 'Segunda Empresa', 'sem_ideia', 'guiado') c", [userId, m.tenant_id]);
  await pool.query("select public.start_conversation($1, $2, $3)", [userId, m.tenant_id, c]);
  await page.goto(`${BASE}/`);
  const portfolio = await page.getByRole("heading", { name: "Seu portfólio" }).waitFor({ timeout: 15000 }).then(() => page.locator("main").innerText(), () => "");
  const cols = await page.getByRole("columnheader").allInnerTexts();
  check("\"Seu portfólio\": tabela com visitas, usuários, lucro e dias", ["EMPRESA", "VISITAS", "USUÁRIOS", "LUCRO", "DIAS"].every((c) => cols.map((x) => x.toUpperCase()).includes(c)), cols.join(" | "));
  check("portfólio com as duas empresas, descrição e estado, sem criar empresa nele", /Segunda Empresa/.test(portfolio) && /Flora Bela/.test(portfolio)
    && /prévia privada|site pronto|trabalhando/i.test(portfolio) && (await page.getByRole("button", { name: /Descrever minha ideia|Jogar o dado/ }).count()) === 0);
  await shot(page, "w1-06-portfolio");
  // Regressão: em navegador que não ancora posicionamento em <tr>, a camada clicável da última linha
  // cobria a página e toda linha abria a mesma empresa. Simula esse navegador e clica na primeira linha.
  await page.addStyleTag({ content: "tr{position:static!important}" });
  const row = page.locator("tbody tr").filter({ hasText: "Segunda Empresa" });
  const hits = await row.locator("a, p").evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest("a")?.getAttribute("href") ?? null; }));
  await row.locator("td").nth(1).click();
  check("portfólio: cada linha abre a própria empresa (nome, descrição e números)", hits.length >= 3 && hits.every((h) => h === `/empresas/${c}`)
    && await soft(page.waitForURL(`${BASE}/empresas/${c}`, { timeout: 15000 })), hits.join(" "));
  await page.goto(`${BASE}/empresas/${c}`);
  await card("Rotinas").getByText("Desativado").waitFor({ timeout: 30000 });
  const other = await main.innerText();
  check("isolamento: outra empresa não mostra documentos, rotinas, tarefas nem site da primeira",
    !/Flora Viva|Floricultura|Abrir site|Terminei a tarefa/.test(other) && /Os documentos aparecem aqui/.test(await card("Documentos").innerText()));
  for (const path of ["/operacao", "/operacao/avaliacoes", "/avaliacoes"]) {
    const r = await page.request.get(`${BASE}${path}`);
    check(`área interna não existe para cliente: ${path} (404)`, r.status() === 404, String(r.status()));
  }
  await page.getByRole("button", { name: "Menu" }).click();
  check("cliente não vê o link da área interna", (await page.getByRole("menuitem", { name: /Área interna/ }).count()) === 0);
  await page.keyboard.press("Escape");
  await pool.query("insert into app_private.platform_operators (user_id, note) values ($1, 'e2e')", [userId]);
  await page.goto(`${BASE}/operacao`);
  const ops = await page.getByRole("heading", { name: "Backoffice" }).waitFor({ timeout: 15000 }).then(() => page.locator("main").innerText(), () => "");
  check("operador vê o backoffice com o monitoramento de normas e a verba global", /Monitoramento de normas/.test(ops) && /LGPD/.test(ops) && /platform_live/.test(ops));
  check("operador abre as avaliações dos agentes na área interna", (await page.request.get(`${BASE}/operacao/avaliacoes`)).status() === 200);
  await page.goto(`${BASE}/`);
  await page.getByRole("button", { name: "Menu" }).click();
  check("operador vê o link \"Área interna\"", await soft(page.getByRole("menuitem", { name: /Área interna/ }).waitFor({ timeout: 10000 })));
  await page.keyboard.press("Escape");
  await shot(page, "w1-08-backoffice-operador");
  await pool.query("delete from app_private.platform_operators where user_id = $1", [userId]);
  check("revogado, a área interna volta a não existir", (await page.request.get(`${BASE}/operacao`)).status() === 404 && (await page.request.get(`${BASE}/operacao/avaliacoes`)).status() === 404);
  const someDoc = (await pool.query("select a.id from public.artifacts a join public.companies co on co.id = a.company_id where co.tenant_id = $1 and a.company_id <> $2 limit 1", [m.tenant_id, c])).rows[0].id;
  const foreign = await page.request.get(`${BASE}/api/companies/${c}/documents/${someDoc}`);
  check("documento de outra empresa pela URL desta: 404", foreign.status() === 404, String(foreign.status()));
  await page.goto(`${BASE}/empresas/${c}?doc=${someDoc}`);
  check("?doc= de outra empresa é ignorado", await soft(page.getByRole("main", { name: "Painel da empresa" }).waitFor({ timeout: 20000 })) && (await dialog().count()) === 0);
  await page.goto(`${BASE}/empresas/${c}`);
  await chat.waitFor({ timeout: 20000 });
  check("isolamento: chat da outra empresa não traz mensagens da primeira", !/Dia das Mães/.test(await chat.innerText()));

  // --- Empresa fictícia de avaliação: fora do portfólio, sem laboratório no painel --------------------
  const { rows: [{ s }] } = await pool.query("select public.create_synthetic_company($1, $2, 'Padaria Teste (fictícia)', $3) s", [userId, m.tenant_id,
    JSON.stringify({ nome: "Padaria Teste", setor: "Padaria", proposta: "Pão cedo" })]);
  await page.goto(`${BASE}/`);
  await page.getByRole("heading", { name: "Seu portfólio" }).waitFor({ timeout: 15000 });
  check("empresa fictícia de avaliação não aparece no portfólio", !/Padaria Teste/.test(await page.locator("main").innerText()));
  await page.goto(`${BASE}/empresas/${s}`);
  await card("Site").waitFor({ timeout: 20000 });
  const syn = await page.locator("body").innerText();
  check("empresa fictícia aberta pela URL: identificada, sem laboratório nem análise de agente", /Empresa fictícia/i.test(syn) && !/laboratório|análise de posicionamento|Silubel/i.test(syn));

  // --- Celular -----------------------------------------------------------------------------
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR", storageState: await ctx.storageState() });
  const mp = await mobile.newPage();
  mp.on("pageerror", (e) => errors.push(e.message));
  await mp.goto(companyUrl);
  const mm = mp.getByRole("main", { name: "Painel da empresa" });
  await mm.getByRole("heading", { name: "Site", exact: true }).waitFor();
  await mp.waitForTimeout(1500);
  const overflow = await mp.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const main = document.querySelector("main");
    const widest = Math.max(...[...document.querySelectorAll("main section, main li")].map((e) => e.getBoundingClientRect().right));
    return { page: document.documentElement.scrollWidth - w, main: main ? main.scrollWidth - main.clientWidth : 0, cards: Math.round(widest - w) };
  });
  check("celular: nada mais largo que a tela (página, painel e cartões)", overflow.page <= 0 && overflow.main <= 0 && overflow.cards <= 0, JSON.stringify(overflow));
  const y = async (n) => (await mm.getByRole("heading", { name: n, exact: true }).boundingBox())?.y ?? 1e9;
  const [yNow, ySite, yTasks, yDocs] = [await y("Seu cofundador"), await y("Site"), await y("Tarefas"), await y("Documentos")];
  check("celular: Seu cofundador, Site e Tarefas antes dos documentos", yNow < ySite && ySite < yTasks && yTasks < yDocs, [yNow, ySite, yTasks, yDocs].map(Math.round).join(" < "));
  await mp.screenshot({ path: join(OUT, "w1-07-celular-painel.png"), fullPage: true });
  await mp.getByRole("button", { name: /^Conversa/ }).click();
  check("celular: chat em tela secundária", await soft(mp.getByLabel("Mensagem para seu cofundador").waitFor({ timeout: 5000 })));
  await mp.screenshot({ path: join(OUT, "w1-07b-celular-conversa.png") });
  await mp.getByRole("button", { name: "Painel" }).click();
  await mp.getByRole("button", { name: "Ver todas as tarefas" }).click();
  check("celular: módulos abrem em modal", await soft(mp.getByRole("dialog").getByRole("heading", { name: "Tarefas" }).waitFor({ timeout: 5000 })));
  await mp.goto(`${BASE}/`);
  await mp.getByRole("heading", { name: "Seu portfólio" }).waitFor();
  check("celular: portfólio sem estouro de largura", await mp.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  await mp.screenshot({ path: join(OUT, "w1-07c-celular-portfolio.png"), fullPage: true });
  check("sem erros no console", errors.length === 0, errors.slice(0, 3).join(" | "));
} finally {
  await browser.close();
  await pool.end();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} verificações`);
process.exit(failed ? 1 : 0);
