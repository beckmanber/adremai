-- D33 (28/10/2026, marco B1): agentes de CRIAÇÃO com pesquisa na web pelo fornecedor do modelo.
-- O fundador autorizou o B1 (sem custo) e decidiu que os agentes pesquisam na web. Esta
-- migração só abre o necessário: duas ferramentas de pesquisa somente leitura no catálogo
-- fechado, limites maiores por execução de agente de criação (várias rodadas de pesquisa e a
-- síntese), passo de agente dentro do fluxo de criação e renovação de posse da execução. Nada
-- libera agente novo para empresa real: a liberação continua por agente + versão + hash (D32).

-- Catálogo: + busca e leitura de páginas do FORNECEDOR (rodam na Anthropic; nosso código não faz HTTP).
create or replace function app_private.agent_tools_allowed(p_tools jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p_tools) = 'array' and not exists (
    select 1 from jsonb_array_elements_text(p_tools) t
    where t not in ('model.generate', 'agent.context.read', 'agent.analysis.record', 'agent.tasks.propose', 'report.write',
      'research.web_search', 'research.web_fetch')
  );
$$;

-- Limites: até 12 chamadas (rodadas de pesquisa, retomadas de pausa e duas tentativas de síntese),
-- saída de até 32 mil tokens por chamada e resultado de até 256 KB. Origem 'pipeline' (fase do fluxo de criação).
alter table public.agent_runs drop constraint agent_runs_max_model_calls_check;
alter table public.agent_runs add constraint agent_runs_max_model_calls_check check (max_model_calls between 0 and 12);
alter table public.agent_runs drop constraint agent_runs_max_output_tokens_check;
alter table public.agent_runs add constraint agent_runs_max_output_tokens_check check (max_output_tokens between 1 and 32000);
alter table public.agent_runs drop constraint agent_runs_result_check;
alter table public.agent_runs add constraint agent_runs_result_check check (result is null or pg_column_size(result) <= 262144);
alter table public.agent_runs drop constraint agent_runs_trigger_check;
alter table public.agent_runs add constraint agent_runs_trigger_check check (trigger in ('fundador', 'rotina', 'avaliacao', 'pipeline'));

-- Renovação da posse (lease) durante um passo longo: só o dono atual, com a execução viva.
create function public.renew_run_lease(p_tenant uuid, p_run uuid, p_worker text, p_seconds int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_seconds < 30 or p_seconds > 1800 then raise exception 'lease_out_of_range' using errcode = '22023'; end if;
  update public.runs set lease_expires_at = now() + make_interval(secs => p_seconds), updated_at = now()
  where tenant_id = p_tenant and id = p_run and state = 'running' and lease_owner = p_worker and lease_expires_at > now();
  if not found then raise exception 'run_not_held' using errcode = '42501'; end if;
end;
$$;

-- Estado de uma reserva: o gateway recusa reaproveitar reserva já encerrada (retomada após queda
-- repetiria a chamada sem registrar o novo custo).
create function public.reservation_state(p_tenant uuid, p_reservation uuid)
returns text language sql stable security definer set search_path = '' as $$
  select status from public.reservations where tenant_id = p_tenant and id = p_reservation;
$$;

-- Execução de agente de criação pedida para avaliação (laboratório, empresa fictícia).
create function public.enqueue_creation_agent_run(p_actor uuid, p_tenant uuid, p_company uuid, p_agent_id text, p_agent_version text,
  p_prompt_hash text, p_provider text, p_model text, p_objective text, p_tools jsonb, p_cap_micros bigint,
  p_max_output_tokens int, p_max_model_calls int, p_idempotency_key text)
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
  -- Teto rígido por execução de agente de criação: US$ 3,00 (pesquisa em rodadas).
  if p_cap_micros < 0 or p_cap_micros > 3000000 then raise exception 'agent_cap_out_of_range' using errcode = '22023'; end if;
  if app_private.is_killed(p_tenant) then raise exception 'kill_switch_active' using errcode = '42501'; end if;

  v_mandate := public.grant_mandate(p_actor, p_tenant, p_company, 'autonomo', null,
    jsonb_build_object('phases', jsonb_build_array('discovery'), 'tools', p_tools), 'USD', p_cap_micros, now() + interval '2 hours');
  update public.mandates set purpose = 'agent' where id = v_mandate;
  insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by, purpose, input)
  values (p_tenant, p_company, v_mandate, 'discovery', 'queued', p_idempotency_key, p_actor, 'agent', jsonb_build_object('agent_id', p_agent_id))
  returning id into v_run;
  insert into public.run_events (tenant_id, run_id, kind, to_state, actor) values (p_tenant, v_run, 'created', 'queued', p_actor::text);
  insert into public.budget_accounts (scope, tenant_id, run_id, currency, cap_micros) values ('run', p_tenant, v_run, 'USD', p_cap_micros);
  insert into public.agent_runs (tenant_id, company_id, run_id, agent_id, agent_version, prompt_hash, provider, model, objective, trigger,
    max_output_tokens, max_model_calls, cap_micros, created_by)
  values (p_tenant, p_company, v_run, p_agent_id, p_agent_version, p_prompt_hash, p_provider, p_model, p_objective, 'avaliacao',
    p_max_output_tokens, p_max_model_calls, p_cap_micros, p_actor)
  returning id into v_agent;
  perform app_private.audit(p_tenant, p_actor::text, 'agent.enqueue', 'ok', jsonb_build_object('agent_run_id', v_agent, 'run_id', v_run,
    'agent_id', p_agent_id, 'model', p_model, 'cap_micros', p_cap_micros, 'mandate_id', v_mandate, 'kind', 'creation'));
  return jsonb_build_object('agent_run_id', v_agent, 'run_id', v_run, 'replayed', false);
