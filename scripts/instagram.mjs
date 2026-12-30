// Operação do Instagram autônomo da marca (D42). Uso: npm run ig -- <comando>
//   status                         configuração, conta, próximo horário, itens recentes e custo
//   itens [n]                      últimos n conteúdos (estado, pauta, motivo, link)
//   configurar <email> <teto_usd>  workspace interno da marca + mandato de IA com teto (exige autorização do fundador)
//   conectar                       com IG_ACCESS_TOKEN no .env.local: usa o token gerado no painel do app (Instagram ou Facebook);
//                                  sem ele: login do Facebook no navegador → Página ligada → token da Página. Sempre CIFRADO (IG_TOKEN_KEY)
//   pausar | gerar | ativar        pausada: nada; gerar: gera e deixa pronto sem publicar; ativa: gera e publica
//   horario HH:MM                  horário de publicação (America/Sao_Paulo)
//   inicio AAAA-MM-DD              primeira data
//   narracao on|off | pesquisa on|off   (narração: voz "Mário" do ElevenLabs; uso comercial exige plano pago lá)
//   cancelar AAAA-MM-DD            cancela o conteúdo de um dia (não publica)
//   seguidores [dias]              retrato agora + evolução dos seguidores ao lado de cada post (única métrica por enquanto)
//   refazer AAAA-MM-DD             volta para "planejado" um dia que falhou, foi reprovado ou ficou sem verba (o custo já gasto continua contado)
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { checkInstagram, debugToken, loginUrl, pagesWithInstagram, scrub, SCOPES, userTokenFromCode } from "./instagram/facebook-login.mjs";
import { assignedInstagramAccounts, instagramAccount, pageFromPageToken, tokenKind } from "./instagram/instagram-token.mjs";
import { decryptToken, encryptToken, tokenKey } from "./instagram/sealed.mjs";
import { openPool } from "./social/store.mjs";

const pool = openPool();
const q = async (sql, params = []) => (await pool.query(sql, params)).rows;
const usd = (micros) => `US$ ${(Number(micros) / 1e6).toFixed(4)}`;
const by = `cli:${process.env.USER ?? "operador"}`;

async function setStatus(status) {
  if (status !== "pausada") {
    const [s] = await q("select tenant_id, mandate_id from app_private.content_settings where id = 1");
    if (!s.mandate_id) throw new Error("rode antes: npm run ig -- configurar <email> <teto_usd>");
  }
  if (status === "ativa") {
    const [a] = await q("select status from app_private.ig_account where id = 1");
    if (a?.status !== "conectada") throw new Error("conta do Instagram não conectada: npm run ig -- conectar");
  }
  await q("update app_private.content_settings set status = $1, updated_at = now(), updated_by = $2 where id = 1", [status, by]);
  console.log(`operação: ${status}`);
}

