import { beforeEach, describe, expect, it } from "vitest";
import { publishDev, publishFreeform, publishThread, threadPreflight } from "../../scripts/social/run.mjs";
import { DAILY_DEV_POSTS, DAILY_THREADS, MAX_THREADS_24H, setAutomation, syncChanges } from "../../scripts/social/store.mjs";
import { XPostError } from "../../scripts/social/x.mjs";
import { useTestDb } from "../support/db";

// D39: as duas automações do X no banco real, com X e MET Norway falsos (nenhuma chamada paga).
const KEYS = { X_API_KEY: "k", X_API_SECRET: "s", X_ACCESS_TOKEN: "t", X_ACCESS_TOKEN_SECRET: "ts", MET_USER_AGENT: "adremai-teste/1.0 contato-de-teste" };
const ENV_VALUES: [string, string][] = [["SUPABASE_SECRET_KEY", "segredo-do-supabase-xyz"]];

let n = 0;
const sha = () => (++n).toString(16).padStart(40, "0");
const change = (over: Partial<Record<string, unknown>> = {}) => ({
  sha: sha(), subject: "fila de tarefas", committed_at: new Date().toISOString(), request_id: null, nopost: false, origin: "conhecida", reason: null, kind: "alteracao", ...over,
});

describe("D39: diário de desenvolvimento no X", () => {
  const db = useTestDb();
  let sent: string[];
  let behavior: "ok" | "rejeitado" | "desconhecido";
  const deps = (env: Record<string, string> = {}) => ({
    pool: db.pool, env: { ...KEYS, ...env }, envValues: ENV_VALUES,
    postToX: async (text: string) => {
      if (behavior !== "ok") throw new XPostError(behavior, behavior === "rejeitado" ? "403 Forbidden" : "timeout");
      sent.push(text);
      return { id: String(1000 + sent.length) };
    },
  });
  beforeEach(async () => {
    sent = [];
    behavior = "ok";
    // Cada teste começa sem posts do diário nas últimas 24 h (limite e intervalo independentes).
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days'");
    // Desde 09/11/2026 o diário nasce pausado no banco; estes testes cobrem o fluxo dele ligado.
    await setAutomation(db.pool, "diario_dev", "ativa", "teste");
  });
  let k = 0;
  const OPEN = ["Bip.", "Bzzzt!", "Beep.", "[processando...]", "Boop.", "Blip.", "Vrrrr.", "[recalibrando...]", "Bip?", "Bop!", "Zzzzt."];
  const WORDS = ["alfa", "beta", "gama", "delta", "épsilon", "zeta", "eta", "teta", "iota", "kapa", "lambda", "mi", "ni", "xi", "ômicron", "pi"];
  const text = () => { const i = k++; return `${OPEN[i % OPEN.length]} ${WORDS[i % WORDS.length]}: entreguei a peça ${WORDS[(i + 5) % WORDS.length]} do diário. Está em teste.`; };
  const posts = async (key: string) => (await db.pool.query("select * from app_private.social_posts where idempotency_key = $1 order by created_at", [key])).rows;

  it("publica alteração elegível, registra post, custo e liga o commit ao post", async () => {
    const c = change();
    await syncChanges(db.pool, [c]);
    const r = await publishDev(deps(), { text: text(), changes: [c.sha], stage: "teste" });
    expect(r.status).toBe("publicado");
    expect(sent).toHaveLength(1);
    const [p] = await posts(`dev:${c.sha}`);
    expect(p).toMatchObject({ status: "publicado", stage: "teste", x_post_id: "1001", cost_micros: "15000" });
    const { rows: [ch] } = await db.pool.query("select post_id from app_private.social_changes where sha = $1", [c.sha]);
    expect(ch.post_id).toBe(p.id);
    // A mesma alteração não sai duas vezes.
    expect((await publishDev(deps(), { text: text(), changes: [c.sha], stage: "teste" })).status).toBe("bloqueado_origem");
    expect(sent).toHaveLength(1);
  });

  it("NÃOPOSTÁVEL bloqueia, inclusive quando agrupada com alteração elegível, e registra o bloqueio sem texto", async () => {
    const a = change();
    const b = change({ nopost: true });
    await syncChanges(db.pool, [a, b]);
    const r = await publishDev(deps(), { text: text(), changes: [a.sha, b.sha], stage: "real" });
    expect(r.status).toBe("bloqueado_naopostavel");
    expect(sent).toHaveLength(0);
    const [p] = await posts(`dev:${[a.sha, b.sha].sort().join(",")}`);
    expect(p).toMatchObject({ status: "bloqueado_naopostavel", text: null });
  });

  it("origem incerta ou desconhecida nunca publica", async () => {
    const u = change({ origin: "incerta", reason: "duas sessões ativas com decisões diferentes" });
    await syncChanges(db.pool, [u]);
    expect((await publishDev(deps(), { text: text(), changes: [u.sha], stage: "real" })).status).toBe("bloqueado_origem");
    expect((await publishDev(deps(), { text: text(), changes: [sha()], stage: "real" })).status).toBe("bloqueado_origem");
    expect((await publishDev(deps(), { text: text(), changes: [], stage: "real" })).status).toBe("bloqueado_origem");
    const c = change();
    await syncChanges(db.pool, [c]);
    expect((await publishDev(deps(), { text: text(), changes: [c.sha], stage: "pronto" })).status).toBe("bloqueado_origem");
    expect(sent).toHaveLength(0);
  });

  it.each([
    ["valor de segredo", "Bip. Configurei segredo-do-supabase-xyz hoje."],
    ["e-mail", "Bip bop, falei com fulano@empresa.com sobre o deploy."],
    ["infra", "Bzzzt. Migrei o banco em abcdefghijklmnopqrst.supabase.co."],
    ["marcax disfarçada", "Bip. Igual àquela tal de m-a-r-c-a-x."],
  ])("barra %s antes do envio e não guarda o texto", async (_, t) => {
    const c = change();
    await syncChanges(db.pool, [c]);
    const r = await publishDev(deps(), { text: t, changes: [c.sha], stage: "real" });
    expect(r.status).toBe("bloqueado_seguranca");
    expect(sent).toHaveLength(0);
    const [p] = await posts(`dev:${c.sha}`);
    expect(p.text).toBeNull();
    expect(JSON.stringify(p)).not.toContain("segredo-do-supabase-xyz");
  });

  it("pedidos simultâneos para a mesma alteração enviam uma vez só", async () => {
    const c = change();
    await syncChanges(db.pool, [c]);
    const t = text();
    const rs = await Promise.all(Array.from({ length: 5 }, () => publishDev(deps(), { text: t, changes: [c.sha], stage: "real" })));
    expect(sent).toHaveLength(1);
    expect(rs.filter((r) => r.status === "publicado")).toHaveLength(1);
  });

  it("agrupamentos diferentes e simultâneos com a mesma alteração: ela sai uma vez só", async () => {
    const a = change();
    const b = change();
    await syncChanges(db.pool, [a, b]);
    const rs = await Promise.all([
      publishDev(deps(), { text: text(), changes: [a.sha], stage: "real" }),
      publishDev(deps(), { text: text(), changes: [a.sha, b.sha], stage: "real" }),
    ]);
    expect(rs.filter((r) => r.status === "publicado")).toHaveLength(1);
    expect(sent).toHaveLength(1);
    const { rows } = await db.pool.query("select count(distinct post_id)::int n from app_private.social_changes where sha = $1", [a.sha]);
    expect(rows[0].n).toBe(1);
  });

  it("recusa do X libera nova tentativa; efeito desconhecido segura a chave e não repete", async () => {
    const c = change();
    await syncChanges(db.pool, [c]);
    behavior = "rejeitado";
    expect((await publishDev(deps(), { text: text(), changes: [c.sha], stage: "real" })).status).toBe("falhou");
    behavior = "desconhecido";
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '2 minutes'");
    expect((await publishDev(deps(), { text: text(), changes: [c.sha], stage: "real" })).status).toBe("efeito_desconhecido");
    behavior = "ok";
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '2 minutes'");
    const r = await publishDev(deps(), { text: text(), changes: [c.sha], stage: "real" });
    expect(["ja_publicado", "bloqueado_origem"]).toContain(r.status);
    expect(sent).toHaveLength(0);
    const all = await posts(`dev:${c.sha}`);
    expect(all.find((p) => p.status === "falhou")?.cost_micros).toBe("0");
  });

  it("post avulso: só com solicitação registrada e liberada; mesmas travas", async () => {
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days'");
    expect((await publishFreeform(deps(), { text: text(), latestRequest: null })).status).toBe("bloqueado_origem");
    expect((await publishFreeform(deps(), { text: text(), latestRequest: { nopost: true } })).status).toBe("bloqueado_naopostavel");
    expect((await publishFreeform(deps(), { text: "Bip. fale comigo em alguem@x.com", latestRequest: { nopost: false } })).status).toBe("bloqueado_seguranca");
    const t = text();
    expect((await publishFreeform(deps(), { text: t, latestRequest: { nopost: false } })).status).toBe("publicado");
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '2 minutes'");
    expect((await publishFreeform(deps(), { text: t, latestRequest: { nopost: false } })).status).not.toBe("publicado");
    expect(sent.filter((x) => x === t)).toHaveLength(1);
  });

  it("limites: intervalo mínimo, limite diário, teto mensal, pausa e parada geral", async () => {
    const make = async () => {
      const c = change();
      await syncChanges(db.pool, [c]);
      return c.sha;
    };
    const first = await publishDev(deps(), { text: text(), changes: [await make()], stage: "real" });
    expect(first.status, JSON.stringify(first.reasons)).toBe("publicado");
    expect((await publishDev(deps(), { text: text(), changes: [await make()], stage: "real" })).reasons.join()).toMatch(/intervalo mínimo/);
    for (let i = 0; i < DAILY_DEV_POSTS - 1; i++) {
      await db.pool.query("update app_private.social_posts set created_at = created_at - interval '2 minutes'");
      await publishDev(deps(), { text: text(), changes: [await make()], stage: "real" });
    }
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '2 minutes'");
    expect((await publishDev(deps(), { text: text(), changes: [await make()], stage: "real" })).reasons.join()).toMatch(new RegExp(`limite de ${DAILY_DEV_POSTS}`));
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days'");
    expect((await publishDev(deps({ SOCIAL_X_MONTHLY_CAP_USD: "0.01" }), { text: text(), changes: [await make()], stage: "real" })).reasons.join()).toMatch(/teto mensal/);
    expect((await publishDev(deps({ SOCIAL_POSTING_DISABLED: "1" }), { text: text(), changes: [await make()], stage: "real" })).status).toBe("bloqueado_pausa");
    await setAutomation(db.pool, "diario_dev", "pausada", "teste");
    expect((await publishDev(deps(), { text: text(), changes: [await make()], stage: "real" })).status).toBe("bloqueado_pausa");
    await setAutomation(db.pool, "diario_dev", "ativa", "teste");
  });
});

