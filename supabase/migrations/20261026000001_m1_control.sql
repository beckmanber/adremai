-- Adremai M1 — camada de controle.
-- Tenant = workspace. Escritas de negócio passam por funções server-only
-- (executadas com service_role pelo backend, que deriva o ator da sessão).
-- O cliente autenticado só lê, via RLS, dados dos workspaces em que é membro.
-- Valores monetários em micros (1/1.000.000 da moeda) como bigint.

create schema if not exists app_private;
revoke all on schema app_private from public;

-- ---------------------------------------------------------------------------
-- Tenancy
-- ---------------------------------------------------------------------------

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  status text not null default 'active' check (status in ('active', 'suspended', 'deleted')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.memberships (
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.companies (
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  id uuid primary key default gen_random_uuid(),
  working_name text not null check (char_length(working_name) between 1 and 120),
  stage text not null check (stage in ('sem_ideia', 'ideia_vaga', 'em_andamento', 'empresa_existente')),
  entry_mode text not null check (entry_mode in ('guiado', 'dado', 'existente')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);

-- ---------------------------------------------------------------------------
-- Planos e mandatos (AC04)
-- ---------------------------------------------------------------------------

create table public.plans (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  version int not null check (version > 0),
  content jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'superseded')),
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, version),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  check ((status = 'approved') = (approved_at is not null) or status = 'superseded')
);

create table public.mandates (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('plano_aprovado', 'autonomo')),
  plan_id uuid,
  -- scope: {"phases": [...], "tools": [...]} — decide o que pode ser executado.
  scope jsonb not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  budget_cap_micros bigint not null check (budget_cap_micros >= 0),
  valid_until timestamptz not null,
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_by uuid not null references auth.users (id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id),
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, plan_id) references public.plans (tenant_id, id),
  check (kind <> 'plano_aprovado' or plan_id is not null),
  check (jsonb_typeof(scope -> 'phases') = 'array' and jsonb_typeof(scope -> 'tools') = 'array')
);

-- ---------------------------------------------------------------------------
-- Execuções, eventos e checkpoints (§8)
-- ---------------------------------------------------------------------------

create table public.runs (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null,
  phase text not null check (phase in (
    'discovery', 'research', 'naming', 'branding', 'copy', 'building',
    'reviewing', 'deploying', 'ads', 'operating')),
  state text not null default 'queued' check (state in (
    'draft', 'queued', 'running', 'awaiting_approval', 'succeeded', 'failed',
    'paused', 'budget_blocked', 'cancel_requested', 'cancelled')),
  version int not null default 1,
  attempt int not null default 0,
  lease_owner text,
  lease_expires_at timestamptz,
  checkpoint jsonb,
  idempotency_key text not null,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, mandate_id) references public.mandates (tenant_id, id)
);
create index runs_tenant_state_idx on public.runs (tenant_id, state);

create table public.run_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  run_id uuid not null,
  kind text not null,
  from_state text,
  to_state text,
  actor text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id) on delete cascade
);
create index run_events_run_idx on public.run_events (tenant_id, run_id, id);

-- ---------------------------------------------------------------------------
-- Kill switches
-- ---------------------------------------------------------------------------

create table public.kill_switches (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('global', 'tenant', 'integration')),
  tenant_id uuid references public.workspaces (id) on delete cascade,
  integration text,
  active boolean not null default true,
  reason text not null,
  set_at timestamptz not null default now(),
  check ((scope = 'tenant') = (tenant_id is not null)),
  check ((scope = 'integration') = (integration is not null))
);

-- ---------------------------------------------------------------------------
-- Orçamento: contas, reservas e ledger append-only (§13.3, AC11, AC18)
-- ---------------------------------------------------------------------------

create table public.budget_accounts (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('platform', 'tenant', 'company', 'mandate', 'run')),
  tenant_id uuid references public.workspaces (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  mandate_id uuid references public.mandates (id) on delete cascade,
  run_id uuid references public.runs (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cap_micros bigint not null check (cap_micros >= 0),
  reserved_micros bigint not null default 0 check (reserved_micros >= 0),
  spent_micros bigint not null default 0 check (spent_micros >= 0),
  created_at timestamptz not null default now(),
  check ((scope = 'platform') = (tenant_id is null)),
  check ((scope = 'company') = (company_id is not null)),
  check ((scope = 'mandate') = (mandate_id is not null)),
  check ((scope = 'run') = (run_id is not null))
);
create unique index budget_platform_uq on public.budget_accounts (currency) where scope = 'platform';
create unique index budget_tenant_uq on public.budget_accounts (tenant_id, currency) where scope = 'tenant';
create unique index budget_company_uq on public.budget_accounts (company_id, currency) where scope = 'company';
create unique index budget_mandate_uq on public.budget_accounts (mandate_id) where scope = 'mandate';
create unique index budget_run_uq on public.budget_accounts (run_id) where scope = 'run';

create table public.reservations (
  tenant_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  idempotency_key text not null,
  purpose text not null,
  provider text not null,
  tariff_version text not null,
  currency text not null,
  amount_micros bigint not null check (amount_micros > 0),
  actual_micros bigint,
  status text not null default 'held' check (status in ('held', 'effect_unknown', 'settled', 'released')),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (tenant_id, idempotency_key),
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id)
);

