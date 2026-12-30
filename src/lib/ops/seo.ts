import type pg from "pg";

// Operação de SEO e do Adremai Journal (ADR 0042). Conexão do servidor (app_private): leitura e escrita só
// DEPOIS de `isOperator` (painel e rota) ou no worker do Trigger. Nenhum dado pessoal de visitante.

export type SeoTotais = { cliques: number; impressoes: number; ctr: number; posicao: number | null };
export type SeoPagina = { pagina: string; cliques: number; impressoes: number; posicao: number };
export type SeoRecomendacao = { prioridade: number; acao: string; porque: string; onde: string; chave?: string; tipo?: string };
export type SeoDados = {
  auditoria?: { urls: number; problemas: { nivel: string; onde: string; oque: string }[]; redirecionamentos: { de: string; status: number; destino: string | null }[] };
  gsc?: {
    indisponivel?: string; erro?: string; janela?: string[]; anterior?: string[];
    total?: SeoTotais; totalAnterior?: SeoTotais; marca?: SeoTotais; semMarca?: SeoTotais; ia?: SeoTotais | null;
    topConsultas?: { consulta: string; cliques: number; impressoes: number; posicao: number }[];
    topPaginas?: SeoPagina[];
    paginasAnterior?: SeoPagina[];
    oportunidades?: { consulta: string; impressoes: number; posicao: number }[];
    novas?: { consulta: string; impressoes: number }[];
  };
  psi?: { url?: string; nota?: number; erro?: string }[];
  recomendacoes?: SeoRecomendacao[];
  conversoes?: { dia: string; evento: string; caminho?: string; canal: string; total: number }[] | null;
};
export type SeoSnapshot = { id: string; periodo: string; gerado_em: Date; criticos: number; dados: SeoDados };

export type SeoAcao = {
  id: string; criada_em: Date; tipo: string; chave: string; alvo: string; descricao: string; status: string;
  linha_base: Record<string, unknown> | null; avaliar_em: string | null; resultado: Record<string, unknown> | null;
  nota: string | null; atualizada_em: Date; atualizada_por: string;
};

export type Pauta = {
  id: string; slug: string; titulo: string; palavra_chave: string; publico: string; justificativa: string; beneficio: string;
  categoria: string; origem: string; status: string; previsto_para: string | null; rascunho: string | null;
  rascunho_hash: string | null; aprovado_hash: string | null; comentario: string | null; dados: Record<string, unknown>;
  criada_em: Date; atualizada_em: Date; atualizada_por: string;
};

// null vira NULL no SQL (e não o JSON `null`, que as colunas recusam).
const json = (v: unknown) => (v == null ? null : JSON.stringify(v));
const semTabela = (e: unknown) => (e as { code?: string }).code === "42P01";

export async function loadSeoOverview(pool: pg.Pool): Promise<{
  ultimo: SeoSnapshot | null; historico: SeoSnapshot[]; acoes: SeoAcao[]; pautas: Pauta[]; semTabela?: true;
}> {
  try {
    const [s, a, p] = await Promise.all([
      pool.query<SeoSnapshot>("select id::text, periodo, gerado_em, criticos, dados from app_private.seo_snapshots order by gerado_em desc limit 26"),
      pool.query<SeoAcao>(`select id::text, criada_em, tipo, chave, alvo, descricao, status, linha_base, avaliar_em::text, resultado, nota,
        atualizada_em, atualizada_por from app_private.seo_acoes order by atualizada_em desc limit 200`),
      pool.query<Pauta>(`select id::text, slug, titulo, palavra_chave, publico, justificativa, beneficio, categoria, origem, status,
        previsto_para::text, rascunho, rascunho_hash, aprovado_hash, comentario, dados, criada_em, atualizada_em, atualizada_por
        from app_private.journal_pautas order by coalesce(previsto_para, '9999-12-31'), criada_em limit 300`),
    ]);
    return { ultimo: s.rows[0] ?? null, historico: s.rows, acoes: a.rows, pautas: p.rows };
  } catch (e) {
    // Migração 050 ainda não aplicada neste banco: o painel avisa em vez de quebrar.
    if (semTabela(e)) return { ultimo: null, historico: [], acoes: [], pautas: [], semTabela: true };
    throw e;
  }
}

export async function saveSeoSnapshot(pool: pg.Pool, periodo: "semanal" | "mensal" | "manual", criticos: number, dados: SeoDados) {
  await pool.query("insert into app_private.seo_snapshots (periodo, criticos, dados) values ($1, $2, $3::jsonb)",
    [periodo, criticos, JSON.stringify(dados)]);
}

// ---------- recomendações → histórico de ações ----------

