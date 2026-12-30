-- Operação de SEO e do Adremai Journal (/operacao/seo, ADR 0042). Três tabelas internas, sem dado pessoal de visitante:
--   seo_snapshots   retrato de cada execução do monitor (auditoria pública, Search Console, PageSpeed, totais do D1, recomendações);
--   seo_acoes       histórico de decisões e mudanças (o que se decidiu, linha de base, quando avaliar e o resultado medido);
--   journal_pautas  esteira editorial (sugestão → aprovação da pauta → produção → revisão do fundador → publicado).
-- Tudo em app_private: sem RLS de usuário, sem grant a anon/authenticated. Lido e escrito só pelo servidor
-- (rota de operador conferida por isOperator e worker do Trigger). Nenhuma função nova, nenhum gatilho, nenhuma
-- alteração em tabela existente.

create table app_private.seo_snapshots (
  id bigint generated always as identity primary key,
  periodo text not null check (periodo in ('semanal', 'mensal', 'manual')),
  gerado_em timestamptz not null default now(),
  criticos int not null default 0 check (criticos >= 0),
  dados jsonb not null check (jsonb_typeof(dados) = 'object' and octet_length(dados::text) <= 1048576)
);
create index seo_snapshots_recentes on app_private.seo_snapshots (gerado_em desc);

create table app_private.seo_acoes (
  id bigint generated always as identity primary key,
  criada_em timestamptz not null default now(),
  -- recomendacao: proposta pelo monitor; decisao: escolha do fundador; mudanca: alteração feita no site; publicacao: artigo no ar.
  tipo text not null check (tipo in ('recomendacao', 'decisao', 'mudanca', 'publicacao')),
  chave text not null check (length(chave) between 1 and 300),   -- identidade estável (ex.: "titulo:/journal/x") para não duplicar
  alvo text not null default '' check (length(alvo) <= 500),     -- página ou consulta
  descricao text not null check (length(descricao) between 1 and 2000),
  status text not null default 'aberta' check (status in ('aberta', 'aceita', 'recusada', 'feita', 'avaliada', 'descartada')),
  linha_base jsonb check (linha_base is null or jsonb_typeof(linha_base) = 'object'),
  avaliar_em date,
  resultado jsonb check (resultado is null or jsonb_typeof(resultado) = 'object'),
  nota text check (nota is null or length(nota) <= 2000),
  atualizada_em timestamptz not null default now(),
  atualizada_por text not null default 'sistema' check (length(atualizada_por) <= 120)
);
create unique index seo_acoes_chave_aberta on app_private.seo_acoes (chave) where status in ('aberta', 'aceita');
create index seo_acoes_recentes on app_private.seo_acoes (atualizada_em desc);

create table app_private.journal_pautas (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  titulo text not null check (length(titulo) between 3 and 200),
  palavra_chave text not null default '' check (length(palavra_chave) <= 200),
  publico text not null default '' check (length(publico) <= 1000),
  justificativa text not null default '' check (length(justificativa) <= 4000),
  beneficio text not null default '' check (length(beneficio) <= 2000),
  categoria text not null default '' check (length(categoria) <= 40),
  origem text not null default 'redacao' check (origem in ('redacao', 'monitor', 'fundador')),
  status text not null default 'sugerida' check (status in (
    'sugerida', 'pauta_aprovada', 'em_producao', 'em_revisao', 'alteracoes_pedidas', 'aprovada', 'publicada', 'recusada')),
  previsto_para date,
  rascunho text check (rascunho is null or length(rascunho) <= 200000),   -- Markdown do texto em revisão (cópia do repositório)
  rascunho_hash text check (rascunho_hash is null or rascunho_hash ~ '^[a-f0-9]{64}$'),
  aprovado_hash text check (aprovado_hash is null or aprovado_hash ~ '^[a-f0-9]{64}$'), -- aprovação vale só para este texto exato
  comentario text check (comentario is null or length(comentario) <= 4000),
  dados jsonb not null default '{}'::jsonb check (jsonb_typeof(dados) = 'object'),
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now(),
  atualizada_por text not null default 'sistema' check (length(atualizada_por) <= 120)
);
create index journal_pautas_status on app_private.journal_pautas (status, previsto_para);

alter table app_private.seo_snapshots enable row level security;
alter table app_private.seo_acoes enable row level security;
alter table app_private.journal_pautas enable row level security;
revoke all on app_private.seo_snapshots from public, anon, authenticated;
revoke all on app_private.seo_acoes from public, anon, authenticated;
revoke all on app_private.journal_pautas from public, anon, authenticated;
