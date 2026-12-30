-- D42 (04/11/2026): operação autônoma do Instagram da PRÓPRIA marca (não de empresa cliente).
-- O Adremai desenvolve pauta, roteiro, vídeo (Remotion), legenda e capa, e publica um Reel por dia
-- no horário configurado (America/Sao_Paulo), depois de verificações automáticas. Tudo em app_private:
-- usuário não lê nem escreve; quem grava é o worker/CLI de operação com a conexão do servidor.
-- A verba de IA passa pela camada de controle (workspace interno da marca, mandato com teto e
-- 'platform_live'); aqui fica só o registro editorial e o estado da publicação.

create table app_private.content_settings (
  id smallint primary key default 1 check (id = 1),
  -- pausada: nada acontece; gerar: gera e deixa pronto para revisão, sem publicar; ativa: gera e publica.
  status text not null default 'pausada' check (status in ('pausada', 'gerar', 'ativa')),
  publish_time time not null default '12:00',
  timezone text not null default 'America/Sao_Paulo' check (timezone = 'America/Sao_Paulo'),
  start_date date not null default '2026-11-05',
  -- Geração antecipada: começa N horas antes do horário de publicação.
  lead_hours int not null default 6 check (lead_hours between 1 and 20),
  -- Atraso máximo tolerado para publicar; passou disso, o conteúdo do dia é marcado perdido (sem fila atrasada).
  grace_minutes int not null default 45 check (grace_minutes between 5 and 180),
  -- Teto de IA por conteúdo (micros de USD), além do teto do mandato e do teto global de IA real.
  item_cap_micros bigint not null default 600000 check (item_cap_micros between 0 and 5000000),
  research boolean not null default true,
  narration boolean not null default false,
  -- Camada de controle (workspace interno da marca): de onde vêm mandato, execuções e verba.
  tenant_id uuid,
  company_id uuid,
  mandate_id uuid,
  owner_user_id uuid,
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  updated_by text not null default 'migracao'
);
insert into app_private.content_settings (id, note) values (1, 'Nasce pausada: gerar exige verba de IA autorizada; publicar exige conta conectada e confirmação do fundador.');

create table app_private.content_items (
  id uuid primary key default gen_random_uuid(),
  -- Um conteúdo por dia (data do horário de publicação em São Paulo).
  slot_date date not null unique,
  scheduled_at timestamptz not null,
  status text not null default 'planejado' check (status in (
    'planejado', 'gerando', 'reprovado', 'bloqueado_verba', 'falhou_geracao', 'pronto',
    'publicando', 'publicado', 'efeito_desconhecido', 'falhou_publicacao', 'perdido', 'cancelado')),
  pillar text,
  run_id uuid,
  agent_version text,
  prompt_sha256 text,
  brand_version text,
  simulated boolean not null default false,
  script jsonb,
  caption text check (char_length(caption) <= 2200),
  checks jsonb,
  sources jsonb not null default '[]'::jsonb,
  fingerprint jsonb,
  -- Arquivos no Storage privado (caminhos, tamanho, sha256) e metadados conferidos do vídeo.
  files jsonb not null default '{}'::jsonb,
  video jsonb,
  render_seconds numeric,
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  attempts int not null default 0,
  error text check (char_length(error) <= 2000),
  -- Publicação na Meta: contêiner criado (guardado antes do publish) e mídia publicada.
  ig_container_id text,
  ig_media_id text unique,
  ig_permalink text,
  publish_started_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'publicado') = (ig_media_id is not null and published_at is not null))
);
create index content_items_status on app_private.content_items (status, scheduled_at);

create table app_private.content_events (
  id bigint generated always as identity primary key,
  item_id uuid references app_private.content_items (id) on delete cascade,
  kind text not null check (char_length(kind) <= 60),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index content_events_item on app_private.content_events (item_id, id);

-- Conta profissional do Instagram da marca (Instagram API com login do Instagram). O token é guardado
-- CIFRADO (AES-256-GCM, chave só no ambiente do worker: IG_TOKEN_KEY); o banco nunca vê o texto claro.
create table app_private.ig_account (
  id smallint primary key default 1 check (id = 1),
  ig_user_id text not null check (ig_user_id ~ '^\d{5,30}$'),
  username text not null check (char_length(username) <= 60),
  token_cipher text not null,
  token_iv text not null,
  token_tag text not null,
  token_expires_at timestamptz,
  token_refreshed_at timestamptz,
  status text not null default 'conectada' check (status in ('conectada', 'token_invalido', 'desconectada')),
  last_error text check (char_length(last_error) <= 500),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

revoke all on app_private.content_settings, app_private.content_items, app_private.content_events, app_private.ig_account from public, anon, authenticated;