async function status() {
  const [s] = await q(`select s.*, ((greatest(current_date at time zone 'America/Sao_Paulo', s.start_date)::date + s.publish_time) at time zone 'America/Sao_Paulo') as proximo_hoje
    from app_private.content_settings s where id = 1`);
  const [a] = await q("select login, username, page_name, status, token_expires_at, data_access_expires_at, checked_at, scopes, last_error from app_private.ig_account where id = 1");
  console.log(`operação: ${s.status} · horário ${String(s.publish_time).slice(0, 5)} (America/Sao_Paulo) · início ${s.start_date.toISOString?.().slice(0, 10) ?? s.start_date} · antecedência ${s.lead_hours} h · tolerância ${s.grace_minutes} min`);
  console.log(`pesquisa: ${s.research ? "ligada" : "desligada"} · narração: ${s.narration ? "ligada" : "desligada"} (ElevenLabs ${process.env.ELEVENLABS_API_KEY ? "configurado" : "NÃO configurado"}) · teto por conteúdo ${usd(s.item_cap_micros)}`);
  const day = (d) => (d ? d.toISOString().slice(0, 10) : null);
  console.log(`workspace da marca: ${s.mandate_id ? "configurado" : "NÃO configurado"} · conta do Instagram: ${a ? `@${a.username} ${a.login === "instagram" ? "pelo login do Instagram" : a.page_name ? `pela Página "${a.page_name}"` : "pelo usuário do sistema (sem Página)"} (${a.status}; token ${day(a.token_expires_at) ? `até ${day(a.token_expires_at)}` : a.login === "instagram" ? "com validade a confirmar na 1ª renovação" : "sem data de expiração"}; acesso aos dados ${day(a.data_access_expires_at) ? `até ${day(a.data_access_expires_at)}` : "sem data"}; conferido ${day(a.checked_at) ?? "nunca"})` : "NÃO conectada"}`);
  if (a?.last_error) console.log(`aviso da conta: ${a.last_error}`);
  if (s.mandate_id) {
    const [m] = await q(`select m.status, m.valid_until, m.budget_cap_micros, b.cap_micros, b.reserved_micros, b.spent_micros
      from public.mandates m left join public.budget_accounts b on b.scope = 'tenant' and b.tenant_id = m.tenant_id and b.currency = 'USD' where m.id = $1`, [s.mandate_id]);
    const [live] = await q("select cap_micros - reserved_micros - spent_micros as livre from public.budget_accounts where scope = 'platform_live' and currency = 'USD'");
    console.log(`mandato: ${m.status} até ${m.valid_until.toISOString().slice(0, 10)} · verba da marca: ${usd(m.spent_micros ?? 0)} gastos de ${usd(m.cap_micros ?? 0)} · teto global de IA real livre: ${live ? usd(live.livre) : "não configurado"}`);
  }
  console.log(`próximo horário (hoje ou início): ${s.proximo_hoje.toISOString()} UTC`);
  await itens(5);
}

async function itens(n = 10) {
  const rows = await q(`select slot_date::text as dia, status, pillar, simulated, cost_micros, script->>'pauta' as pauta, left(error, 160) as motivo, ig_permalink
    from app_private.content_items order by slot_date desc limit $1`, [Number(n)]);
  console.table(rows.map((r) => ({ dia: r.dia, estado: r.status + (r.simulated ? " (simulado)" : ""), pilar: r.pillar, custo: usd(r.cost_micros), pauta: r.pauta?.slice(0, 60) ?? "", motivo: r.motivo ?? "", link: r.ig_permalink ?? "" })));
}

/** Workspace interno da marca (titular: o fundador), empresa arquivada (fora do portfólio ativo) e mandato com teto. */
async function configurar(email, tetoUsd) {
  const cap = Math.round(Number(tetoUsd) * 1e6);
  if (!email || !Number.isFinite(cap) || cap <= 0 || cap > 50e6) throw new Error("uso: configurar <email-do-fundador> <teto_usd entre 0,01 e 50>");
  const [user] = await q("select id from auth.users where lower(email) = lower($1)", [email]);
  if (!user) throw new Error("usuário não encontrado");
  let [s] = await q("select tenant_id, company_id, mandate_id from app_private.content_settings where id = 1");
  let tenant = s.tenant_id;
  let company = s.company_id;
  if (!tenant) {
    tenant = (await q("select public.create_workspace($1, $2) id", [user.id, "Adremai — operação de marca (interno)"]))[0].id;
    company = (await q("select public.create_company($1, $2, $3, 'empresa_existente', 'existente') id", [user.id, tenant, "Adremai — Instagram (operação interna)"]))[0].id;
    await q("update public.companies set archived_at = now() where id = $1", [company]);
  }
  // Mandato autônomo SÓ para gerar conteúdo (modelo e pesquisa); publicar é passo de código, com conta própria.
  const scope = { phases: ["operating"], tools: ["model.generate", "research.web_search", "research.web_fetch"] };
  const mandate = (await q("select public.grant_mandate($1, $2, $3, 'autonomo', null, $4, 'USD', $5, now() + interval '90 days') id",
    [user.id, tenant, company, JSON.stringify(scope), cap]))[0].id;
  await q(`insert into public.budget_accounts (scope, tenant_id, currency, cap_micros) values ('tenant', $1, 'USD', $2)
    on conflict do nothing`, [tenant, cap]);
  await q("update public.budget_accounts set cap_micros = $2 where scope = 'tenant' and tenant_id = $1 and currency = 'USD'", [tenant, cap]);
  await q("update app_private.content_settings set tenant_id = $1, company_id = $2, mandate_id = $3, owner_user_id = $4, updated_at = now(), updated_by = $5 where id = 1",
    [tenant, company, mandate, user.id, by]);
  console.log(`workspace da marca configurado · mandato de 90 dias · teto ${usd(cap)}. A IA real também depende do teto global ('platform_live').`);
}

