-- Adremai A1 — laboratório de agentes: primeira IA real, em fase de validação (ADR 0009).
-- Decisões do fundador (27/10/2026):
--   * agentes NÃO têm autoridade sobre a plataforma (código, repositório, credenciais, deploy,
--     configuração, instruções, permissões ou limites); só analisam contexto, registram conclusões
--     e propõem tarefas internas. A lista de ferramentas é imposta no banco;
--   * nesta fase, só empresas SINTÉTICAS (contexto fictício) recebem execução de agente;
--   * nada de raciocínio contínuo: cada execução tem início, teto de verba, limite de chamadas
--     de modelo, conclusão e histórico;
--   * teto global separado para chamadas reais de IA (conta 'platform_live').

-- ---------------------------------------------------------------------------
-- Classe de dados da empresa (imutável): 'sintetica' isola o laboratório dos dados reais.
-- ---------------------------------------------------------------------------

alter table public.companies add column data_class text not null default 'real' check (data_class in ('real', 'sintetica'));

create function app_private.forbid_data_class_change() returns trigger
language plpgsql as $$
begin
  if new.data_class is distinct from old.data_class then
    raise exception 'data_class_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger companies_data_class_immutable before update of data_class on public.companies
  for each row execute function app_private.forbid_data_class_change();

-- Contexto versionado da empresa (append-only). Em empresa sintética, origem 'sintetico'.
create table public.company_contexts (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  version int not null check (version > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 32768),
  origin text not null check (origin in ('sintetico', 'fundador')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, version),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade
);
create trigger company_contexts_append_only before update on public.company_contexts
  for each row execute function app_private.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Propósito 'agent' e catálogo FECHADO de ferramentas de agente
-- ---------------------------------------------------------------------------

alter table public.runs drop constraint runs_purpose_check;
alter table public.runs add constraint runs_purpose_check check (purpose in ('pipeline', 'build', 'routine', 'agent'));
alter table public.mandates drop constraint mandates_purpose_check;
alter table public.mandates add constraint mandates_purpose_check check (purpose in ('pipeline', 'build', 'routine', 'agent'));

-- Só leitura do contexto, chamada de modelo, registro da análise, proposta de tarefas internas e
-- relato na conversa. Não existem: código, repositório, sandbox, deploy, configuração, segredos,
-- mandatos, verba, instruções/prompts, HTTP externo, publicação, anúncios, compras ou envios.
create function app_private.agent_tools_allowed(p_tools jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p_tools) = 'array' and not exists (
    select 1 from jsonb_array_elements_text(p_tools) t
    where t not in ('model.generate', 'agent.context.read', 'agent.analysis.record', 'agent.tasks.propose', 'report.write')
  );
$$;

-- Rotinas ganham 'agent.review' (revisão por agente no Night Shift, mesma restrição sintética).
create or replace function app_private.routine_tools_allowed(p_tools jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p_tools) = 'array' and not exists (
    select 1 from jsonb_array_elements_text(p_tools) t
    where t not in ('model.generate', 'tasks.write', 'report.write', 'pipeline.advance', 'preview.expire', 'compliance.fetch', 'agent.review')
  );
$$;

-- Tarefas propostas por agente: origem própria e tipo 'pesquisa' (pesquisa real fica para o humano/módulo futuro).
alter table public.tasks drop constraint tasks_origin_check;
alter table public.tasks add constraint tasks_origin_check check (origin in ('night_shift', 'compliance_monitor', 'rotina', 'fundador', 'agente'));
alter table public.tasks drop constraint tasks_kind_check;
alter table public.tasks add constraint tasks_kind_check check (kind in (
  'decisao', 'aprovacao', 'revisao_juridica', 'compliance', 'correcao', 'acompanhamento', 'pesquisa'));

-- ---------------------------------------------------------------------------
-- Teto global separado para IA REAL ('platform_live'): só o caminho de provedor real reserva nele.
-- ---------------------------------------------------------------------------