create table public.reservation_lines (
  reservation_id uuid not null references public.reservations (id),
  account_id uuid not null references public.budget_accounts (id),
  primary key (reservation_id, account_id)
);

create table public.usage_ledger (
  id bigint generated always as identity primary key,
  tenant_id uuid,
  run_id uuid,
  reservation_id uuid references public.reservations (id),
  kind text not null check (kind in ('reserve', 'settle', 'release', 'unknown', 'simulated_usage')),
  amount_micros bigint not null,
  currency text not null,
  is_simulated boolean not null default false,
  provider text,
  tariff_version text,
  usage jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (kind <> 'simulated_usage' or is_simulated)
);
create index usage_ledger_tenant_idx on public.usage_ledger (tenant_id, id);

-- ---------------------------------------------------------------------------
-- Aprovações de efeito único e releases (§9, AC09)
-- ---------------------------------------------------------------------------

create table public.approvals (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in (
    'publish_release', 'change_dns', 'connect_integration', 'purchase',
    'create_remote_paused_ad', 'activate_campaign', 'raise_budget', 'destructive_change')),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  target text not null,
  resource_version text not null,
  currency text,
  cap_micros bigint check (cap_micros >= 0),
  policy_version text not null,
  summary jsonb not null,
  requested_by text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'consumed')),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_ref text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade
);

create table public.releases (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  commit_sha text not null check (commit_sha ~ '^[0-9a-f]{40}$'),
  artifact_hash text not null check (artifact_hash ~ '^[0-9a-f]{64}$'),
  target text not null,
  status text not null default 'built' check (status in ('built', 'authorized', 'deploying', 'published', 'failed', 'rolled_back')),
  approval_id uuid,
  remote_deployment_id text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, approval_id) references public.approvals (tenant_id, id)
);

-- ---------------------------------------------------------------------------
-- Outbox e efeitos externos idempotentes (§8, AC12)
-- ---------------------------------------------------------------------------

create table public.outbox_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  topic text not null,
  payload jsonb not null,
  dedupe_key text not null unique,
  attempts int not null default 0,
  locked_until timestamptz,
  dispatched_at timestamptz,
  created_at timestamptz not null default now()
);
create index outbox_pending_idx on public.outbox_events (id) where dispatched_at is null;

create table public.external_effects (
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  -- workspace + empresa + ação + versão do artefato + destino
  idempotency_key text not null,
  action text not null,
  status text not null check (status in ('in_progress', 'succeeded', 'failed', 'effect_unknown')),
  lease_owner text,
  lease_expires_at timestamptz,
  remote_id text,
  result jsonb,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, idempotency_key)
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid,
  actor text not null,
  action text not null,
  outcome text not null,
  correlation_id text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Append-only
-- ---------------------------------------------------------------------------

create function app_private.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'append_only: % não permite %', tg_table_name, tg_op
    using errcode = 'P0001';
end;
$$;

create trigger usage_ledger_append_only before update or delete on public.usage_ledger
  for each row execute function app_private.forbid_mutation();
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function app_private.forbid_mutation();
create trigger run_events_append_only before update or delete on public.run_events
  for each row execute function app_private.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function app_private.is_member(p_tenant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant and m.user_id = (select auth.uid())
  );
$$;