/**
 * Login do Facebook (D42): abre o diálogo da Meta, recebe o código num servidor local temporário (state contra
 * falsificação), troca pelo token de usuário longo, encontra a Página ligada à conta do Instagram, confere
 * permissões e acesso de publicação e guarda só o token da PÁGINA, cifrado. Nenhum token passa pelo terminal.
 */
async function conectar() {
  // IG_ACCESS_KEY: nome alternativo aceito (o painel da Meta chama de "access key" em alguns lugares).
  const pasted = process.env.IG_ACCESS_TOKEN || process.env.IG_ACCESS_KEY;
  if (pasted) return conectarToken(pasted.trim().replace(/^["']|["']$/g, ""));
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  if (!appId || !appSecret) throw new Error("coloque META_APP_ID e META_APP_SECRET (Configurações do app → Básico) no .env.local");
  const key = tokenKey();
  const redirectUri = process.env.META_REDIRECT_URI || "http://localhost:8787/meta/callback";
  const { port, pathname } = new URL(redirectUri);
  const state = randomBytes(16).toString("hex");
  const url = loginUrl({ appId, redirectUri, state, configId: process.env.META_LOGIN_CONFIG_ID });
  const secrets = [appSecret];

  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { server.close(); reject(new Error("tempo esgotado (10 min) esperando o login")); }, 600_000);
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", redirectUri);
      if (u.pathname !== pathname) { res.writeHead(404).end(); return; }
      const done = (msg, ok) => { res.writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8" }).end(`<p style="font:20px system-ui;margin:40px">${msg}</p>`); };
      if (u.searchParams.get("state") !== state) { done("Pedido recusado: state diferente.", false); return; }
      clearTimeout(timer);
      server.close();
      const err = u.searchParams.get("error_description") || u.searchParams.get("error");
      if (err) { done("Login não concluído. Volte ao terminal.", false); reject(new Error(`a Meta não autorizou: ${scrub(err, secrets)}`)); return; }
      done("Autorização recebida. Pode fechar esta aba e voltar ao terminal.", true);
      resolve(u.searchParams.get("code"));
    });
    server.listen(Number(port || 80), "localhost", () => {
      console.log(`Abrindo o login do Facebook no navegador. Se não abrir, use este endereço:\n${url}\n`);
      execFile("open", [url], () => {});
    });
  });

  const user = await userTokenFromCode({ appId, appSecret, redirectUri, code });
  secrets.push(user.token, code);
  const pages = await pagesWithInstagram(user.token);
  const linked = pages.filter((p) => p.ig);
  const wanted = process.env.IG_USERNAME?.replace(/^@/, "").toLowerCase();
  const candidates = wanted ? linked.filter((p) => p.ig.username.toLowerCase() === wanted) : linked;
  if (!candidates.length) {
    throw new Error(pages.length
      ? `nenhuma Página com conta profissional do Instagram ligada${wanted ? ` (@${wanted})` : ""}. Páginas autorizadas: ${pages.map((p) => p.pageName).join(", ")}`
      : "nenhuma Página autorizada: no login, selecione a Página ligada ao Instagram do Adremai");
  }
  if (candidates.length > 1) throw new Error(`mais de uma conta encontrada (${candidates.map((p) => "@" + p.ig.username).join(", ")}): defina IG_USERNAME no .env.local e rode de novo`);
  const page = candidates[0];
  secrets.push(page.pageToken);
  const info = await debugToken({ appId, appSecret, inputToken: page.pageToken });
  const missing = SCOPES.filter((sc) => !info.scopes.includes(sc));
  if (!info.valid) throw new Error("a Meta informou o token da Página como inválido");
  if (missing.length) throw new Error(`permissões não concedidas: ${missing.join(", ")}. Refaça o login aceitando todas`);
  if (!page.tasks.includes("CREATE_CONTENT") && !page.tasks.includes("MANAGE")) console.log(`atenção: suas funções na Página (${page.tasks.join(", ") || "nenhuma"}) podem não permitir publicar`);
  const ig = await checkInstagram(page.pageToken, page.ig.id).catch((e) => { throw new Error(scrub(e.message, secrets)); });
  const sealed = encryptToken(page.pageToken, key);
  await q(`insert into app_private.ig_account (id, login, ig_user_id, username, page_id, page_name, token_cipher, token_iv, token_tag, token_expires_at,
      data_access_expires_at, scopes, token_refreshed_at, checked_at, status, last_error, connected_at, updated_at)
    values (1, 'facebook', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), now(), 'conectada', null, now(), now())
    on conflict (id) do update set login = 'facebook', ig_user_id = excluded.ig_user_id, username = excluded.username, page_id = excluded.page_id,
      page_name = excluded.page_name, token_cipher = excluded.token_cipher, token_iv = excluded.token_iv, token_tag = excluded.token_tag,
      token_expires_at = excluded.token_expires_at, data_access_expires_at = excluded.data_access_expires_at, scopes = excluded.scopes,
      token_refreshed_at = now(), checked_at = now(), status = 'conectada', last_error = null, connected_at = now(), updated_at = now()`,
    [page.ig.id, ig.username, page.pageId, page.pageName.slice(0, 120), sealed.cipher, sealed.iv, sealed.tag, info.expiresAt, info.dataAccessExpiresAt, info.scopes]);
  console.log(`conectada: @${ig.username} pela Página "${page.pageName}". Token da Página ${info.expiresAt ? `até ${info.expiresAt.toISOString().slice(0, 10)}` : "sem data de expiração"}; acesso aos dados ${info.dataAccessExpiresAt ? `até ${info.dataAccessExpiresAt.toISOString().slice(0, 10)}` : "sem data informada"}. Cota de publicação: ${ig.quotaUsed}/${ig.quotaTotal ?? "?"} em 24 h.`);
}

