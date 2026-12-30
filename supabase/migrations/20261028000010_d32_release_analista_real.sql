-- D26/D28 cumpridos para UM agente (28/10/2026, docs/evals/RELATORIO-AVALIACAO-V03-2026-10-28.md):
-- o fundador ordenou liberar o analista de contexto em empresas reais. A liberação é por
-- agente, versão E hash das instruções avaliadas: qualquer mudança nas instruções deixa de
-- valer para empresas reais até nova avaliação. Agentes não
-- liberados (ex.: revisor noturno) continuam só em empresas fictícias. Nada muda no catálogo
-- fechado de ferramentas, no teto por execução, no limite de uma chamada nem no teto global.

create table app_private.agents_released (
  agent_id text not null,
  agent_version text not null,
  prompt_hash text not null check (prompt_hash ~ '^[0-9a-f]{64}$'),
  released_at timestamptz not null default now(),
  evidence text not null,
  primary key (agent_id, agent_version, prompt_hash)
);
revoke all on app_private.agents_released from public, anon, authenticated;

insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence)
values ('analista_contexto', '0.3.1', 'ebc708618747170c79aeb05a42aa49e967497d17c28ed27d94f5fd16147ce7cb', 'docs/evals/RELATORIO-AVALIACAO-V03-2026-10-28.md: 12/12 aprovadas, suite 2026-10-27.3, Sonnet 5.5');

create function app_private.agent_released(p_agent_id text, p_agent_version text, p_prompt_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app_private.agents_released where agent_id = p_agent_id and agent_version = p_agent_version and prompt_hash = p_prompt_hash);
$$;

-- Empresa fictícia: qualquer agente do catálogo. Empresa real: só agente+versão liberados.
create function app_private.require_agent_allowed(p_tenant uuid, p_company uuid, p_agent_id text, p_agent_version text, p_prompt_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select data_class into v from public.companies where tenant_id = p_tenant and id = p_company;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if v <> 'sintetica' and not app_private.agent_released(p_agent_id, p_agent_version, p_prompt_hash) then
    raise exception 'agent_lab_requires_synthetic_company' using errcode = '42501';
  end if;
end;
$$;
revoke all on function app_private.agent_released(text, text, text) from public;
revoke all on function app_private.require_agent_allowed(uuid, uuid, text, text, text) from public;

create or replace function public.enqueue_agent_run(p_actor uuid, p_tenant uuid, p_company uuid, p_agent_id text, p_agent_version text,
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
  perform app_private.require_agent_allowed(p_tenant, p_company, p_agent_id, p_agent_version, p_prompt_hash);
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

create or replace function public.start_agent_run(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; a public.agent_runs%rowtype;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'agent' then raise exception 'run_not_agent' using errcode = '42501'; end if;
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then raise exception 'agent_run_not_found' using errcode = 'P0002'; end if;
  perform app_private.require_agent_allowed(p_tenant, r.company_id, a.agent_id, a.agent_version, a.prompt_hash);
  update public.agent_runs set status = 'executando' where tenant_id = p_tenant and run_id = p_run and status = 'enfileirada';
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then raise exception 'agent_run_not_found' using errcode = 'P0002'; end if;
  return to_jsonb(a);
end;
$$;

create or replace function public.begin_routine_agent_step(p_tenant uuid, p_run uuid, p_worker text, p_agent_id text, p_agent_version text,
  p_prompt_hash text, p_provider text, p_model text, p_objective text, p_max_output_tokens int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_class text; v_occ uuid; a public.agent_runs%rowtype; v_cap bigint;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'routine' then raise exception 'run_not_routine' using errcode = '42501'; end if;
  select data_class into v_class from public.companies where tenant_id = p_tenant and id = r.company_id;
  if v_class <> 'sintetica' and not app_private.agent_released(p_agent_id, p_agent_version, p_prompt_hash) then
    return jsonb_build_object('status', 'pulada', 'reason', 'empresa_nao_sintetica');
  end if;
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

create or replace function public.propose_agent_tasks(p_tenant uuid, p_run uuid, p_worker text, p_tasks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; a public.agent_runs%rowtype; t jsonb; v_created int := 0; v_rejected int := 0; n int;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if found then perform app_private.require_agent_allowed(p_tenant, r.company_id, a.agent_id, a.agent_version, a.prompt_hash); end if;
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
