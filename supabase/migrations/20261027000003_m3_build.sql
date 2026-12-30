-- Adremai M3 / F1 — jornada real de construção: spec → avaliação de compliance →
-- build em sandbox → prévia privada → gate de compliance → aprovação → publicação → rollback.
-- Reutiliza runs, mandatos, planos, aprovações, releases e efeitos externos do M1.

-- Separação de propósito: o fluxo da conversa (M2) e a construção (F1) não disputam
-- mandato nem despacho.
alter table public.runs add column purpose text not null default 'pipeline' check (purpose in ('pipeline', 'build'));
alter table public.mandates add column purpose text not null default 'pipeline' check (purpose in ('pipeline', 'build'));
-- Entrada da execução (ex.: descrição do pedido a interpretar). Dado do titular, nunca instrução.
alter table public.runs add column input jsonb check (input is null or pg_column_size(input) <= 16384);

-- ---------------------------------------------------------------------------
-- Specs e avaliações de compliance
-- ---------------------------------------------------------------------------

create table public.build_specs (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  version int not null check (version > 0),
  product_type text not null check (product_type in ('T1')),
  description text not null check (char_length(description) between 10 and 4000),
  spec jsonb not null,
  spec_hash text not null check (spec_hash ~ '^[0-9a-f]{64}$'),
  gaps jsonb not null default '[]'::jsonb,
  simulated boolean not null,
  status text not null default 'proposto' check (status in ('proposto', 'aceito', 'substituido')),
  run_id uuid,
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  gaps_acknowledged boolean not null default false,
  plan_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, version),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  foreign key (tenant_id, plan_id) references public.plans (tenant_id, id),
  check ((status = 'aceito') <= (accepted_at is not null))
);
create unique index build_specs_one_accepted on public.build_specs (company_id) where status = 'aceito';

create table public.compliance_assessments (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  spec_id uuid not null,
  rules_version text not null,
  jurisdiction text not null,
  requirements jsonb not null,
  data_matrix jsonb not null,
  documents jsonb not null,
  blockers jsonb not null,
  pending jsonb not null,
  assessment_hash text not null check (assessment_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (spec_id),
  foreign key (tenant_id, spec_id) references public.build_specs (tenant_id, id) on delete cascade,
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade
);

-- Ciência explícita do titular sobre pendências não críticas, vinculada à avaliação exata (CMP-02).
create table public.compliance_acknowledgments (
  tenant_id uuid not null,
  assessment_id uuid not null,
  assessment_hash text not null,
  items jsonb not null,
  acknowledged_by uuid not null references auth.users (id),
  acknowledged_at timestamptz not null default now(),
  primary key (assessment_id),
  foreign key (tenant_id, assessment_id) references public.compliance_assessments (tenant_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Builds, arquivos, prévias e implantações
-- ---------------------------------------------------------------------------

create table public.builds (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  spec_id uuid not null,
  run_id uuid not null,
  version int not null check (version > 0),
  status text not null default 'executando' check (status in ('executando', 'aprovado_nos_testes', 'falhou', 'cancelado')),
  execution text not null check (execution in ('e2b', 'simulado')),
  simulated_content boolean not null,
  commit_sha text check (commit_sha ~ '^[0-9a-f]{40}$'),
  parent_commit text check (parent_commit ~ '^[0-9a-f]{40}$'),
  artifact_hash text check (artifact_hash ~ '^[0-9a-f]{64}$'),
  manifest jsonb,
  report jsonb,
  iterations jsonb not null default '[]'::jsonb,
  sandbox_id text,
  failure text,
  release_id uuid,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, id),
  unique (run_id),
  unique (company_id, version),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, spec_id) references public.build_specs (tenant_id, id),
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  foreign key (tenant_id, release_id) references public.releases (tenant_id, id)
);

-- Código gerado: imutável depois de gravado (o hash aprovado precisa corresponder ao conteúdo).
create table public.build_files (
  tenant_id uuid not null,
  build_id uuid not null,
  path text not null check (char_length(path) between 1 and 300),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size int not null check (size >= 0 and size <= 262144),
  content text not null,
  primary key (build_id, path),
  foreign key (tenant_id, build_id) references public.builds (tenant_id, id) on delete cascade
);
create trigger build_files_append_only before update or delete on public.build_files
  for each row execute function app_private.forbid_mutation();

alter table public.releases add column build_id uuid;
alter table public.releases add constraint releases_build_fk foreign key (tenant_id, build_id) references public.builds (tenant_id, id);

create table public.previews (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  build_id uuid not null,
  run_id uuid,
  execution text not null check (execution in ('e2b', 'simulado')),
  status text not null default 'ativa' check (status in ('ativa', 'encerrada', 'expirada')),
  sandbox_id text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, build_id) references public.builds (tenant_id, id)
);