async function salvar({ login, igUserId, username, pageId = null, pageName = null, token, info }) {
  const sealed = encryptToken(token, tokenKey());
  await q(`insert into app_private.ig_account (id, login, ig_user_id, username, page_id, page_name, token_cipher, token_iv, token_tag, token_expires_at,
      data_access_expires_at, scopes, token_refreshed_at, checked_at, status, last_error, connected_at, updated_at)
    values (1, $11, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now(), now(), 'conectada', null, now(), now())
    on conflict (id) do update set login = excluded.login, ig_user_id = excluded.ig_user_id, username = excluded.username, page_id = excluded.page_id,
      page_name = excluded.page_name, token_cipher = excluded.token_cipher, token_iv = excluded.token_iv, token_tag = excluded.token_tag,
      token_expires_at = excluded.token_expires_at, data_access_expires_at = excluded.data_access_expires_at, scopes = excluded.scopes,
      token_refreshed_at = now(), checked_at = now(), status = 'conectada', last_error = null, connected_at = now(), updated_at = now()`,
    [igUserId, username.slice(0, 60), pageId, pageName?.slice(0, 120) ?? null, sealed.cipher, sealed.iv, sealed.tag, info.expiresAt, info.dataAccessExpiresAt, info.scopes, login]);
}

/**
 * Token gerado no painel do app (login unificado). Detecta o tipo, confere a conta e a cota de publicação e
 * guarda CIFRADO. O token nunca é impresso. Depois, apague IG_ACCESS_TOKEN do .env.local: o do Instagram é
 * renovado pela rotina e a cópia do arquivo fica velha.
 */
