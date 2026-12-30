// Pesquisa SOMENTE-LEITURA no X (fundador, 10/11/2026): amostra dos posts de maior engajamento em tech/IA,
// PT-BR e inglês, para analisar FORMATO (gancho, estrutura, tamanho). Nunca publica, responde, curte ou segue.
// Custo (docs.x.com, conferido em 10/11/2026, X5): post lido US$ 0,005; usuário lido US$ 0,010. O teto em
// micro-dólares é conferido ANTES de cada requisição, pelo pior caso (página cheia de posts e de autores novos).
// Política do X (X6): dados brutos ficam fora do git e são apagados depois da análise; relatório sem textos nem autores.
//
// Uso:  node --env-file=.env.local scripts/social/x-research.mjs --out <arquivo.json> --max-usd <US$ autorizado> [--autores] [--dry-run]
import { writeFileSync } from "node:fs";
import { createClient } from "./x.mjs";

export const POST_READ_MICROS = 5_000;
export const USER_READ_MICROS = 10_000;
const PAGE = 100;
/** Continuação de thread: 20 tweets bastam (o mínimo do X para a busca é 10). */
const THREAD_PAGE = 20;

const NICHE_PT = "(IA OR \"inteligência artificial\" OR ChatGPT OR Claude OR LLM OR agentes OR \"vibe coding\" OR startup OR SaaS OR prompt)";
const NICHE_EN = "(AI OR ChatGPT OR Claude OR LLM OR \"AI agents\" OR \"vibe coding\" OR startup OR SaaS OR \"build in public\" OR prompt)";
/** Consultas e páginas máximas por consulta. Retuíte e resposta ficam de fora (só posts originais). */
export const QUERIES = [
  { lang: "pt", q: `${NICHE_PT} lang:pt -is:retweet -is:reply`, pages: 2 },
  { lang: "en", q: `${NICHE_EN} lang:en -is:retweet -is:reply -is:nullcast`, pages: 3 },
];

const TWEET_FIELDS = "public_metrics,created_at,conversation_id,lang,author_id,note_tweet";
const USER_FIELDS = "public_metrics";

/** Engajamento bruto e normalizado: pelos seguidores quando conhecidos, senão pelas impressões (+1000 contra amostras minúsculas). */
export function score(t, followers) {
  const m = t.public_metrics ?? {};
  const raw = (m.like_count ?? 0) + 2 * (m.retweet_count ?? 0) + (m.reply_count ?? 0) + 2 * (m.quote_count ?? 0) + (m.bookmark_count ?? 0);
  const base = followers ?? m.impression_count ?? 0;
  return { raw, norm: raw / (base + 1000) };
}

/**
 * Coleta com teto. `search(params)` faz uma requisição de busca recente e devolve { data, includes, meta }
 * (injetável nos testes). Para no teto sem passar: confere o pior caso antes de cada página.
 */
export async function collect({ search, maxMicros, queries = QUERIES, topThreads = 20, withAuthors = false, log = () => {} }) {
  let spent = 0;
  const posts = new Map();
  const users = new Map();
  const fits = (n) => spent + n * (POST_READ_MICROS + (withAuthors ? USER_READ_MICROS : 0)) <= maxMicros;
  const charge = (res) => {
    for (const t of res.data ?? []) if (!posts.has(t.id)) spent += POST_READ_MICROS;
    for (const u of res.includes?.users ?? []) if (!users.has(u.id)) spent += USER_READ_MICROS;
    for (const u of res.includes?.users ?? []) users.set(u.id, u.public_metrics?.followers_count ?? 0);
  };
  let stopped = null;

  for (const { lang, q, pages } of queries) {
    let next;
    for (let p = 0; p < pages; p++) {
      if (!fits(PAGE)) { stopped = "teto"; break; }
      // Relevância, não recência: a 1ª coleta (10/11/2026) veio por recência e trouxe só os últimos 18 minutos, quase sem curtidas.
      const res = await search({ query: q, max_results: PAGE, sort_order: "relevancy", "tweet.fields": TWEET_FIELDS,
        ...(withAuthors ? { expansions: "author_id", "user.fields": USER_FIELDS } : {}), ...(next ? { next_token: next } : {}) });
      charge(res);
      for (const t of res.data ?? []) posts.set(t.id, { ...t, _lang: lang, _root: true });
      log(`${lang} página ${p + 1}: ${res.data?.length ?? 0} posts; gasto US$ ${(spent / 1e6).toFixed(3)}`);
      next = res.meta?.next_token;
      if (!next) break;
    }
  }

  // Continuação das melhores threads: só respostas do PRÓPRIO autor na mesma conversa.
  const ranked = [...posts.values()].map((t) => ({ t, s: score(t, users.get(t.author_id)) })).sort((a, b) => b.s.norm - a.s.norm);
  const threads = [];
  for (const { t } of ranked.slice(0, topThreads)) {
    if (!fits(THREAD_PAGE)) { stopped = "teto"; break; }
    const res = await search({ query: `conversation_id:${t.conversation_id} from:${t.author_id} is:reply`, max_results: THREAD_PAGE, "tweet.fields": TWEET_FIELDS });
    charge(res);
    const parts = (res.data ?? []).filter((r) => r.author_id === t.author_id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const r of parts) posts.set(r.id, { ...r, _lang: t._lang, _root: false });
    threads.push({ root: t.id, parts: parts.map((r) => r.id) });
  }

  return { spentMicros: spent, stopped, posts: [...posts.values()], followers: Object.fromEntries(users), threads };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const maxUsd = Number(opt("--max-usd", "8"));
  const out = opt("--out");
  if (!(maxUsd > 0 && maxUsd <= 8)) throw new Error("--max-usd entre 0 e 8 (o teto de cada coleta precisa de autorização do fundador)");
  const maxMicros = Math.floor(maxUsd * 1e6);
  if (args.includes("--dry-run")) {
    for (const q of QUERIES) console.log(`[${q.lang}] até ${q.pages} páginas: ${q.q}`);
    console.log(`teto: US$ ${maxUsd}; pior caso por página: US$ ${(PAGE * (POST_READ_MICROS + USER_READ_MICROS) / 1e6).toFixed(2)}`);
    return;
  }
  if (!out) throw new Error("--out <arquivo.json> obrigatório (fora do git; apagar depois da análise)");
  const ro = createClient(process.env).readOnly.v2;
  const search = (params) => ro.get("tweets/search/recent", params);
  const r = await collect({ search, maxMicros, withAuthors: args.includes("--autores"), log: (m) => console.log(m) });
  writeFileSync(out, JSON.stringify({ coletado_em: new Date().toISOString(), ...r }, null, 1));
  console.log(`${r.posts.length} posts, ${Object.keys(r.followers).length} autores, ${r.threads.length} threads. Gasto estimado: US$ ${(r.spentMicros / 1e6).toFixed(3)}${r.stopped ? " (parou no teto)" : ""}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(String(e?.message ?? e).slice(0, 300)); process.exit(1); });