create function app_private.role_of(p_tenant uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m where m.tenant_id = p_tenant and m.user_id = p_user;
$$;

create function app_private.require_role(p_tenant uuid, p_user uuid, p_roles text[]) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_role text;
begin
  select m.role into v_role from public.memberships m
  join public.workspaces w on w.id = m.tenant_id
  where m.tenant_id = p_tenant and m.user_id = p_user and w.status = 'active';
  if v_role is null or not (v_role = any (p_roles)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

create function app_private.is_killed(p_tenant uuid, p_integration text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kill_switches k
    where k.active and (
      k.scope = 'global'
      or (k.scope = 'tenant' and k.tenant_id = p_tenant)
      or (k.scope = 'integration' and p_integration is not null and k.integration = p_integration)
    )
  );
$$;

create function app_private.valid_transition(p_from text, p_to text) returns boolean
language sql immutable as $$
  select (p_from, p_to) in (
    ('draft', 'queued'),
    ('queued', 'running'),
    ('queued', 'paused'),
    ('running', 'awaiting_approval'),
    ('running', 'succeeded'),
    ('running', 'failed'),
    ('running', 'paused'),
    ('running', 'budget_blocked'),
    ('awaiting_approval', 'queued'),
    ('awaiting_approval', 'paused'),
    ('paused', 'queued'),
    ('budget_blocked', 'queued'),
    ('cancel_requested', 'cancelled')
  ) or (
    p_to = 'cancel_requested'
    and p_from in ('draft', 'queued', 'running', 'awaiting_approval', 'paused', 'budget_blocked')
  );
$$;

create function app_private.audit(p_tenant uuid, p_actor text, p_action text, p_outcome text, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events (tenant_id, actor, action, outcome, detail)
  values (p_tenant, p_actor, p_action, p_outcome, p_detail);
$$;

-- Transição condicional por versão. Usada por todas as mudanças de estado.
create function app_private.transition(p_tenant uuid, p_run uuid, p_expected_version int, p_to text, p_actor text, p_detail jsonb default '{}'::jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_from text; v_version int;
begin
  select r.state, r.version into v_from, v_version from public.runs r
  where r.tenant_id = p_tenant and r.id = p_run for update;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is not null and v_version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if not app_private.valid_transition(v_from, p_to) then
    raise exception 'invalid_transition: % -> %', v_from, p_to using errcode = 'P0001';
  end if;
  update public.runs set state = p_to, version = version + 1, updated_at = now(),
    -- Em pausa/cancelamento o worker em voo mantém o lease para salvar o passo concluído.
    lease_owner = case when p_to in ('running', 'paused', 'cancel_requested') then lease_owner else null end,
    lease_expires_at = case when p_to in ('running', 'paused', 'cancel_requested') then lease_expires_at else null end
  where tenant_id = p_tenant and id = p_run;
  insert into public.run_events (tenant_id, run_id, kind, from_state, to_state, actor, detail)
  values (p_tenant, p_run, 'transition', v_from, p_to, p_actor, p_detail);
  return v_version + 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- Funções de controle (server-only)
-- ---------------------------------------------------------------------------

create function public.create_workspace(p_actor uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.workspaces (name, created_by) values (p_name, p_actor) returning id into v_id;
  insert into public.memberships (tenant_id, user_id, role) values (v_id, p_actor, 'owner');
  perform app_private.audit(v_id, p_actor::text, 'workspace.create', 'ok');
  return v_id;
end;
$$;

create function public.create_company(p_actor uuid, p_tenant uuid, p_name text, p_stage text, p_entry_mode text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  insert into public.companies (tenant_id, working_name, stage, entry_mode, created_by)
  values (p_tenant, p_name, p_stage, p_entry_mode, p_actor) returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'company.create', 'ok', jsonb_build_object('company_id', v_id));
  return v_id;
end;
$$;

create function public.create_plan(p_actor uuid, p_tenant uuid, p_company uuid, p_content jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_version int;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  select coalesce(max(version), 0) + 1 into v_version from public.plans
  where tenant_id = p_tenant and company_id = p_company;
  insert into public.plans (tenant_id, company_id, version, content)
  values (p_tenant, p_company, v_version, p_content) returning id into v_id;
  return v_id;
end;
$$;

create function public.approve_plan(p_actor uuid, p_tenant uuid, p_plan uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_company uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select company_id into v_company from public.plans
  where tenant_id = p_tenant and id = p_plan and status = 'draft' for update;
  if not found then raise exception 'plan_not_found' using errcode = 'P0002'; end if;
  update public.plans set status = 'superseded'
  where tenant_id = p_tenant and company_id = v_company and status = 'approved';
  update public.plans set status = 'approved', approved_by = p_actor, approved_at = now()
  where id = p_plan;
  perform app_private.audit(p_tenant, p_actor::text, 'plan.approve', 'ok', jsonb_build_object('plan_id', p_plan));
end;
$$;

create function public.grant_mandate(
  p_actor uuid, p_tenant uuid, p_company uuid, p_kind text, p_plan uuid,
  p_scope jsonb, p_currency text, p_cap_micros bigint, p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if p_kind = 'plano_aprovado' and not exists (
    select 1 from public.plans where tenant_id = p_tenant and company_id = p_company
      and id = p_plan and status = 'approved') then
    raise exception 'plan_not_approved' using errcode = 'P0001';
  end if;
  if p_valid_until <= now() then
    raise exception 'mandate_already_expired' using errcode = 'P0001';
  end if;
  insert into public.mandates (tenant_id, company_id, kind, plan_id, scope, currency, budget_cap_micros, valid_until, granted_by)
  values (p_tenant, p_company, p_kind, p_plan, p_scope, p_currency, p_cap_micros, p_valid_until, p_actor)
  returning id into v_id;
  insert into public.budget_accounts (scope, tenant_id, company_id, mandate_id, currency, cap_micros)
  values ('mandate', p_tenant, null, v_id, p_currency, p_cap_micros);
  perform app_private.audit(p_tenant, p_actor::text, 'mandate.grant', 'ok',
    jsonb_build_object('mandate_id', v_id, 'kind', p_kind, 'cap_micros', p_cap_micros, 'currency', p_currency));
  return v_id;
end;
$$;

create function public.revoke_mandate(p_actor uuid, p_tenant uuid, p_mandate uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  update public.mandates set status = 'revoked', revoked_at = now(), revoked_by = p_actor
  where tenant_id = p_tenant and id = p_mandate and status = 'active';
  if not found then raise exception 'mandate_not_active' using errcode = 'P0002'; end if;
  perform app_private.audit(p_tenant, p_actor::text, 'mandate.revoke', 'ok', jsonb_build_object('mandate_id', p_mandate));
end;
$$;

-- AC04: nenhuma execução sem mandato válido que cubra a fase.
create function public.enqueue_run(p_actor uuid, p_tenant uuid, p_company uuid, p_mandate uuid, p_phase text, p_idempotency_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; m public.mandates%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  select id into v_id from public.runs where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;

  select * into m from public.mandates where tenant_id = p_tenant and id = p_mandate and company_id = p_company;
  -- Negações que abortam com exceção são auditadas pelo backend: aqui o rollback desfaria o registro.
  if not found or m.status <> 'active' or m.valid_until <= now() then
    raise exception 'mandate_invalid' using errcode = '42501';
  end if;
  if not (m.scope -> 'phases') ? p_phase then
    raise exception 'phase_out_of_scope' using errcode = '42501';
  end if;
  if app_private.is_killed(p_tenant) then
    raise exception 'kill_switch_active' using errcode = '42501';
  end if;

  insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by)
  values (p_tenant, p_company, p_mandate, p_phase, 'queued', p_idempotency_key, p_actor)
  returning id into v_id;
  insert into public.run_events (tenant_id, run_id, kind, to_state, actor)
  values (p_tenant, v_id, 'created', 'queued', p_actor::text);
  -- outbox na mesma transação: nenhum trabalho perdido entre banco e fila.
  insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
  values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', v_id), 'run.dispatch:' || v_id);
  return v_id;
end;
$$;

-- Worker reivindica a execução com lease. Lease expirado pode ser retomado
-- por outro worker a partir do checkpoint (AC12).
create function public.claim_run(p_tenant uuid, p_run uuid, p_worker text, p_lease_seconds int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  if r.state = 'queued' then
    perform app_private.transition(p_tenant, p_run, r.version, 'running', p_worker);
  elsif r.state = 'running' and (r.lease_expires_at is null or r.lease_expires_at < now()) then
    insert into public.run_events (tenant_id, run_id, kind, actor, detail)
    values (p_tenant, p_run, 'lease_recovered', p_worker, jsonb_build_object('previous_owner', r.lease_owner));
  elsif r.state = 'running' and r.lease_owner = p_worker then
    null;
  else
    return jsonb_build_object('claimed', false, 'state', r.state);
  end if;
  update public.runs set lease_owner = p_worker,
    lease_expires_at = now() + make_interval(secs => p_lease_seconds),
    attempt = attempt + 1, version = version + 1, updated_at = now()
  where id = p_run returning * into r;
  return jsonb_build_object('claimed', true, 'state', r.state, 'version', r.version,
    'attempt', r.attempt, 'checkpoint', r.checkpoint);
end;
$$;

create function public.save_checkpoint(p_tenant uuid, p_run uuid, p_worker text, p_checkpoint jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.runs set checkpoint = p_checkpoint, version = version + 1, updated_at = now()
  where tenant_id = p_tenant and id = p_run and state in ('running', 'paused', 'cancel_requested')
    and lease_owner = p_worker and lease_expires_at > now();
  if not found then raise exception 'lease_lost' using errcode = '40001'; end if;
  insert into public.run_events (tenant_id, run_id, kind, actor, detail)
  values (p_tenant, p_run, 'checkpoint', p_worker, jsonb_build_object('step', p_checkpoint -> 'step'));
end;
$$;

-- Gate determinístico antes de cada ferramenta (§8, AC13, AC14).
-- Autoridade vem do banco (mandato, membership, estado), nunca do texto do modelo.
create function public.authorize_step(p_tenant uuid, p_run uuid, p_worker text, p_tool text, p_integration text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; m public.mandates%rowtype; v_reason text;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found then v_reason := 'run_not_found';
  elsif app_private.is_killed(p_tenant, p_integration) then v_reason := 'kill_switch_active';
  elsif r.state <> 'running' then v_reason := 'run_not_running:' || r.state;
  elsif r.lease_owner is distinct from p_worker or r.lease_expires_at <= now() then v_reason := 'lease_not_held';
  else
    select * into m from public.mandates where tenant_id = p_tenant and id = r.mandate_id;
    if m.status <> 'active' then v_reason := 'mandate_revoked';
    elsif m.valid_until <= now() then v_reason := 'mandate_expired';
    elsif coalesce(app_private.role_of(p_tenant, m.granted_by), '') <> 'owner' then v_reason := 'grantor_no_longer_owner';
    elsif coalesce(app_private.role_of(p_tenant, r.created_by), '') not in ('owner', 'member') then v_reason := 'requester_no_longer_member';
    elsif not (m.scope -> 'phases') ? r.phase then v_reason := 'phase_out_of_scope';
    elsif not (m.scope -> 'tools') ? p_tool then v_reason := 'tool_not_allowed';
    end if;
  end if;
  if v_reason is not null then
    perform app_private.audit(p_tenant, p_worker, 'step.authorize', 'denied',
      jsonb_build_object('run_id', p_run, 'tool', p_tool, 'reason', v_reason));
    return jsonb_build_object('allowed', false, 'reason', v_reason);
  end if;
  return jsonb_build_object('allowed', true, 'mandate_id', r.mandate_id, 'phase', r.phase);
end;
$$;

create function public.finish_run(p_tenant uuid, p_run uuid, p_worker text, p_to text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype;
begin
  if p_to not in ('succeeded', 'failed', 'awaiting_approval', 'budget_blocked') then
    raise exception 'invalid_finish_state' using errcode = 'P0001';
  end if;
  select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
  if r.state = 'cancel_requested' then
    perform app_private.transition(p_tenant, p_run, r.version, 'cancelled', p_worker, p_detail);
    return;
  end if;
  if r.lease_owner is distinct from p_worker then raise exception 'lease_not_held' using errcode = '40001'; end if;
  perform app_private.transition(p_tenant, p_run, r.version, p_to, p_worker, p_detail);
end;
$$;

-- Controles do fundador (AC13).
create function public.request_run_control(p_actor uuid, p_tenant uuid, p_run uuid, p_control text)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_to text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  v_to := case p_control when 'pause' then 'paused' when 'cancel' then 'cancel_requested'
            when 'resume' then 'queued' else null end;
  if v_to is null then raise exception 'invalid_control' using errcode = 'P0001'; end if;
  perform app_private.transition(p_tenant, p_run, r.version, v_to, p_actor::text);
  if v_to = 'queued' then
    insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
    values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', p_run),
      'run.dispatch:' || p_run || ':v' || (r.version + 1));
  end if;
  return v_to;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reservas atômicas (AC11)
-- ---------------------------------------------------------------------------

create function public.reserve_budget(
  p_tenant uuid, p_run uuid, p_worker text, p_idempotency_key text, p_purpose text,
  p_provider text, p_tariff_version text, p_currency text, p_amount_micros bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.runs%rowtype; m public.mandates%rowtype; v_res uuid; v_acc record;
  v_ids uuid[]; v_short text; v_scopes text[];
begin
  select id into v_res from public.reservations where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
  if found then return jsonb_build_object('status', 'reserved', 'reservation_id', v_res, 'replayed', true); end if;

  select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  if r.state <> 'running' or r.lease_owner is distinct from p_worker then
    return jsonb_build_object('status', 'denied', 'reason', 'run_not_running');
  end if;
  if app_private.is_killed(p_tenant, p_provider) then
    return jsonb_build_object('status', 'denied', 'reason', 'kill_switch_active');
  end if;
  select * into m from public.mandates where id = r.mandate_id;
  if m.status <> 'active' or m.valid_until <= now() then
    return jsonb_build_object('status', 'denied', 'reason', 'mandate_invalid');
  end if;
  if p_amount_micros <= 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;

  -- Contas aplicáveis, travadas em ordem estável para evitar deadlock.
  select array_agg(a.id order by a.id), array_agg(distinct a.scope) into v_ids, v_scopes
  from public.budget_accounts a
  where a.currency = p_currency and (
    a.scope = 'platform'
    or (a.scope = 'tenant' and a.tenant_id = p_tenant)
    or (a.scope = 'company' and a.company_id = r.company_id)
    or (a.scope = 'mandate' and a.mandate_id = r.mandate_id)
    or (a.scope = 'run' and a.run_id = r.id));

  -- Teto ausente bloqueia consumo real.
  if v_scopes is null or not (v_scopes @> array['platform', 'tenant', 'mandate']) then
    return jsonb_build_object('status', 'denied', 'reason', 'budget_not_configured');
  end if;

  for v_acc in select * from public.budget_accounts where id = any (v_ids) order by id for update loop
    if v_acc.cap_micros - v_acc.reserved_micros - v_acc.spent_micros < p_amount_micros then
      v_short := v_acc.scope;
      exit;
    end if;
  end loop;

  if v_short is not null then
    perform app_private.transition(p_tenant, p_run, r.version, 'budget_blocked', p_worker,
      jsonb_build_object('scope', v_short, 'requested_micros', p_amount_micros));
    return jsonb_build_object('status', 'budget_blocked', 'scope', v_short);
  end if;

  update public.budget_accounts set reserved_micros = reserved_micros + p_amount_micros where id = any (v_ids);
  insert into public.reservations (tenant_id, run_id, idempotency_key, purpose, provider, tariff_version, currency, amount_micros)
  values (p_tenant, p_run, p_idempotency_key, p_purpose, p_provider, p_tariff_version, p_currency, p_amount_micros)
  returning id into v_res;
  insert into public.reservation_lines (reservation_id, account_id) select v_res, unnest(v_ids);
  insert into public.usage_ledger (tenant_id, run_id, reservation_id, kind, amount_micros, currency, provider, tariff_version)
  values (p_tenant, p_run, v_res, 'reserve', p_amount_micros, p_currency, p_provider, p_tariff_version);
  return jsonb_build_object('status', 'reserved', 'reservation_id', v_res, 'replayed', false);
end;
$$;

create function public.settle_reservation(p_tenant uuid, p_reservation uuid, p_actual_micros bigint, p_usage jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.reservations%rowtype;
begin
  select * into v from public.reservations where tenant_id = p_tenant and id = p_reservation for update;
  if not found then raise exception 'reservation_not_found' using errcode = 'P0002'; end if;
  if v.status = 'settled' then return jsonb_build_object('status', 'settled', 'replayed', true); end if;
  if v.status = 'released' then raise exception 'reservation_released' using errcode = 'P0001'; end if;
  if p_actual_micros < 0 then raise exception 'invalid_amount' using errcode = '22023'; end if;
  update public.budget_accounts a set reserved_micros = a.reserved_micros - v.amount_micros,
    spent_micros = a.spent_micros + p_actual_micros
  from public.reservation_lines l where l.reservation_id = v.id and l.account_id = a.id;
  update public.reservations set status = 'settled', actual_micros = p_actual_micros, closed_at = now() where id = v.id;
  insert into public.usage_ledger (tenant_id, run_id, reservation_id, kind, amount_micros, currency, provider, tariff_version, usage)
  values (p_tenant, v.run_id, v.id, 'settle', p_actual_micros, v.currency, v.provider, v.tariff_version, p_usage);
  return jsonb_build_object('status', 'settled', 'replayed', false, 'overrun', p_actual_micros > v.amount_micros);
end;
$$;

-- Chamada sem efeito comprovado: libera a reserva.
create function public.release_reservation(p_tenant uuid, p_reservation uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.reservations%rowtype;
begin
  select * into v from public.reservations where tenant_id = p_tenant and id = p_reservation for update;
  if not found then raise exception 'reservation_not_found' using errcode = 'P0002'; end if;
  if v.status <> 'held' then raise exception 'reservation_not_held:%', v.status using errcode = 'P0001'; end if;
  update public.budget_accounts a set reserved_micros = a.reserved_micros - v.amount_micros
  from public.reservation_lines l where l.reservation_id = v.id and l.account_id = a.id;
  update public.reservations set status = 'released', closed_at = now() where id = v.id;
  insert into public.usage_ledger (tenant_id, run_id, reservation_id, kind, amount_micros, currency, provider, usage)
  values (p_tenant, v.run_id, v.id, 'release', 0, v.currency, v.provider, jsonb_build_object('reason', p_reason));
end;
$$;

-- Estado desconhecido (timeout após chamada): a reserva continua retida.
create function public.mark_reservation_unknown(p_tenant uuid, p_reservation uuid, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.reservations set status = 'effect_unknown'
  where tenant_id = p_tenant and id = p_reservation and status = 'held';
  if not found then raise exception 'reservation_not_held' using errcode = 'P0001'; end if;
  insert into public.usage_ledger (tenant_id, reservation_id, kind, amount_micros, currency, usage)
  select p_tenant, p_reservation, 'unknown', 0, currency, p_detail from public.reservations where id = p_reservation;
end;
$$;

-- Uso em modo mock: registrado, nunca contabilizado como gasto real (AC18).
create function public.record_simulated_usage(p_tenant uuid, p_run uuid, p_provider text, p_usage jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.usage_ledger (tenant_id, run_id, kind, amount_micros, currency, is_simulated, provider, usage)
  values (p_tenant, p_run, 'simulated_usage', 0, 'XXX', true, p_provider, p_usage);
$$;

-- ---------------------------------------------------------------------------
-- Aprovações (AC09)
-- ---------------------------------------------------------------------------

create function public.request_approval(
  p_tenant uuid, p_company uuid, p_requested_by text, p_action text, p_payload_hash text,
  p_target text, p_resource_version text, p_currency text, p_cap_micros bigint,
  p_policy_version text, p_summary jsonb, p_ttl_seconds int default 86400)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.approvals (tenant_id, company_id, action, payload_hash, target, resource_version,
    currency, cap_micros, policy_version, summary, requested_by, expires_at)
  values (p_tenant, p_company, p_action, p_payload_hash, p_target, p_resource_version,
    p_currency, p_cap_micros, p_policy_version, p_summary, p_requested_by,
    now() + make_interval(secs => p_ttl_seconds))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.decide_approval(p_actor uuid, p_tenant uuid, p_approval uuid, p_decision text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if p_decision not in ('approved', 'rejected') then raise exception 'invalid_decision' using errcode = '22023'; end if;
  update public.approvals set status = p_decision, decided_by = p_actor, decided_at = now()
  where tenant_id = p_tenant and id = p_approval and status = 'pending' and expires_at > now();
  if not found then raise exception 'approval_not_pending' using errcode = 'P0001'; end if;
  perform app_private.audit(p_tenant, p_actor::text, 'approval.decide', p_decision, jsonb_build_object('approval_id', p_approval));
end;
$$;

-- Consumo atômico: vínculo exato a ação, payload, destino, versão e teto.
create function public.consume_approval(
  p_tenant uuid, p_action text, p_payload_hash text, p_target text,
  p_resource_version text, p_currency text, p_amount_micros bigint, p_ref text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  update public.approvals set status = 'consumed', consumed_at = now(), consumed_ref = p_ref
  where id = (
    select id from public.approvals
    where tenant_id = p_tenant and action = p_action and payload_hash = p_payload_hash
      and target = p_target and resource_version = p_resource_version
      and status = 'approved' and expires_at > now()
      and (cap_micros is null or (currency = p_currency and p_amount_micros <= cap_micros))
    order by decided_at desc limit 1 for update skip locked)
  returning id into v_id;
  if v_id is null then
    raise exception 'approval_required' using errcode = '42501';
  end if;
  perform app_private.audit(p_tenant, p_ref, 'approval.consume', 'ok', jsonb_build_object('approval_id', v_id));
  return v_id;
end;
$$;

create function public.authorize_release(p_tenant uuid, p_release uuid, p_ref text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.releases%rowtype; v_approval uuid;
begin
  select * into v from public.releases where tenant_id = p_tenant and id = p_release for update;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  if v.status <> 'built' then raise exception 'release_not_built:%', v.status using errcode = 'P0001'; end if;
  v_approval := public.consume_approval(p_tenant, 'publish_release', v.artifact_hash, v.target, v.commit_sha, null, null, p_ref);
  update public.releases set status = 'authorized', approval_id = v_approval where id = p_release;
  return v_approval;
end;
$$;

-- ---------------------------------------------------------------------------
-- Outbox e efeitos externos
-- ---------------------------------------------------------------------------

create function public.claim_outbox(p_limit int, p_lock_seconds int)
returns setof public.outbox_events language sql security definer set search_path = '' as $$
  update public.outbox_events o set attempts = o.attempts + 1,
    locked_until = now() + make_interval(secs => p_lock_seconds)
  where o.id in (
    select id from public.outbox_events
    where dispatched_at is null and (locked_until is null or locked_until < now())
    order by id limit p_limit for update skip locked)
  returning o.*;
$$;

create function public.mark_outbox_dispatched(p_id bigint)
returns void language sql security definer set search_path = '' as $$
  update public.outbox_events set dispatched_at = now(), locked_until = null
  where id = p_id and dispatched_at is null;
$$;

-- Começa (ou reencontra) um efeito externo pela chave de negócio.
create function public.begin_external_effect(p_tenant uuid, p_key text, p_action text, p_worker text, p_lease_seconds int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.external_effects%rowtype;
begin
  insert into public.external_effects (tenant_id, idempotency_key, action, status, lease_owner, lease_expires_at)
  values (p_tenant, p_key, p_action, 'in_progress', p_worker, now() + make_interval(secs => p_lease_seconds))
  on conflict (tenant_id, idempotency_key) do nothing;
  select * into v from public.external_effects where tenant_id = p_tenant and idempotency_key = p_key for update;
  if v.status = 'in_progress' and v.lease_owner = p_worker then
    return jsonb_build_object('decision', 'execute');
  end if;
  if v.status = 'in_progress' and v.lease_expires_at < now() then
    -- Outro worker caiu no meio: o efeito pode ter ocorrido. Reconciliar antes de repetir.
    update public.external_effects set status = 'effect_unknown', updated_at = now()
    where tenant_id = p_tenant and idempotency_key = p_key;
    return jsonb_build_object('decision', 'reconcile');
  end if;
  return jsonb_build_object('decision', case v.status
    when 'succeeded' then 'already_done'
    when 'effect_unknown' then 'reconcile'
    when 'failed' then 'failed'
    else 'busy' end,
    'remote_id', v.remote_id, 'result', v.result);
end;
$$;

create function public.complete_external_effect(p_tenant uuid, p_key text, p_status text, p_remote_id text, p_result jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('succeeded', 'failed', 'effect_unknown') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  update public.external_effects set status = p_status, remote_id = coalesce(p_remote_id, remote_id),
    result = p_result, lease_owner = null, lease_expires_at = null, updated_at = now()
  where tenant_id = p_tenant and idempotency_key = p_key;
  if not found then raise exception 'effect_not_found' using errcode = 'P0002'; end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array[
    'workspaces', 'memberships', 'companies', 'plans', 'mandates', 'runs', 'run_events',
    'kill_switches', 'budget_accounts', 'reservations', 'reservation_lines', 'usage_ledger',
    'approvals', 'releases', 'outbox_events', 'external_effects', 'audit_events']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- Leitura por membership. Nenhuma política de escrita para clientes.
grant select on public.workspaces, public.memberships, public.companies, public.plans,
  public.mandates, public.runs, public.run_events, public.approvals, public.releases,
  public.usage_ledger, public.budget_accounts
  to authenticated;

create policy workspaces_read on public.workspaces for select to authenticated
  using ((select app_private.is_member(id)));
create policy memberships_read on public.memberships for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy companies_read on public.companies for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy plans_read on public.plans for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy mandates_read on public.mandates for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy runs_read on public.runs for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy run_events_read on public.run_events for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy approvals_read on public.approvals for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy releases_read on public.releases for select to authenticated
  using ((select app_private.is_member(tenant_id)));
create policy usage_ledger_read on public.usage_ledger for select to authenticated
  using (tenant_id is not null and (select app_private.is_member(tenant_id)));
create policy budget_accounts_read on public.budget_accounts for select to authenticated
  using (tenant_id is not null and (select app_private.is_member(tenant_id)));

grant usage on schema app_private to authenticated;
revoke all on all functions in schema app_private from public;
grant execute on function app_private.is_member(uuid) to authenticated;

-- Funções de controle: somente o backend (service_role).
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in (
        'create_workspace', 'create_company', 'create_plan', 'approve_plan', 'grant_mandate',
        'revoke_mandate', 'enqueue_run', 'claim_run', 'save_checkpoint', 'authorize_step',
        'finish_run', 'request_run_control', 'reserve_budget', 'settle_reservation',
        'release_reservation', 'mark_reservation_unknown', 'record_simulated_usage',
        'request_approval', 'decide_approval', 'consume_approval', 'authorize_release',
        'claim_outbox', 'mark_outbox_dispatched', 'begin_external_effect', 'complete_external_effect')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