async function conectarToken(token) {
  tokenKey(); // falha cedo sem IG_TOKEN_KEY
  const secrets = [token];
  const wanted = process.env.IG_USERNAME?.replace(/^@/, "").toLowerCase();
  if (tokenKind(token) === "instagram") {
    const ig = await instagramAccount(token);
    if (wanted && ig.username.toLowerCase() !== wanted) throw new Error(`o token é de @${ig.username}, não de @${wanted}`);
    // A validade exata só vem na primeira renovação (a rotina renova a partir de 24 h); o painel informa 60 dias.
    await salvar({ login: "instagram", igUserId: ig.igUserId, username: ig.username, token, info: { expiresAt: null, dataAccessExpiresAt: null, scopes: [] } });
    console.log(`conectada: @${ig.username} pelo login do Instagram (conta ${ig.accountType ?? "profissional"}). Token de 60 dias, renovado pela rotina diária a partir de amanhã. Cota de publicação: ${ig.quotaUsed}/${ig.quotaTotal ?? "?"} em 24 h.`);
    console.log("Agora apague a linha IG_ACCESS_TOKEN (ou IG_ACCESS_KEY) do .env.local (o token guardado no banco é o que vale).");
    return;
  }
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  if (!appId || !appSecret) throw new Error("token do Facebook: coloque também META_APP_ID e META_APP_SECRET no .env.local (conferência pelo debug_token)");
  secrets.push(appSecret);
  const info = await debugToken({ appId, appSecret, inputToken: token });
  if (!info.valid) throw new Error("a Meta informou o token como inválido");
  const needed = ["instagram_basic", "instagram_content_publish"];
  const missingIg = needed.filter((sc) => !info.scopes.includes(sc));
  if (missingIg.length) throw new Error(`permissões ausentes no token: ${missingIg.join(", ")}. Gere de novo marcando-as`);
  // Usuário do sistema: a conta do Instagram pode ser ativo atribuído direto a ele, sem Página.
  if (info.type === "SYSTEM_USER") {
    const direct = (await assignedInstagramAccounts(token)).filter((a) => !wanted || !a.username || a.username.toLowerCase() === wanted);
    if (direct.length > 1) throw new Error(`mais de uma conta atribuída (${direct.map((a) => a.username || a.id).join(", ")}): defina IG_USERNAME no .env.local`);
    if (direct.length === 1) {
      const ig = await checkInstagram(token, direct[0].id).catch((e) => { throw new Error(scrub(e.message, secrets)); });
      if (wanted && ig.username.toLowerCase() !== wanted) throw new Error(`a conta atribuída é @${ig.username}, não @${wanted}`);
      await salvar({ login: "facebook", igUserId: direct[0].id, username: ig.username, token, info });
      console.log(`conectada: @${ig.username} pelo usuário do sistema do portfólio (sem Página). Token ${info.expiresAt ? `até ${info.expiresAt.toISOString().slice(0, 10)}` : "sem data de expiração"}. Cota: ${ig.quotaUsed}/${ig.quotaTotal ?? "?"} em 24 h.`);
      console.log("Agora apague a linha IG_ACCESS_TOKEN (ou IG_ACCESS_KEY) do .env.local (o token guardado no banco é o que vale).");
      return;
    }
  }
  const needPages = ["pages_show_list", "pages_read_engagement"].filter((sc) => !info.scopes.includes(sc));
  if (info.type !== "PAGE" && needPages.length) {
    throw new Error(`nenhuma conta do Instagram atribuída ao token e ele não tem ${needPages.join(" e ")} para achar por Página. `
      + "No portfólio: Usuários do sistema → Atribuir ativos → conta do Instagram → Gerar novo token");
  }
  const pages = info.type === "PAGE" ? [await pageFromPageToken(token)] : await pagesWithInstagram(token);
  const linked = pages.filter((p) => p.ig && (!wanted || p.ig.username.toLowerCase() === wanted));
  if (!linked.length) throw new Error(`nenhuma Página com o Instagram${wanted ? ` @${wanted}` : ""} ligado neste token (Páginas: ${pages.map((p) => p.pageName).join(", ") || "nenhuma"}). No portfólio, dê ao usuário do sistema acesso à conta do Instagram`);
  if (linked.length > 1) throw new Error(`mais de uma conta encontrada (${linked.map((p) => "@" + p.ig.username).join(", ")}): defina IG_USERNAME no .env.local`);
  const page = linked[0];
  secrets.push(page.pageToken);
  const pageInfo = page.pageToken === token ? info : await debugToken({ appId, appSecret, inputToken: page.pageToken });
  const missing = needed.filter((sc) => !pageInfo.scopes.includes(sc));
  if (missing.length) throw new Error(`permissões ausentes no token da Página: ${missing.join(", ")}`);
  const ig = await checkInstagram(page.pageToken, page.ig.id).catch((e) => { throw new Error(scrub(e.message, secrets)); });
  await salvar({ login: "facebook", igUserId: page.ig.id, username: ig.username, pageId: page.pageId, pageName: page.pageName, token: page.pageToken, info: pageInfo });
  console.log(`conectada: @${ig.username} pela Página "${page.pageName}" (token ${info.type ?? "?"}). Validade ${pageInfo.expiresAt ? `até ${pageInfo.expiresAt.toISOString().slice(0, 10)}` : "sem data de expiração"}. Cota: ${ig.quotaUsed}/${ig.quotaTotal ?? "?"} em 24 h.`);
  console.log("Agora apague a linha IG_ACCESS_TOKEN (ou IG_ACCESS_KEY) do .env.local (o token guardado no banco é o que vale).");
}

