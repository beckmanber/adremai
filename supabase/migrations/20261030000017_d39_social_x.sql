-- D39 (30/10/2026): presença do Adremai no X. Duas automações independentes, da PLATAFORMA (não de
-- empresa cliente): o diário de desenvolvimento (posts sobre alterações verificadas) e o Boletim
-- Meteorológico Inútil (um post por dia). Tudo em app_private: usuário não lê nem escreve; quem
-- grava é o servidor/CLI de operação, e o painel interno lê com a conexão do servidor.

create table app_private.social_automations (
  id text primary key check (id in ('diario_dev', 'boletim_clima')),
  status text not null check (status in ('ativa', 'pausada')),
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  updated_by text not null default 'migracao'
);
-- O boletim nasce pausado: ligar exige confirmar custo e agendador com o fundador.
insert into app_private.social_automations (id, status, note) values
  ('diario_dev', 'ativa', 'Posts sobre alterações verificadas; NÃOPOSTÁVEL bloqueia.'),
  ('boletim_clima', 'pausada', 'Aguarda confirmação de custo e do agendador antes de ligar.');

-- Commits conhecidos (espelho do diário local em .git), com a decisão de publicação de cada um.
create table app_private.social_changes (
  sha text primary key check (sha ~ '^[0-9a-f]{40}$'),
  subject text not null check (char_length(subject) <= 200),
  committed_at timestamptz not null,
  request_id uuid,
  nopost boolean not null,
  origin text not null check (origin in ('conhecida', 'incerta')),
  reason text check (char_length(reason) <= 200),
  kind text not null check (kind in ('alteracao', 'registro')),
  post_id uuid,
  dismissed_reason text check (char_length(dismissed_reason) <= 300),
  recorded_at timestamptz not null default now()
);

create table app_private.social_posts (
  id uuid primary key default gen_random_uuid(),
  automation text not null references app_private.social_automations (id),
  status text not null check (status in ('enviando', 'publicado', 'falhou', 'efeito_desconhecido',
    'bloqueado_naopostavel', 'bloqueado_origem', 'bloqueado_seguranca', 'bloqueado_limite', 'bloqueado_pausa', 'sem_dados')),
  idempotency_key text not null check (char_length(idempotency_key) between 3 and 200),
  -- Texto só de post publicado ou tentado; barrado por segurança fica sem texto (pode conter o segredo).
  text text check (char_length(text) <= 1000),
  text_sha256 text,
  text_skeleton text,
  reasons jsonb not null default '[]'::jsonb,
  change_shas text[] not null default '{}',
  stage text check (stage in ('real', 'teste', 'incompleto')),
  data jsonb not null default '{}'::jsonb,
  x_post_id text,
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  created_at timestamptz not null default now(),
  published_at timestamptz
);
-- Idempotência: uma chave só pode estar "em voo" ou publicada uma vez. Efeito desconhecido (timeout
-- depois do envio) também segura a chave: só a operação reconcilia, nunca uma nova tentativa cega.
create unique index social_posts_one_live on app_private.social_posts (idempotency_key)
  where status in ('enviando', 'publicado', 'efeito_desconhecido');
create unique index social_posts_no_duplicate_text on app_private.social_posts (text_sha256) where status = 'publicado';
create index social_posts_recent on app_private.social_posts (automation, created_at desc);

revoke all on app_private.social_automations, app_private.social_changes, app_private.social_posts from public, anon, authenticated;