alter table public.budget_accounts drop constraint budget_accounts_scope_check;
alter table public.budget_accounts add constraint budget_accounts_scope_check
  check (scope in ('platform', 'platform_live', 'tenant', 'company', 'mandate', 'run'));
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.budget_accounts'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%scope = ''platform''::text) = (tenant_id IS NULL)%'
  loop
    execute format('alter table public.budget_accounts drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.budget_accounts add constraint budget_accounts_platform_tenant_check
  check ((scope in ('platform', 'platform_live')) = (tenant_id is null));
create unique index budget_platform_live_uq on public.budget_accounts (currency) where scope = 'platform_live';

-- ---------------------------------------------------------------------------
-- Execuções de agente
-- ---------------------------------------------------------------------------

create table public.agent_runs (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  -- Uma execução de agente por run: inclusive dentro de uma ocorrência de rotina (sem ciclos).
  run_id uuid not null unique,
  routine_run_id uuid,
  agent_id text not null check (agent_id ~ '^[a-z_]{3,40}$'),
  agent_version text not null check (char_length(agent_version) between 1 and 40),
  -- Hash das instruções fixas no código: o agente não altera as próprias instruções.
  prompt_hash text not null check (prompt_hash ~ '^[0-9a-f]{64}$'),
  provider text not null,
  model text not null,
  objective text not null check (char_length(objective) between 1 and 4000),
  trigger text not null check (trigger in ('fundador', 'rotina', 'avaliacao')),
  status text not null default 'enfileirada' check (status in ('enfileirada', 'executando', 'concluida', 'reprovada', 'falhou', 'pulada', 'cancelada')),
  skip_reason text,
  context_version int,
  context_hash text check (context_hash ~ '^[0-9a-f]{64}$'),
  max_model_calls int not null default 1 check (max_model_calls between 0 and 3),
  model_calls int not null default 0 check (model_calls >= 0),
  max_output_tokens int not null check (max_output_tokens between 1 and 8000),
  cap_micros bigint not null check (cap_micros >= 0),
  result jsonb check (result is null or pg_column_size(result) <= 65536),
  quality jsonb,
  usage jsonb,
  simulated boolean,
  cost_micros bigint not null default 0,
  error text check (error is null or char_length(error) <= 2000),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  foreign key (tenant_id, routine_run_id) references public.routine_runs (tenant_id, id),
  -- Limite de chamadas de modelo imposto no banco (nada de raciocínio em loop).
  check (model_calls <= max_model_calls)
);
create index agent_runs_company_idx on public.agent_runs (tenant_id, company_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

create function app_private.require_synthetic(p_tenant uuid, p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select data_class into v from public.companies where tenant_id = p_tenant and id = p_company;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if v <> 'sintetica' then raise exception 'agent_lab_requires_synthetic_company' using errcode = '42501'; end if;
end;
$$;

-- Empresa fictícia de teste, com contexto sintético v1 e conversa iniciada.
create function public.create_synthetic_company(p_actor uuid, p_tenant uuid, p_name text, p_context jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  insert into public.companies (tenant_id, working_name, stage, entry_mode, created_by, data_class)
  values (p_tenant, p_name, 'empresa_existente', 'existente', p_actor, 'sintetica') returning id into v_id;
  insert into public.company_contexts (tenant_id, company_id, version, content, origin, created_by)
  values (p_tenant, v_id, 1, p_context, 'sintetico', p_actor);
  perform public.start_conversation(p_actor, p_tenant, v_id);
  perform app_private.audit(p_tenant, p_actor::text, 'company.create_synthetic', 'ok', jsonb_build_object('company_id', v_id));
  return v_id;
end;
$$;

-- Nova versão do contexto (owner). Nunca escrita por agente.
create function public.record_company_context(p_actor uuid, p_tenant uuid, p_company uuid, p_content jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_class text; v_version int; v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select data_class into v_class from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.company_contexts where company_id = p_company;
  insert into public.company_contexts (tenant_id, company_id, version, content, origin, created_by)
  values (p_tenant, p_company, v_version, p_content, case v_class when 'sintetica' then 'sintetico' else 'fundador' end, p_actor)
  returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'company.context', 'ok', jsonb_build_object('company_id', p_company, 'version', v_version));
  return jsonb_build_object('context_id', v_id, 'version', v_version);
end;
$$;

-- O titular autoriza UMA execução de agente: mandato próprio (ferramentas do catálogo de agente,
-- teto = teto da execução, validade de 1 h), run com conta própria e outbox, na mesma transação.
create function public.enqueue_agent_run(p_actor uuid, p_tenant uuid, p_company uuid, p_agent_id text, p_agent_version text,
  p_prompt_hash text, p_provider text, p_model text, p_objective text, p_tools jsonb, p_cap_micros bigint,
  p_max_output_tokens int, p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_run uuid; v_mandate uuid; v_agent uuid; v_hold boolean;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select id into v_run from public.runs where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
  if found then
    select id into v_agent from public.agent_runs where run_id = v_run;
    return jsonb_build_object('agent_run_id', v_agent, 'run_id', v_run, 'replayed', true);
  end if;
  perform app_private.require_synthetic(p_tenant, p_company);
  select work_hold into v_hold from public.companies where tenant_id = p_tenant and id = p_company for share;
  if v_hold then raise exception 'company_on_hold' using errcode = '42501'; end if;
  if not app_private.agent_tools_allowed(p_tools) then raise exception 'agent_tool_not_allowed' using errcode = '42501'; end if;
  -- Teto rígido por execução de agente nesta fase: US$ 0,20.
  if p_cap_micros < 0 or p_cap_micros > 200000 then raise exception 'agent_cap_out_of_range' using errcode = '22023'; end if;
  if app_private.is_killed(p_tenant) then raise exception 'kill_switch_active' using errcode = '42501'; end if;
  if exists (select 1 from public.agent_runs where tenant_id = p_tenant and company_id = p_company and trigger = 'fundador'
      and status in ('enfileirada', 'executando')) then
    raise exception 'agent_run_in_progress' using errcode = '55006';
  end if;

  v_mandate := public.grant_mandate(p_actor, p_tenant, p_company, 'autonomo', null,
    jsonb_build_object('phases', jsonb_build_array('discovery'), 'tools', p_tools), 'USD', p_cap_micros, now() + interval '1 hour');
  update public.mandates set purpose = 'agent' where id = v_mandate;
  insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by, purpose, input)
  values (p_tenant, p_company, v_mandate, 'discovery', 'queued', p_idempotency_key, p_actor, 'agent', jsonb_build_object('agent_id', p_agent_id))
  returning id into v_run;
  insert into public.run_events (tenant_id, run_id, kind, to_state, actor) values (p_tenant, v_run, 'created', 'queued', p_actor::text);
  insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
  values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', v_run), 'run.dispatch:' || v_run);
  insert into public.budget_accounts (scope, tenant_id, run_id, currency, cap_micros) values ('run', p_tenant, v_run, 'USD', p_cap_micros);
  insert into public.agent_runs (tenant_id, company_id, run_id, agent_id, agent_version, prompt_hash, provider, model, objective, trigger,
    max_output_tokens, cap_micros, created_by)
  values (p_tenant, p_company, v_run, p_agent_id, p_agent_version, p_prompt_hash, p_provider, p_model, p_objective, 'fundador',
    p_max_output_tokens, p_cap_micros, p_actor)
  returning id into v_agent;
  perform app_private.audit(p_tenant, p_actor::text, 'agent.enqueue', 'ok', jsonb_build_object('agent_run_id', v_agent, 'run_id', v_run,
    'agent_id', p_agent_id, 'model', p_model, 'cap_micros', p_cap_micros, 'mandate_id', v_mandate));
  return jsonb_build_object('agent_run_id', v_agent, 'run_id', v_run, 'replayed', false);
end;
$$;

create function public.start_agent_run(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; a public.agent_runs%rowtype;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'agent' then raise exception 'run_not_agent' using errcode = '42501'; end if;
  perform app_private.require_synthetic(p_tenant, r.company_id);
  update public.agent_runs set status = 'executando' where tenant_id = p_tenant and run_id = p_run and status = 'enfileirada';
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then raise exception 'agent_run_not_found' using errcode = 'P0002'; end if;
  return to_jsonb(a);
end;
$$;

-- Passo de agente dentro de uma ocorrência de rotina (Night Shift): um por run, só em empresa sintética.
create function public.begin_routine_agent_step(p_tenant uuid, p_run uuid, p_worker text, p_agent_id text, p_agent_version text,
  p_prompt_hash text, p_provider text, p_model text, p_objective text, p_max_output_tokens int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_class text; v_occ uuid; a public.agent_runs%rowtype; v_cap bigint;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'routine' then raise exception 'run_not_routine' using errcode = '42501'; end if;
  select data_class into v_class from public.companies where tenant_id = p_tenant and id = r.company_id;
  if v_class <> 'sintetica' then return jsonb_build_object('status', 'pulada', 'reason', 'empresa_nao_sintetica'); end if;
  select id into v_occ from public.routine_runs where tenant_id = p_tenant and run_id = p_run;
  select cap_micros into v_cap from public.budget_accounts where scope = 'run' and run_id = p_run;
  insert into public.agent_runs (tenant_id, company_id, run_id, routine_run_id, agent_id, agent_version, prompt_hash, provider, model,
    objective, trigger, status, max_output_tokens, cap_micros, created_by)
  values (p_tenant, r.company_id, p_run, v_occ, p_agent_id, p_agent_version, p_prompt_hash, p_provider, p_model,
    p_objective, 'rotina', 'executando', p_max_output_tokens, coalesce(v_cap, 0), r.created_by)
  on conflict (run_id) do nothing;
  select * into a from public.agent_runs where run_id = p_run;
  return jsonb_build_object('status', a.status) || jsonb_build_object('agent_run', to_jsonb(a));
end;
$$;

-- Conta UMA chamada de modelo antes de fazê-la; acima do limite, recusa (o check da tabela também impede).
create function public.agent_begin_model_call(p_tenant uuid, p_run uuid, p_worker text)
returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  update public.agent_runs set model_calls = model_calls + 1
  where tenant_id = p_tenant and run_id = p_run and status = 'executando' and model_calls < max_model_calls
  returning model_calls into v;
  if v is null then raise exception 'agent_call_limit' using errcode = '42501'; end if;
  return v;
end;
$$;

create function public.record_agent_result(p_tenant uuid, p_run uuid, p_worker text, p_status text, p_result jsonb, p_quality jsonb,
  p_usage jsonb, p_simulated boolean, p_context_version int, p_context_hash text, p_skip_reason text, p_error text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  if p_status not in ('concluida', 'reprovada', 'falhou', 'pulada') then raise exception 'invalid_agent_status' using errcode = 'P0001'; end if;
  update public.agent_runs set status = p_status, result = p_result, quality = p_quality, usage = p_usage, simulated = p_simulated,
    context_version = p_context_version, context_hash = p_context_hash, skip_reason = p_skip_reason, error = left(p_error, 2000)
  where tenant_id = p_tenant and run_id = p_run and status = 'executando' returning id into v;
  if v is null then raise exception 'agent_run_not_running' using errcode = 'P0001'; end if;
  return jsonb_build_object('agent_run_id', v, 'status', p_status);
end;
$$;

-- Tarefas propostas por agente: só tipos internos, no máximo 6 por execução, sempre para o fundador decidir.
create function public.propose_agent_tasks(p_tenant uuid, p_run uuid, p_worker text, p_tasks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; a public.agent_runs%rowtype; t jsonb; v_created int := 0; v_rejected int := 0; n int;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  perform app_private.require_synthetic(p_tenant, r.company_id);
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found or a.status not in ('executando', 'concluida') then raise exception 'agent_run_not_running' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 6 then raise exception 'too_many_agent_tasks' using errcode = '22023'; end if;
  for t in select * from jsonb_array_elements(p_tasks) loop
    if (t ->> 'kind') not in ('decisao', 'pesquisa', 'acompanhamento') or coalesce(char_length(t ->> 'title'), 0) not between 1 and 200 then
      v_rejected := v_rejected + 1;
      continue;
    end if;
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence, routine_run_id)
    values (p_tenant, r.company_id, 'agente', left('agente:' || a.agent_id || ':' || (t ->> 'key'), 200), t ->> 'title',
      left(coalesce(t ->> 'description', ''), 4000), t ->> 'kind', true, least(greatest(coalesce((t ->> 'priority')::int, 2), 1), 3),
      jsonb_build_object('agent_run_id', a.id, 'proposta_por_ia', true, 'simulada', coalesce(a.simulated, false)), a.routine_run_id)
    on conflict (company_id, dedupe_key) where status = 'aberta' do nothing;
    get diagnostics n = row_count;
    v_created := v_created + n;
  end loop;
  return jsonb_build_object('created', v_created, 'rejected', v_rejected);
end;
$$;

-- Fecha o registro do agente com o custo do ledger (só as liquidações desta run).
create function public.finish_agent_run(p_tenant uuid, p_run uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.runs%rowtype; v_cost bigint; a public.agent_runs%rowtype;
begin
  select * into u from public.runs where tenant_id = p_tenant and id = p_run;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  select coalesce(sum(case when kind = 'settle' then amount_micros else 0 end), 0) into v_cost from public.usage_ledger where run_id = p_run;
  update public.agent_runs set cost_micros = v_cost,
    status = case when status in ('enfileirada', 'executando') then
      case u.state when 'cancelled' then 'cancelada' when 'succeeded' then 'falhou' when 'failed' then 'falhou'
        when 'budget_blocked' then 'falhou' else status end else status end,
    error = case when status in ('enfileirada', 'executando') and u.state in ('failed', 'budget_blocked', 'succeeded')
      then coalesce(error, 'execucao_encerrada_sem_resultado:' || u.state) else error end,
    finished_at = case when u.state in ('succeeded', 'failed', 'cancelled', 'budget_blocked') then coalesce(finished_at, now()) else finished_at end
  where tenant_id = p_tenant and run_id = p_run returning * into a;
  return jsonb_build_object('status', a.status, 'cost_micros', v_cost);
end;
$$;

-- Reserva no caminho de PROVEDOR REAL: exige e trava a conta 'platform_live' antes das demais.
-- Liquidação, liberação e estado desconhecido seguem as linhas da reserva (incluem a conta live).
create function public.reserve_budget_live(
  p_tenant uuid, p_run uuid, p_worker text, p_idempotency_key text, p_purpose text,
  p_provider text, p_tariff_version text, p_currency text, p_amount_micros bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_live public.budget_accounts%rowtype; r public.runs%rowtype; v jsonb;
begin
  if exists (select 1 from public.reservations where tenant_id = p_tenant and idempotency_key = p_idempotency_key) then
    return public.reserve_budget(p_tenant, p_run, p_worker, p_idempotency_key, p_purpose, p_provider, p_tariff_version, p_currency, p_amount_micros);
  end if;
  select * into v_live from public.budget_accounts where scope = 'platform_live' and currency = p_currency for update;
  if not found then return jsonb_build_object('status', 'denied', 'reason', 'live_budget_not_configured'); end if;
  if v_live.cap_micros - v_live.reserved_micros - v_live.spent_micros < p_amount_micros then
    select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
    if found and r.state = 'running' and r.lease_owner = p_worker then
      perform app_private.transition(p_tenant, p_run, r.version, 'budget_blocked', p_worker,
        jsonb_build_object('scope', 'platform_live', 'requested_micros', p_amount_micros));
    end if;
    return jsonb_build_object('status', 'budget_blocked', 'scope', 'platform_live');
  end if;
  v := public.reserve_budget(p_tenant, p_run, p_worker, p_idempotency_key, p_purpose, p_provider, p_tariff_version, p_currency, p_amount_micros);
  if v ->> 'status' = 'reserved' and not coalesce((v ->> 'replayed')::boolean, false) then
    insert into public.reservation_lines (reservation_id, account_id) values ((v ->> 'reservation_id')::uuid, v_live.id);
    update public.budget_accounts set reserved_micros = reserved_micros + p_amount_micros where id = v_live.id;
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['company_contexts', 'agent_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select app_private.is_member(tenant_id)))', t || '_read', t);
  end loop;
end;
$$;

revoke all on all functions in schema app_private from public;
grant execute on function app_private.is_member(uuid) to authenticated;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f' and p.proname in (
      'create_synthetic_company', 'record_company_context', 'enqueue_agent_run', 'start_agent_run', 'begin_routine_agent_step',
      'agent_begin_model_call', 'record_agent_result', 'propose_agent_tasks', 'finish_agent_run', 'reserve_budget_live')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
