-- Gerador de vídeos (design de 11/12/2026, Plano 1: fundação). Um pedido de vídeo (video_jobs) nasce de um pedido
-- do fundador, de uma tarefa que ele ativou ou de uma rotina que ele configurou; passa por etapas com checkpoint e,
-- aprovado no QA, vira uma peça pronta do Estúdio. O MP4 fica no Storage privado (bucket estudio-videos, só o
-- servidor acessa), não no banco: o limite de 4 MiB de studio_files não comporta um Reel de 40 s.
-- Só o servidor escreve (funções security definer, service_role); membros leem os próprios pedidos por RLS.

create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  origin text not null check (origin in ('pedido', 'tarefa', 'rotina')),
  origin_ref uuid,
  request text not null check (char_length(request) between 1 and 2000),
  stage text not null default 'contexto' check (stage in ('contexto', 'roteiro', 'audio', 'composicao', 'render', 'qa', 'entrega', 'pronto', 'falhou', 'pausado')),
  attempt int not null default 0 check (attempt between 0 and 20),
  brand_hash text check (brand_hash ~ '^[0-9a-f]{64}$'),
  failure text check (char_length(failure) <= 500),
  cost_micros bigint not null default 0 check (cost_micros >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index video_jobs_company on public.video_jobs (company_id, created_at desc);
alter table public.video_jobs enable row level security;
revoke all on public.video_jobs from public, anon, authenticated;
-- D37: o cliente vê o andamento, não o diagnóstico interno (failure) nem custos (cost_micros, brand_hash).
grant select (id, tenant_id, company_id, origin, origin_ref, request, stage, attempt, created_at, updated_at, finished_at) on public.video_jobs to authenticated;
create policy video_jobs_read on public.video_jobs for select to authenticated using ((select app_private.is_member(tenant_id)));

-- Roteiro, timeline, código da composição e relatórios de QA por tentativa: auditoria e reavaliação. Sem acesso de usuário.
create table app_private.video_artifacts (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.video_jobs (id) on delete cascade,
  attempt int not null check (attempt between 0 and 20),
  kind text not null check (kind in ('roteiro', 'timeline', 'composicao', 'qa')),
  body jsonb not null check (octet_length(body::text) <= 262144),
  created_at timestamptz not null default now()
);
create index video_artifacts_job on app_private.video_artifacts (job_id, attempt);
alter table app_private.video_artifacts enable row level security;
revoke all on app_private.video_artifacts from public, anon, authenticated;

-- Peças de vídeo geradas: arquivo no Storage (caminho e hash), ligadas ao pedido.
alter table public.studio_pieces
  add column storage_path text check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.mp4$'),
  add column cover_path text check (cover_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'),
  add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  add column seconds numeric(5, 2) check (seconds > 0 and seconds <= 40),
  add column video_job_id uuid unique references public.video_jobs (id) on delete set null;
-- Vídeo no Storage pode passar de 4 MiB (Reel de 40 s ≈ 10 MB; teto do bucket: 50 MB).
alter table public.studio_pieces drop constraint studio_pieces_bytes_check;
alter table public.studio_pieces add constraint studio_pieces_bytes_check
  check (bytes between 1 and (case when storage_path is null then 4194304 else 52428800 end));

create function public.create_video_job(p_tenant uuid, p_company uuid, p_origin text, p_origin_ref uuid, p_request text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company and archived_at is null;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  insert into public.video_jobs (tenant_id, company_id, origin, origin_ref, request)
  values (p_tenant, p_company, p_origin, p_origin_ref, left(trim(p_request), 2000)) returning id into v_id;
  return v_id;
end;
$$;

-- Avança a etapa (checkpoint). Pedido encerrado (pronto ou falhou) não volta.
create function public.advance_video_job(p_job uuid, p_stage text, p_attempt int, p_failure text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_stage text;
begin
  select stage into v_stage from public.video_jobs where id = p_job for update;
  if not found then raise exception 'video_job_not_found' using errcode = 'P0002'; end if;
  if v_stage in ('pronto', 'falhou') then raise exception 'video_job_closed' using errcode = 'P0001'; end if;
  if p_stage = 'pronto' then raise exception 'use_finish_video_job' using errcode = 'P0001'; end if;
  update public.video_jobs set stage = p_stage, attempt = p_attempt, failure = case when p_stage in ('falhou', 'pausado') then left(p_failure, 500) else null end,
    updated_at = now(), finished_at = case when p_stage = 'falhou' then now() else null end where id = p_job;
end;
$$;

create function public.record_video_artifact(p_job uuid, p_attempt int, p_kind text, p_body jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app_private.video_artifacts (job_id, attempt, kind, body) values (p_job, p_attempt, p_kind, p_body);
end;
$$;

-- Termina o pedido aprovado no QA: cria a peça pronta do Estúdio. Idempotente: repetir devolve a mesma peça.
create function public.finish_video_job(p_job uuid, p_storage_path text, p_sha256 text, p_seconds numeric, p_cover_path text, p_bytes int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_job public.video_jobs; v_piece uuid;
begin
  select * into v_job from public.video_jobs where id = p_job for update;
  if not found then raise exception 'video_job_not_found' using errcode = 'P0002'; end if;
  select id into v_piece from public.studio_pieces where video_job_id = p_job;
  if v_piece is not null then return v_piece; end if;
  -- Só depois do QA aprovado (etapa de entrega, ou entrega pausada por falha de Storage).
  if v_job.stage not in ('entrega', 'pausado') then raise exception 'video_job_not_delivering' using errcode = 'P0001'; end if;
  if p_storage_path is distinct from v_job.tenant_id::text || '/' || v_job.company_id::text || '/' || p_job::text || '.mp4'
    or (p_cover_path is not null and p_cover_path <> v_job.tenant_id::text || '/' || v_job.company_id::text || '/' || p_job::text || '.jpg') then
    raise exception 'video_path_mismatch' using errcode = '22023';
  end if;
  insert into public.studio_pieces (tenant_id, company_id, format, title, direction, status, mime, bytes, storage_path, cover_path, sha256, seconds, video_job_id, ready_at)
  values (v_job.tenant_id, v_job.company_id, 'video', left(v_job.request, 250), case when v_job.origin = 'pedido' then 'descrita' else 'automatica' end,
    'pronta', 'video/mp4', p_bytes, p_storage_path, p_cover_path, p_sha256, p_seconds, p_job, now())
  returning id into v_piece;
  update public.video_jobs set stage = 'pronto', updated_at = now(), finished_at = now(), failure = null where id = p_job;
  return v_piece;
end;
$$;

revoke all on function public.create_video_job(uuid, uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.advance_video_job(uuid, text, int, text) from public, anon, authenticated;
revoke all on function public.record_video_artifact(uuid, int, text, jsonb) from public, anon, authenticated;
revoke all on function public.finish_video_job(uuid, text, text, numeric, text, int) from public, anon, authenticated;
grant execute on function public.create_video_job(uuid, uuid, text, uuid, text) to service_role;
grant execute on function public.advance_video_job(uuid, text, int, text) to service_role;
grant execute on function public.record_video_artifact(uuid, int, text, jsonb) to service_role;
grant execute on function public.finish_video_job(uuid, text, text, numeric, text, int) to service_role;