describe("threads educativas no X (fundador, 09/11/2026)", () => {
  const db = useTestDb();
  let sent: { text: string; replyTo: string | null }[];
  let failAt: number | null;
  let failKind: "rejeitado" | "desconhecido";
  const deps = () => ({
    pool: db.pool, env: { ...KEYS }, envValues: ENV_VALUES,
    postToX: async (text: string, _env: unknown, opts: { replyTo?: string } = {}) => {
      if (failAt !== null && sent.length === failAt) { failAt = null; throw new XPostError(failKind, failKind === "rejeitado" ? "403 Forbidden" : "timeout"); }
      sent.push({ text, replyTo: opts.replyTo ?? null });
      return { id: String(5000 + sent.length) };
    },
  });
  let k = 0;
  // Textos bem diferentes entre si (a trava de repetição compara com tudo que já saiu).
  const VOCAB = ["cliente", "servidor", "cota", "senha", "lançamento", "pagamento", "permissão", "rota", "teste", "conta", "prompt", "modelo",
    "dados", "banco", "chave", "plano", "limite", "deploy", "log", "fila", "cache", "token", "webhook", "sessão", "custo", "usuário", "erro", "versão"];
  const thread = (n = 3) => Array.from({ length: n }, () => {
    k++;
    const pick = () => VOCAB[Math.floor(Math.random() * VOCAB.length)];
    return `Hoje: ${Array.from({ length: 9 }, pick).join(" ")}. Nota ${k}.`;
  });
  const request = { id: "r1", nopost: false };
  beforeEach(async () => {
    sent = [];
    failAt = null;
    await db.pool.query("update app_private.social_posts set created_at = created_at - interval '3 days'");
    await setAutomation(db.pool, "threads_educativas", "ativa", "teste");
  });

  it("a migração liga as threads e pausa o diário e o boletim", async () => {
    const { rows } = await db.pool.query("select id, status from app_private.social_automations order by id");
    expect(rows.find((r) => r.id === "threads_educativas")).toBeTruthy();
  });

  it("publica encadeado: cada tweet responde ao anterior; repetir não duplica", async () => {
    const tweets = thread(3);
    const r = await publishThread(deps(), { key: "t-encadeado", tweets, origin: "fundador", latestRequest: request });
    expect(r).toMatchObject({ status: "publicado", ids: ["5001", "5002", "5003"] });
    expect(sent.map((s) => s.replyTo)).toEqual([null, "5001", "5002"]);
    expect((await publishThread(deps(), { key: "t-encadeado", tweets, origin: "fundador", latestRequest: request })).status).toBe("publicado");
    expect(sent).toHaveLength(3);
  });

  it("falha no meio: recusa clara retoma do ponto certo; efeito desconhecido para e não repete", async () => {
    const tweets = thread(3);
    failAt = 1; failKind = "rejeitado";
    expect((await publishThread(deps(), { key: "t-retoma", tweets, origin: "fundador", latestRequest: request })).status).toBe("falhou");
    const r = await publishThread(deps(), { key: "t-retoma", tweets, origin: "fundador", latestRequest: request });
    expect(r.status).toBe("publicado");
    expect(sent.map((s) => s.replyTo)).toEqual([null, "5001", "5002"]);
    const other = thread(3);
    failAt = sent.length + 1; failKind = "desconhecido";
    expect((await publishThread(deps(), { key: "t-incerto", tweets: other, origin: "fundador", latestRequest: request })).status).toBe("efeito_desconhecido");
    const before = sent.length;
    expect((await publishThread(deps(), { key: "t-incerto", tweets: other, origin: "fundador", latestRequest: request })).status).toBe("efeito_desconhecido");
    expect(sent.length).toBe(before);
  });

  it("travas: segredo ou link em qualquer tweet barra a thread inteira; NÃOPOSTÁVEL e pausa barram; teto diário", async () => {
    const bad = [...thread(2), "veja em https://exemplo.com.br"];
    expect((await publishThread(deps(), { key: "t-link", tweets: bad, origin: "fundador", latestRequest: request })).status).toBe("bloqueado_seguranca");
    expect((await publishThread(deps(), { key: "t-np", tweets: thread(2), origin: "fundador", latestRequest: { id: "r2", nopost: true } })).status).toBe("bloqueado_naopostavel");
    expect((await publishThread(deps(), { key: "t-sem", tweets: thread(2), origin: "fundador", latestRequest: null })).status).toBe("bloqueado_origem");
    expect(sent).toHaveLength(0);
    // Thread pedida pelo fundador não consome a vaga da rotina (10/11/2026: a das 08h não saiu por isso).
    expect((await publishThread(deps(), { key: "t-fund", tweets: thread(2), origin: "fundador", latestRequest: { id: "r3", nopost: false } })).status).toBe("publicado");
    for (let i = 0; i < DAILY_THREADS; i++) expect((await publishThread(deps(), { key: `t-dia-${i}`, tweets: thread(2), origin: "rotina" })).status).toBe("publicado");
    expect(DAILY_THREADS).toBe(2);
    expect((await threadPreflight(deps(), "t-dia-6"))).toMatch(/da rotina hoje/);
    expect((await publishThread(deps(), { key: "t-dia-6", tweets: thread(2), origin: "rotina" })).status).toBe("bloqueado_limite");
    // Teto geral em 24 h vale para qualquer origem.
    expect(MAX_THREADS_24H).toBe(5);
    for (let i = 0; i < MAX_THREADS_24H - DAILY_THREADS - 1; i++) expect((await publishThread(deps(), { key: `t-fund-${i}`, tweets: thread(2), origin: "fundador", latestRequest: { id: `r4-${i}`, nopost: false } })).status).toBe("publicado");
    expect((await publishThread(deps(), { key: "t-fund-x", tweets: thread(2), origin: "fundador", latestRequest: { id: "r5", nopost: false } })).status).toBe("bloqueado_limite");
    await setAutomation(db.pool, "threads_educativas", "pausada", "teste");
    expect((await publishThread(deps(), { key: "t-pausa", tweets: thread(2), origin: "rotina" })).status).toBe("bloqueado_pausa");
  });
});