end;
$$;

-- Passo de agente dentro de uma fase do fluxo de criação. Empresa real: só agente+versão+hash
-- liberados (D32). Empresa fictícia: qualquer agente do catálogo. Uma execução de agente por fase.
create function public.begin_pipeline_agent_step(p_tenant uuid, p_run uuid, p_worker text, p_agent_id text, p_agent_version text,
  p_prompt_hash text, p_provider text, p_model text, p_objective text, p_max_output_tokens int, p_max_model_calls int, p_cap_micros bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; a public.agent_runs%rowtype;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' then raise exception 'run_not_pipeline' using errcode = '42501'; end if;
  perform app_private.require_agent_allowed(p_tenant, r.company_id, p_agent_id, p_agent_version, p_prompt_hash);
  if p_cap_micros < 0 or p_cap_micros > 3000000 then raise exception 'agent_cap_out_of_range' using errcode = '22023'; end if;
  insert into public.agent_runs (tenant_id, company_id, run_id, agent_id, agent_version, prompt_hash, provider, model,
    objective, trigger, status, max_output_tokens, max_model_calls, cap_micros, created_by)
  values (p_tenant, r.company_id, p_run, p_agent_id, p_agent_version, p_prompt_hash, p_provider, p_model,
    left(p_objective, 4000), 'pipeline', 'executando', p_max_output_tokens, p_max_model_calls, p_cap_micros, r.created_by)
  on conflict (run_id) do nothing;
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if a.agent_id <> p_agent_id then raise exception 'agent_run_mismatch' using errcode = 'P0001'; end if;
  return to_jsonb(a);
end;
$$;

-- Onboarding de LABORATÓRIO (avaliação do B2): fluxo de criação e construção em empresa fictícia,
-- só com mandato próprio marcado no escopo ('laboratorio'), concedido pelo titular por função
-- dedicada. O app nunca concede esse mandato; a trava de W1 continua para todo o resto.
create or replace function app_private.forbid_pipeline_run_on_synthetic() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.purpose in ('pipeline', 'build') and exists (
      select 1 from public.companies where tenant_id = new.tenant_id and id = new.company_id and data_class = 'sintetica')
    and not exists (
      select 1 from public.mandates m where m.tenant_id = new.tenant_id and m.company_id = new.company_id and m.status = 'active'
        and m.valid_until > now() and m.scope ->> 'laboratorio' = 'true') then
    raise exception 'synthetic_company_lab_only' using errcode = '42501';
  end if;
  return new;
end;
$$;

create function public.grant_lab_creation_mandate(p_actor uuid, p_tenant uuid, p_company uuid, p_tools jsonb, p_cap_micros bigint, p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform app_private.require_synthetic(p_tenant, p_company);
  if jsonb_typeof(p_tools) <> 'array' or exists (select 1 from jsonb_array_elements_text(p_tools) t
      where t not in ('model.generate', 'research.web_search', 'research.web_fetch', 'decision.delegate')) then
    raise exception 'lab_tool_not_allowed' using errcode = '42501';
  end if;
  -- Teto rígido de um onboarding de laboratório: US$ 20.
  if p_cap_micros < 0 or p_cap_micros > 20000000 then raise exception 'lab_cap_out_of_range' using errcode = '22023'; end if;
  if p_valid_until > now() + interval '2 days' then raise exception 'lab_validity_out_of_range' using errcode = '22023'; end if;
  v := public.grant_mandate(p_actor, p_tenant, p_company, 'autonomo', null,
    jsonb_build_object('phases', '["discovery","research","naming","branding","copy","building","reviewing"]'::jsonb, 'tools', p_tools, 'laboratorio', true),
    'USD', p_cap_micros, p_valid_until);
  perform app_private.audit(p_tenant, p_actor::text, 'mandate.lab_creation', 'ok', jsonb_build_object('mandate_id', v, 'company_id', p_company, 'cap_micros', p_cap_micros));
  return v;
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('renew_run_lease', 'reservation_state', 'enqueue_creation_agent_run', 'begin_pipeline_agent_step', 'grant_lab_creation_mandate')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