/** Registra as recomendações do monitor como ações abertas, sem duplicar a mesma chave enquanto estiver aberta ou aceita. */
export async function registrarRecomendacoes(pool: pg.Pool, recs: SeoRecomendacao[], linhaBase: (r: SeoRecomendacao) => Record<string, unknown> | null) {
  let novas = 0;
  for (const r of recs) {
    if (!r.chave) continue;
    const q = await pool.query(
      `insert into app_private.seo_acoes (tipo, chave, alvo, descricao, linha_base) values ('recomendacao', $1, $2, $3, $4::jsonb)
       on conflict (chave) where status in ('aberta', 'aceita') do nothing`,
      [r.chave.slice(0, 300), r.onde.slice(0, 500), `${r.acao}: ${r.porque}`.slice(0, 2000), json(linhaBase(r))]);
    novas += q.rowCount ?? 0;
  }
  return novas;
}

/** Ações feitas há tempo suficiente: compara com a linha de base. Amostra pequena não vira conclusão. */
export async function avaliarAcoes(pool: pg.Pool, paginas: SeoPagina[], hoje = new Date()) {
  const { rows } = await pool.query<SeoAcao>(
    `select id::text, alvo, linha_base, avaliar_em::text from app_private.seo_acoes
     where status = 'feita' and avaliar_em is not null and avaliar_em <= $1::date`, [hoje.toISOString().slice(0, 10)]);
  const porPagina = new Map(paginas.map((p) => [p.pagina, p]));
  let avaliadas = 0;
  for (const a of rows) {
    const resultado = compararComLinhaBase(a.linha_base, porPagina.get(a.alvo) ?? null);
    await pool.query(`update app_private.seo_acoes set status = 'avaliada', resultado = $2::jsonb, atualizada_em = now(), atualizada_por = 'monitor'
      where id = $1 and status = 'feita'`, [a.id, json(resultado)]);
    avaliadas++;
  }
  return avaliadas;
}

export const AMOSTRA_MINIMA = { impressoes: 100, cliques: 20 };

export function compararComLinhaBase(base: Record<string, unknown> | null, agora: SeoPagina | null) {
  const b = base as { cliques?: number; impressoes?: number; posicao?: number } | null;
  if (!b || typeof b.impressoes !== "number") return { conclusao: "sem_linha_base" };
  if (!agora) return { conclusao: "sem_dados_agora", antes: b };
  const antes = { cliques: b.cliques ?? 0, impressoes: b.impressoes, posicao: b.posicao ?? null };
  const depois = { cliques: agora.cliques, impressoes: agora.impressoes, posicao: agora.posicao };
  if (Math.max(antes.impressoes, depois.impressoes) < AMOSTRA_MINIMA.impressoes) return { conclusao: "amostra_insuficiente", antes, depois };
  const ctrA = antes.impressoes ? antes.cliques / antes.impressoes : 0;
  const ctrD = depois.impressoes ? depois.cliques / depois.impressoes : 0;
  // Só conta como efeito variação grande o bastante para não ser ruído de semana para semana.
  const conclusao = ctrD >= ctrA * 1.25 && depois.cliques - antes.cliques >= 5 ? "melhorou"
    : ctrD <= ctrA * 0.75 && antes.cliques - depois.cliques >= 5 ? "piorou" : "sem_mudanca_clara";
  return { conclusao, antes: { ...antes, ctr: ctrA }, depois: { ...depois, ctr: ctrD } };
}

// ---------- decisões do operador ----------

export type DecisaoAcao = "aceitar" | "recusar" | "feita" | "descartar";
const PROXIMO_ACAO: Record<DecisaoAcao, { de: string[]; para: string }> = {
  aceitar: { de: ["aberta"], para: "aceita" },
  recusar: { de: ["aberta", "aceita"], para: "recusada" },
  descartar: { de: ["aberta", "aceita"], para: "descartada" },
  feita: { de: ["aberta", "aceita"], para: "feita" },
};

/** Avaliação 28 dias depois de feita: janela que o Search Console precisa para refletir a mudança. */
export async function decidirAcao(pool: pg.Pool, id: string, decisao: DecisaoAcao, quem: string, nota?: string) {
  const t = PROXIMO_ACAO[decisao];
  const { rowCount } = await pool.query(
    `update app_private.seo_acoes set status = $2, nota = coalesce($3, nota), atualizada_em = now(), atualizada_por = $4,
       avaliar_em = case when $2 = 'feita' then (current_date + 28) else avaliar_em end
     where id = $1 and status = any($5::text[])`, [id, t.para, nota ?? null, quem.slice(0, 120), t.de]);
  return (rowCount ?? 0) > 0;
}

export type DecisaoPauta = "aprovar_pauta" | "recusar" | "aprovar_texto" | "pedir_alteracoes";
const PROXIMO_PAUTA: Record<DecisaoPauta, { de: string[]; para: string }> = {
  aprovar_pauta: { de: ["sugerida"], para: "pauta_aprovada" },
  recusar: { de: ["sugerida", "pauta_aprovada", "em_revisao", "alteracoes_pedidas"], para: "recusada" },
  aprovar_texto: { de: ["em_revisao"], para: "aprovada" },
  pedir_alteracoes: { de: ["em_revisao"], para: "alteracoes_pedidas" },
};