/** Lê a conta com o token guardado (só leitura; o token não sai do processo). */
async function graphGet(path, params) {
  const [a] = await q("select login, ig_user_id, token_cipher, token_iv, token_tag from app_private.ig_account where id = 1 and status = 'conectada'");
  if (!a) throw new Error("conta do Instagram não conectada: npm run ig -- conectar");
  const token = decryptToken({ cipher: a.token_cipher, iv: a.token_iv, tag: a.token_tag }, tokenKey());
  const host = a.login === "instagram" ? "https://graph.instagram.com" : "https://graph.facebook.com";
  const u = new URL(`${host}/${process.env.META_GRAPH_VERSION || "v26.0"}/${path.replace("{ig}", a.ig_user_id)}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  const res = await fetch(u);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(scrub(`${res.status} ${body.error?.message ?? "erro da Meta"}`, [token]));
  return body;
}

/**
 * Seguidores: grava um retrato agora e mostra a série ao lado das publicações. Para cada post, o ganho é
 * medido do retrato mais próximo da publicação até o retrato antes do post seguinte (ou até agora).
 * Com poucos seguidores, é indício, não conclusão.
 */
async function seguidores(dias = 14) {
  const me = await graphGet("{ig}", { fields: "followers_count,media_count" });
  const [last] = await q("select detail from app_private.content_events where kind = 'seguidores' order by created_at desc limit 1");
  if (!last || Number(last.detail?.seguidores) !== me.followers_count || Number(last.detail?.posts) !== me.media_count) {
    await q("insert into app_private.content_events (item_id, kind, detail) values (null, 'seguidores', $1)", [JSON.stringify({ seguidores: me.followers_count, posts: me.media_count, em: new Date().toISOString(), origem: "cli" })]);
  }
  const snaps = await q(`select created_at as em, (detail->>'seguidores')::int as n from app_private.content_events
    where kind = 'seguidores' and created_at > now() - ($1 || ' days')::interval order by created_at`, [String(dias)]);
  const media = (await graphGet("{ig}/media", { fields: "id,timestamp,media_type,media_product_type,caption,permalink", limit: "40" })).data ?? [];
  const sp = (d) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const at = (t) => { let v = null; for (const s of snaps) { if (new Date(s.em) <= t) v = s.n; } return v ?? snaps[0]?.n ?? null; };
  const posts = media.map((m) => ({ ...m, t: new Date(m.timestamp) })).filter((m) => m.t > new Date(Date.now() - dias * 86_400_000)).sort((a, b) => a.t - b.t);
  console.log(`seguidores agora: ${me.followers_count} · posts: ${me.media_count} · retratos no período: ${snaps.length}`);
  console.table(posts.map((m, i) => {
    const end = posts[i + 1]?.t ?? new Date();
    const a = at(m.t);
    const b = at(end);
    return {
      publicado: sp(m.t), formato: m.media_product_type === "REELS" ? "Reel" : m.media_type === "CAROUSEL_ALBUM" ? "Carrossel" : m.media_type,
      tema: (m.caption ?? "").split("\n")[0].slice(0, 50), "seg. no início": a ?? "?", "seg. no fim da janela": b ?? "?", ganho: a !== null && b !== null ? b - a : "?",
    };
  }));
  if (snaps.length < 2) console.log("Ainda sem série: a rotina grava um retrato por hora quando o worker estiver no ar; este comando também grava um a cada execução.");
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  const set = (col, v) => q(`update app_private.content_settings set ${col} = $1, updated_at = now(), updated_by = $2 where id = 1`, [v, by]);
  if (!cmd || cmd === "status") await status();
  else if (cmd === "itens") await itens(args[0] ?? 10);
  else if (cmd === "configurar") await configurar(args[0], args[1]);
  else if (cmd === "seguidores") await seguidores(Number(args[0] ?? 14));
  else if (cmd === "conectar") await conectar();
  else if (cmd === "pausar") await setStatus("pausada");
  else if (cmd === "gerar") await setStatus("gerar");
  else if (cmd === "ativar") await setStatus("ativa");
  else if (cmd === "horario") {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(args[0] ?? "")) throw new Error("uso: horario HH:MM");
    await set("publish_time", args[0]);
    console.log(`horário de publicação: ${args[0]} (America/Sao_Paulo)`);
  } else if (cmd === "inicio") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args[0] ?? "")) throw new Error("uso: inicio AAAA-MM-DD");
    await set("start_date", args[0]);
    console.log(`início: ${args[0]}`);
  } else if (cmd === "narracao" || cmd === "pesquisa") {
    await set(cmd === "narracao" ? "narration" : "research", args[0] === "on");
    console.log(`${cmd}: ${args[0] === "on" ? "ligada" : "desligada"}`);
  } else if (cmd === "cancelar") {
    const rows = await q(`update app_private.content_items set status = 'cancelado', updated_at = now(), error = 'cancelado pela operação'
      where slot_date = $1 and status not in ('publicando', 'publicado', 'efeito_desconhecido') returning id`, [args[0]]);
    console.log(rows.length ? "cancelado" : "nada a cancelar (inexistente, ou já em publicação/publicado)");
  } else if (cmd === "refazer") {
    const rows = await q(`update app_private.content_items set status = 'planejado', error = null, updated_at = now()
      where slot_date = $1 and slot_date >= (now() at time zone 'America/Sao_Paulo')::date and status in ('falhou_geracao', 'reprovado', 'bloqueado_verba') returning id`, [args[0]]);
    if (rows.length) await q("insert into app_private.content_events (item_id, kind, detail) values ($1, 'refazer', $2)", [rows[0].id, JSON.stringify({ by })]);
    console.log(rows.length ? "voltou para planejado: a rotina (ou o laboratório) gera de novo" : "nada a refazer (inexistente, passado, ou em outro estado)");
  } else console.error("comandos: status | itens | configurar | conectar | pausar | gerar | ativar | horario | inicio | narracao | pesquisa | cancelar | refazer | seguidores");
} catch (e) {
  console.error(`erro: ${e.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