-- Segredos da prévia (token de tráfego E2B, origem e link de configuração): só servidor.
create table app_private.preview_secrets (
  preview_id uuid primary key references public.previews (id) on delete cascade,
  upstream text,
  traffic_token text,
  setup_token text
);
revoke all on app_private.preview_secrets from public, anon, authenticated;

create table public.deployments (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  release_id uuid not null,
  kind text not null check (kind in ('publicacao', 'rollback')),
  target text not null,
  status text not null default 'publicando' check (status in ('publicando', 'publicado', 'falhou', 'substituido', 'desconhecido')),
  simulated boolean not null,
  url text,
  remote_id text,
  approval_id uuid not null,
  idempotency_key text not null,
  requested_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, release_id) references public.releases (tenant_id, id),
  foreign key (tenant_id, approval_id) references public.approvals (tenant_id, id)
);
create unique index deployments_one_live on public.deployments (company_id, target) where status = 'publicado';

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

create function app_private.run_held(p_tenant uuid, p_run uuid, p_worker text) returns public.runs
language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found or r.state <> 'running' or r.lease_owner is distinct from p_worker or r.lease_expires_at <= now() then
    raise exception 'run_not_held' using errcode = '42501';
  end if;
  return r;
end;
$$;

-- Proposta de spec gravada pela execução de interpretação (autoridade da run).
create function public.record_build_spec(p_tenant uuid, p_run uuid, p_worker text, p_description text, p_spec jsonb,
  p_spec_hash text, p_gaps jsonb, p_simulated boolean, p_assessment jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_id uuid; v_version int; v_assessment uuid;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  select id, version into v_id, v_version from public.build_specs where tenant_id = p_tenant and run_id = p_run;
  if found then return jsonb_build_object('spec_id', v_id, 'version', v_version, 'replayed', true); end if;
  perform 1 from public.companies where tenant_id = p_tenant and id = r.company_id for update;
  update public.build_specs set status = 'substituido' where tenant_id = p_tenant and company_id = r.company_id and status = 'proposto';
  select coalesce(max(version), 0) + 1 into v_version from public.build_specs where tenant_id = p_tenant and company_id = r.company_id;
  insert into public.build_specs (tenant_id, company_id, version, product_type, description, spec, spec_hash, gaps, simulated, run_id)
  values (p_tenant, r.company_id, v_version, 'T1', p_description, p_spec, p_spec_hash, coalesce(p_gaps, '[]'::jsonb), p_simulated, p_run)
  returning id into v_id;
  insert into public.compliance_assessments (tenant_id, company_id, spec_id, rules_version, jurisdiction, requirements, data_matrix,
    documents, blockers, pending, assessment_hash)
  values (p_tenant, r.company_id, v_id, p_assessment ->> 'rulesVersion', p_assessment ->> 'jurisdiction', p_assessment -> 'requirements',
    p_assessment -> 'dataMatrix', p_assessment -> 'documents', p_assessment -> 'blockers', p_assessment -> 'pending', p_assessment ->> 'hash')
  returning id into v_assessment;
  return jsonb_build_object('spec_id', v_id, 'version', v_version, 'assessment_id', v_assessment, 'replayed', false);
end;
$$;

-- Fundador aceita o escopo (= aprova o plano) e autoriza a construção: mandato de
-- propósito 'build' só com as fases e ferramentas necessárias (AC03, AC04).
create function public.accept_build_spec(p_actor uuid, p_tenant uuid, p_spec uuid, p_ack_gaps boolean,
  p_currency text, p_cap_micros bigint, p_valid_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.build_specs%rowtype; v_plan uuid; v_mandate uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into s from public.build_specs where tenant_id = p_tenant and id = p_spec for update;
  if not found then raise exception 'spec_not_found' using errcode = 'P0002'; end if;
  if s.status <> 'proposto' then raise exception 'spec_not_proposed' using errcode = 'P0001'; end if;
  if jsonb_array_length(s.gaps) > 0 and not p_ack_gaps then raise exception 'gaps_not_acknowledged' using errcode = 'P0001'; end if;
  update public.build_specs set status = 'substituido' where tenant_id = p_tenant and company_id = s.company_id and status = 'aceito';
  v_plan := public.create_plan(p_actor, p_tenant, s.company_id,
    jsonb_build_object('kind', 'build', 'spec_id', s.id, 'spec_hash', s.spec_hash, 'version', s.version, 'gaps', s.gaps));
  perform public.approve_plan(p_actor, p_tenant, v_plan);
  update public.mandates set status = 'revoked', revoked_at = now(), revoked_by = p_actor
  where tenant_id = p_tenant and company_id = s.company_id and purpose = 'build' and status = 'active';
  v_mandate := public.grant_mandate(p_actor, p_tenant, s.company_id, 'plano_aprovado', v_plan,
    '{"phases": ["building", "reviewing"], "tools": ["model.generate", "sandbox.exec"]}'::jsonb, p_currency, p_cap_micros, p_valid_until);
  update public.mandates set purpose = 'build' where id = v_mandate;
  update public.build_specs set status = 'aceito', accepted_by = p_actor, accepted_at = now(), gaps_acknowledged = p_ack_gaps, plan_id = v_plan
  where id = s.id;
  return jsonb_build_object('spec_id', s.id, 'plan_id', v_plan, 'mandate_id', v_mandate);
end;
$$;

-- Enfileira uma execução de construção/prévia ou de interpretação, com as mesmas
-- verificações do enqueue_run (espera da empresa, mandato, fase, kill switch).
create function public.enqueue_build_run(p_actor uuid, p_tenant uuid, p_company uuid, p_mandate uuid, p_phase text, p_idempotency_key text, p_input jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; m public.mandates%rowtype; v_hold boolean;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  select id into v_id from public.runs where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;
  select work_hold into v_hold from public.companies where tenant_id = p_tenant and id = p_company for share;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if v_hold then raise exception 'company_on_hold' using errcode = '42501'; end if;
  select * into m from public.mandates where tenant_id = p_tenant and id = p_mandate and company_id = p_company;
  if not found or m.status <> 'active' or m.valid_until <= now() then raise exception 'mandate_invalid' using errcode = '42501'; end if;
  if not (m.scope -> 'phases') ? p_phase then raise exception 'phase_out_of_scope' using errcode = '42501'; end if;
  -- Construção e prévia só com o mandato nascido do aceite do escopo (plano aprovado).
  if p_phase in ('building', 'reviewing') and m.purpose <> 'build' then raise exception 'build_mandate_required' using errcode = '42501'; end if;
  if app_private.is_killed(p_tenant) then raise exception 'kill_switch_active' using errcode = '42501'; end if;
  insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by, purpose, input)
  values (p_tenant, p_company, p_mandate, p_phase, 'queued', p_idempotency_key, p_actor, 'build', p_input)
  returning id into v_id;
  insert into public.run_events (tenant_id, run_id, kind, to_state, actor) values (p_tenant, v_id, 'created', 'queued', p_actor::text);
  insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
  values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', v_id), 'run.dispatch:' || v_id);
  return v_id;
end;
$$;

create function public.start_build(p_tenant uuid, p_run uuid, p_worker text, p_execution text, p_simulated_content boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; s public.build_specs%rowtype; v_id uuid; v_version int;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  select id, version into v_id, v_version from public.builds where tenant_id = p_tenant and run_id = p_run;
  if found then return jsonb_build_object('build_id', v_id, 'version', v_version, 'replayed', true); end if;
  select * into s from public.build_specs where tenant_id = p_tenant and company_id = r.company_id and status = 'aceito';
  if not found then raise exception 'no_accepted_spec' using errcode = 'P0001'; end if;
  perform 1 from public.companies where tenant_id = p_tenant and id = r.company_id for update;
  select coalesce(max(version), 0) + 1 into v_version from public.builds where tenant_id = p_tenant and company_id = r.company_id;
  insert into public.builds (tenant_id, company_id, spec_id, run_id, version, execution, simulated_content)
  values (p_tenant, r.company_id, s.id, p_run, v_version, p_execution, p_simulated_content) returning id into v_id;
  return jsonb_build_object('build_id', v_id, 'version', v_version, 'spec_id', s.id, 'replayed', false);
end;
$$;

create function public.record_build_files(p_tenant uuid, p_run uuid, p_worker text, p_build uuid, p_files jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare b public.builds%rowtype; n int;
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  select * into b from public.builds where tenant_id = p_tenant and id = p_build and run_id = p_run;
  if not found then raise exception 'build_not_found' using errcode = 'P0002'; end if;
  if b.commit_sha is not null then raise exception 'build_sealed' using errcode = 'P0001'; end if;
  insert into public.build_files (tenant_id, build_id, path, sha256, size, content)
  select p_tenant, p_build, f ->> 'path', f ->> 'sha256', (f ->> 'size')::int, f ->> 'content' from jsonb_array_elements(p_files) f
  on conflict (build_id, path) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Iteração de execução registrada antes da próxima tentativa (J1-06).
create function public.record_build_iteration(p_tenant uuid, p_run uuid, p_worker text, p_build uuid, p_iteration jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  update public.builds set iterations = iterations || jsonb_build_array(p_iteration), sandbox_id = p_iteration ->> 'sandboxId'
  where tenant_id = p_tenant and id = p_build and run_id = p_run;
  if not found then raise exception 'build_not_found' using errcode = 'P0002'; end if;
end;
$$;

-- Encerra o build. Aprovado nos testes ⇒ release 'built' vinculado a commit e hash.
create function public.finish_build(p_tenant uuid, p_run uuid, p_worker text, p_build uuid, p_status text,
  p_commit text, p_parent text, p_artifact_hash text, p_manifest jsonb, p_report jsonb, p_failure text, p_target text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b public.builds%rowtype; v_release uuid; v_files int;
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  if p_status not in ('aprovado_nos_testes', 'falhou') then raise exception 'invalid_build_status' using errcode = 'P0001'; end if;
  select * into b from public.builds where tenant_id = p_tenant and id = p_build and run_id = p_run for update;
  if not found then raise exception 'build_not_found' using errcode = 'P0002'; end if;
  if b.status <> 'executando' then return jsonb_build_object('build_id', b.id, 'release_id', b.release_id, 'replayed', true); end if;
  if p_status = 'aprovado_nos_testes' then
    -- Os arquivos gravados precisam corresponder exatamente ao manifesto aprovado nos testes.
    select count(*) into v_files from public.build_files bf
    join jsonb_array_elements(p_manifest) m on m ->> 'path' = bf.path and m ->> 'sha256' = bf.sha256
    where bf.build_id = b.id;
    if v_files <> jsonb_array_length(p_manifest) or v_files <> (select count(*) from public.build_files where build_id = b.id) then
      raise exception 'manifest_mismatch' using errcode = 'P0001';
    end if;
    insert into public.releases (tenant_id, company_id, commit_sha, artifact_hash, target, status, build_id)
    values (p_tenant, b.company_id, p_commit, p_artifact_hash, p_target, 'built', b.id) returning id into v_release;
  end if;
  update public.builds set status = p_status, commit_sha = p_commit, parent_commit = p_parent, artifact_hash = p_artifact_hash,
    manifest = p_manifest, report = p_report, failure = p_failure, release_id = v_release, finished_at = now()
  where id = b.id;
  return jsonb_build_object('build_id', b.id, 'release_id', v_release, 'replayed', false);
end;
$$;

-- Build de uma execução que terminou sem finish_build (cancelada, falha ou queda):
-- nunca fica "executando" para sempre nem vira sucesso.
create function public.settle_build_for_run(p_tenant uuid, p_run uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v text;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found or r.state not in ('cancelled', 'failed', 'succeeded') then return null; end if;
  v := case r.state when 'cancelled' then 'cancelado' else 'falhou' end;
  update public.builds set status = v, finished_at = now(),
    failure = coalesce(failure, case r.state when 'cancelled' then 'execução cancelada' else 'execução terminou sem resultado' end)
  where tenant_id = p_tenant and run_id = p_run and status = 'executando';
  return case when found then v end;
end;
$$;

create function public.record_preview(p_tenant uuid, p_run uuid, p_worker text, p_build uuid, p_execution text, p_sandbox text,
  p_expires timestamptz, p_upstream text, p_traffic_token text, p_setup_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_id uuid;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  select id into v_id from public.previews where tenant_id = p_tenant and run_id = p_run;
  if found then return v_id; end if;
  if not exists (select 1 from public.builds where tenant_id = p_tenant and id = p_build and company_id = r.company_id and status = 'aprovado_nos_testes') then
    raise exception 'build_not_previewable' using errcode = 'P0001';
  end if;
  update public.previews set status = 'encerrada', ended_at = now() where tenant_id = p_tenant and company_id = r.company_id and status = 'ativa';
  insert into public.previews (tenant_id, company_id, build_id, run_id, execution, sandbox_id, expires_at)
  values (p_tenant, r.company_id, p_build, p_run, p_execution, p_sandbox, p_expires) returning id into v_id;
  insert into app_private.preview_secrets (preview_id, upstream, traffic_token, setup_token) values (v_id, p_upstream, p_traffic_token, p_setup_token);
  return v_id;
end;
$$;

create function public.end_preview(p_tenant uuid, p_preview uuid, p_status text)
returns void language sql security definer set search_path = '' as $$
  update public.previews set status = p_status, ended_at = now()
  where tenant_id = p_tenant and id = p_preview and status = 'ativa' and p_status in ('encerrada', 'expirada');
$$;

-- Leitura dos segredos da prévia pelo proxy (servidor), só para prévia ativa e não expirada.
create function public.preview_upstream(p_preview uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('preview_id', p.id, 'tenant_id', p.tenant_id, 'company_id', p.company_id, 'execution', p.execution,
    'upstream', s.upstream, 'traffic_token', s.traffic_token, 'expires_at', p.expires_at)
  from public.previews p join app_private.preview_secrets s on s.preview_id = p.id
  where p.id = p_preview and p.status = 'ativa' and p.expires_at > now();
$$;

create function public.preview_setup_link(p_actor uuid, p_tenant uuid, p_preview uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select s.setup_token into v from public.previews p join app_private.preview_secrets s on s.preview_id = p.id
  where p.tenant_id = p_tenant and p.id = p_preview and p.status = 'ativa';
  return v;
end;
$$;

create function public.acknowledge_compliance(p_actor uuid, p_tenant uuid, p_assessment uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.compliance_assessments%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into a from public.compliance_assessments where tenant_id = p_tenant and id = p_assessment;
  if not found then raise exception 'assessment_not_found' using errcode = 'P0002'; end if;
  insert into public.compliance_acknowledgments (tenant_id, assessment_id, assessment_hash, items, acknowledged_by)
  values (p_tenant, a.id, a.assessment_hash, a.pending, p_actor)
  on conflict (assessment_id) do nothing;
  perform app_private.audit(p_tenant, p_actor::text, 'compliance.acknowledge', 'ok',
    jsonb_build_object('assessment_id', a.id, 'items', a.pending));
  return jsonb_build_object('assessment_id', a.id, 'items', jsonb_array_length(a.pending));
end;
$$;

-- Gate de compliance (CMP-01, CMP-02, CMP-10) para um release. Security invoker: com RLS
-- para usuários; o servidor (service_role) avalia qualquer empresa.
create function public.compliance_gate(p_release uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare rel record; v_blockers jsonb := '[]'::jsonb;
begin
  select r.id, r.status, b.status as build_status, b.execution, b.report, a.id as assessment_id, a.assessment_hash,
         a.blockers, a.pending, (k.assessment_id is not null) as acknowledged
  into rel
  from public.releases r
  join public.builds b on b.tenant_id = r.tenant_id and b.id = r.build_id
  join public.compliance_assessments a on a.tenant_id = b.tenant_id and a.spec_id = b.spec_id
  left join public.compliance_acknowledgments k on k.assessment_id = a.id and k.assessment_hash = a.assessment_hash
  where r.id = p_release;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  if rel.build_status <> 'aprovado_nos_testes' then v_blockers := v_blockers || '[{"id": "BUILD", "reason": "build não aprovado nos testes"}]'::jsonb; end if;
  if coalesce((rel.report -> 'verify' ->> 'passed')::boolean, false) is not true then
    v_blockers := v_blockers || '[{"id": "CMP-TESTES", "reason": "verificações de conformidade não aprovadas"}]'::jsonb;
  end if;
  v_blockers := v_blockers || coalesce(rel.blockers, '[]'::jsonb);
  if jsonb_array_length(rel.pending) > 0 and not rel.acknowledged then
    v_blockers := v_blockers || '[{"id": "CMP-CIENCIA", "reason": "pendências sem ciência registrada do titular"}]'::jsonb;
  end if;
  return jsonb_build_object('release_id', rel.id, 'assessment_id', rel.assessment_id, 'passed', jsonb_array_length(v_blockers) = 0,
    'blockers', v_blockers, 'pending', rel.pending, 'execution', rel.execution);
end;
$$;

-- Pedido de aprovação de publicação: só com gate aprovado. Vincula hash, commit e destino.
create function public.request_publish(p_actor uuid, p_tenant uuid, p_release uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.releases%rowtype; g jsonb; v_approval uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.releases where tenant_id = p_tenant and id = p_release for update;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  if r.status <> 'built' then raise exception 'release_not_built' using errcode = 'P0001'; end if;
  g := public.compliance_gate(p_release);
  if not (g ->> 'passed')::boolean then
    perform app_private.audit(p_tenant, p_actor::text, 'publish.request', 'denied', g);
    return jsonb_build_object('approval_id', null, 'gate', g);
  end if;
  v_approval := public.request_approval(p_tenant, r.company_id, p_actor::text, 'publish_release', r.artifact_hash, r.target, r.commit_sha,
    null, null, 'publish-policy-v1', jsonb_build_object('release_id', r.id, 'build_id', r.build_id, 'gate', g), 86400);
  return jsonb_build_object('approval_id', v_approval, 'gate', g);
end;
$$;

-- Publicação: consome a aprovação (uma única vez) e abre a implantação idempotente.
create function public.begin_deployment(p_actor uuid, p_tenant uuid, p_release uuid, p_kind text, p_simulated boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.releases%rowtype; v_approval uuid; v_id uuid; v_key text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.releases where tenant_id = p_tenant and id = p_release;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  v_key := 'deploy:' || r.company_id || ':' || r.artifact_hash || ':' || r.target || ':' || r.id;
  select id into v_id from public.deployments where tenant_id = p_tenant and idempotency_key = v_key;
  if found then return jsonb_build_object('deployment_id', v_id, 'replayed', true); end if;
  if not (public.compliance_gate(p_release) ->> 'passed')::boolean then raise exception 'compliance_blocked' using errcode = 'P0001'; end if;
  v_approval := public.authorize_release(p_tenant, p_release, p_actor::text);
  update public.releases set status = 'deploying' where id = r.id;
  insert into public.deployments (tenant_id, company_id, release_id, kind, target, simulated, approval_id, idempotency_key, requested_by)
  values (p_tenant, r.company_id, r.id, p_kind, r.target, p_simulated, v_approval, v_key, p_actor) returning id into v_id;
  return jsonb_build_object('deployment_id', v_id, 'replayed', false);
end;
$$;

create function public.complete_deployment(p_tenant uuid, p_deployment uuid, p_status text, p_url text, p_remote_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deployments%rowtype;
begin
  if p_status not in ('publicado', 'falhou', 'desconhecido') then raise exception 'invalid_deploy_status' using errcode = 'P0001'; end if;
  select * into d from public.deployments where tenant_id = p_tenant and id = p_deployment for update;
  if not found then raise exception 'deployment_not_found' using errcode = 'P0002'; end if;
  if d.status <> 'publicando' then return; end if;
  if p_status = 'publicado' then
    update public.deployments set status = 'substituido'
    where tenant_id = p_tenant and company_id = d.company_id and target = d.target and status = 'publicado';
    update public.releases set status = 'rolled_back'
    where tenant_id = p_tenant and company_id = d.company_id and target = d.target and status = 'published' and id <> d.release_id;
  end if;
  update public.deployments set status = p_status, url = p_url, remote_id = p_remote_id,
    verified_at = case when p_status = 'publicado' then now() end where id = d.id;
  update public.releases set status = case p_status when 'publicado' then 'published' when 'falhou' then 'failed' else status end,
    remote_deployment_id = p_remote_id where tenant_id = p_tenant and id = d.release_id;
  perform app_private.audit(p_tenant, d.requested_by::text, 'deployment.complete', p_status,
    jsonb_build_object('deployment_id', d.id, 'release_id', d.release_id, 'kind', d.kind, 'simulated', d.simulated));
end;
$$;

-- Rollback: novo release 'built' com o mesmo commit e hash de um release já publicado
-- antes; passa pelo mesmo gate e exige aprovação própria (J1-09).
create function public.prepare_rollback(p_actor uuid, p_tenant uuid, p_release uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.releases%rowtype; v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.releases where tenant_id = p_tenant and id = p_release;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.deployments where tenant_id = p_tenant and release_id = r.id and verified_at is not null) then
    raise exception 'release_never_published' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.deployments where tenant_id = p_tenant and release_id = r.id and status = 'publicado') then
    raise exception 'release_already_live' using errcode = 'P0001';
  end if;
  insert into public.releases (tenant_id, company_id, commit_sha, artifact_hash, target, status, build_id)
  values (p_tenant, r.company_id, r.commit_sha, r.artifact_hash, r.target, 'built', r.build_id) returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'rollback.prepare', 'ok', jsonb_build_object('from_release', r.id, 'new_release', v_id));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['build_specs', 'compliance_assessments', 'compliance_acknowledgments', 'builds', 'build_files', 'previews', 'deployments']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select app_private.is_member(tenant_id)))', t || '_read', t);
  end loop;
end;
$$;

revoke all on function public.compliance_gate(uuid) from public, anon;
grant execute on function public.compliance_gate(uuid) to authenticated, service_role;
revoke all on all functions in schema app_private from public;
grant execute on function app_private.is_member(uuid) to authenticated;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname in (
      'record_build_spec', 'accept_build_spec', 'enqueue_build_run', 'start_build', 'record_build_files', 'record_build_iteration',
      'finish_build', 'record_preview', 'end_preview', 'preview_upstream', 'preview_setup_link', 'acknowledge_compliance',
      'request_publish', 'begin_deployment', 'complete_deployment', 'prepare_rollback', 'settle_build_for_run')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