/**
 * Aprovar o texto exige o hash do rascunho que a pessoa leu: se o texto mudou depois de aberto, a aprovação é recusada.
 * A publicação (script `journal:sincronizar` + deploy) só publica o arquivo cujo hash é o aprovado.
 */
export async function decidirPauta(pool: pg.Pool, id: string, decisao: DecisaoPauta, quem: string, comentario?: string, hashLido?: string) {
  const t = PROXIMO_PAUTA[decisao];
  if (decisao === "pedir_alteracoes" && !comentario?.trim()) return { ok: false as const, motivo: "comentario_obrigatorio" };
  if (decisao === "aprovar_texto" && !hashLido) return { ok: false as const, motivo: "hash_obrigatorio" };
  const { rowCount } = await pool.query(
    `update app_private.journal_pautas set status = $2, comentario = coalesce($3, comentario), atualizada_em = now(), atualizada_por = $4,
       aprovado_hash = case when $2 = 'aprovada' then rascunho_hash else aprovado_hash end
     where id = $1 and status = any($5::text[]) and ($2 <> 'aprovada' or rascunho_hash = $6)`,
    [id, t.para, comentario?.trim() || null, quem.slice(0, 120), t.de, hashLido ?? null]);
  return (rowCount ?? 0) > 0 ? { ok: true as const } : { ok: false as const, motivo: "estado_ou_texto_mudou" };
}

// ---------- esteira editorial (sincronização com o repositório) ----------

export type PautaEntrada = Pick<Pauta, "slug" | "titulo" | "palavra_chave" | "publico" | "justificativa" | "beneficio" | "categoria" | "origem"> & {
  previsto_para?: string | null; status?: string; rascunho?: string | null; rascunho_hash?: string | null; dados?: Record<string, unknown>;
};

/**
 * Sugestão nova entra como 'sugerida'. Pauta existente só recebe o rascunho (vai para 'em_revisao') ou vira 'publicada';
 * decisões do fundador nunca são sobrescritas pela sincronização.
 */
export async function sincronizarPauta(pool: pg.Pool, p: PautaEntrada) {
  await pool.query(
    `insert into app_private.journal_pautas (slug, titulo, palavra_chave, publico, justificativa, beneficio, categoria, origem, status,
       previsto_para, rascunho, rascunho_hash, dados)
     values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9, 'sugerida'), $10::date, $11, $12, coalesce($13::jsonb, '{}'::jsonb))
     on conflict (slug) do update set
       titulo = excluded.titulo, previsto_para = coalesce(excluded.previsto_para, journal_pautas.previsto_para),
       rascunho = coalesce(excluded.rascunho, journal_pautas.rascunho),
       rascunho_hash = coalesce(excluded.rascunho_hash, journal_pautas.rascunho_hash),
       status = case
         when excluded.status = 'publicada' then 'publicada'
         when excluded.rascunho_hash is not null and excluded.rascunho_hash is distinct from journal_pautas.rascunho_hash
              and journal_pautas.status in ('pauta_aprovada', 'em_producao', 'alteracoes_pedidas', 'aprovada', 'em_revisao') then 'em_revisao'
         else journal_pautas.status end,
       aprovado_hash = case when excluded.rascunho_hash is not null and excluded.rascunho_hash is distinct from journal_pautas.rascunho_hash
                              and journal_pautas.status <> 'publicada'
                            then null else journal_pautas.aprovado_hash end,
       atualizada_em = now(), atualizada_por = 'sincronizacao'`,
    [p.slug, p.titulo, p.palavra_chave, p.publico, p.justificativa, p.beneficio, p.categoria, p.origem, p.status ?? null,
      p.previsto_para ?? null, p.rascunho ?? null, p.rascunho_hash ?? null, p.dados ? JSON.stringify(p.dados) : null]);
}

/** Sugestões do monitor (consultas novas com volume) viram pautas 'sugerida', sem sobrescrever as existentes. */
export async function sugerirPautasDoMonitor(pool: pg.Pool, sugestoes: PautaEntrada[]) {
  let n = 0;
  for (const s of sugestoes) {
    const r = await pool.query(
      `insert into app_private.journal_pautas (slug, titulo, palavra_chave, publico, justificativa, beneficio, categoria, origem, dados)
       values ($1, $2, $3, $4, $5, $6, $7, 'monitor', coalesce($8::jsonb, '{}'::jsonb)) on conflict (slug) do nothing`,
      [s.slug, s.titulo, s.palavra_chave, s.publico, s.justificativa, s.beneficio, s.categoria, s.dados ? JSON.stringify(s.dados) : null]);
    n += r.rowCount ?? 0;
  }
  return n;
}
