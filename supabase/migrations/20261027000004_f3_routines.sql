-- Adremai F3 — Routines, Night Shift, tarefas e monitoramento de compliance.
-- Reutiliza runs, mandatos, orçamento (contas run/mandate/tenant/platform), coordenador e auditoria.
-- Nenhuma rotina tem ferramenta de efeito externo: a lista permitida é imposta no banco.

alter table public.runs drop constraint runs_purpose_check;
alter table public.runs add constraint runs_purpose_check check (purpose in ('pipeline', 'build', 'routine'));
alter table public.mandates drop constraint mandates_purpose_check;
alter table public.mandates add constraint mandates_purpose_check check (purpose in ('pipeline', 'build', 'routine'));

-- Ferramentas internas que uma rotina pode receber. Publicar, anunciar, comprar, conectar
-- contas, enviar e-mail ou postar NÃO existem aqui: exigem mandato e aprovação próprios.
create function app_private.routine_tools_allowed(p_tools jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p_tools) = 'array' and not exists (
    select 1 from jsonb_array_elements_text(p_tools) t
    where t not in ('model.generate', 'tasks.write', 'report.write', 'pipeline.advance', 'preview.expire', 'compliance.fetch')
  );
$$;

create table public.routines (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('night_shift', 'compliance_monitor', 'custom')),
  name text not null check (char_length(name) between 1 and 120),
  objective text not null check (char_length(objective) between 1 and 1000),
  -- Instruções do fundador: DADO para os agentes, nunca autoridade (ferramentas vêm do mandato).
  instructions text not null default '' check (char_length(instructions) <= 4000),
  schedule jsonb not null,
  timezone text not null check (char_length(timezone) between 1 and 64),
  tools jsonb not null check (app_private.routine_tools_allowed(tools)),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  per_run_cap_micros bigint not null check (per_run_cap_micros >= 0),
  period text not null check (period in ('dia', 'semana', 'mes')),
  period_cap_micros bigint not null check (period_cap_micros >= per_run_cap_micros),
  mandate_id uuid,
  status text not null default 'ativa' check (status in ('ativa', 'pausada', 'cancelada', 'requer_renovacao')),
  next_run_at timestamptz,
  version int not null default 1,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, mandate_id) references public.mandates (tenant_id, id)
);
create index routines_due_idx on public.routines (next_run_at) where status = 'ativa';

create table public.routine_runs (
  tenant_id uuid not null,
  routine_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  scheduled_for timestamptz not null,
  trigger text not null check (trigger in ('agenda', 'manual')),
  status text not null default 'enfileirada' check (status in ('enfileirada', 'executando', 'concluida', 'falhou', 'pulada', 'cancelada')),
  skip_reason text,
  run_id uuid,
  routine_version int not null,
  summary text,
  result jsonb,
  cost_micros bigint not null default 0,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (tenant_id, id),
  -- Idempotência da agenda: uma execução por rotina e instante previsto (dois schedulers não duplicam).
  unique (routine_id, scheduled_for),
  unique (run_id),
  foreign key (tenant_id, routine_id) references public.routines (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id)
);

-- Tarefas preparadas pelos agentes (Night Shift) ou pelo fundador.
create table public.tasks (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  origin text not null check (origin in ('night_shift', 'compliance_monitor', 'rotina', 'fundador')),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 200),
  title text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 4000),
  kind text not null check (kind in ('decisao', 'aprovacao', 'revisao_juridica', 'compliance', 'correcao', 'acompanhamento')),
  requires_founder boolean not null,
  priority int not null default 2 check (priority between 1 and 3),
  status text not null default 'aberta' check (status in ('aberta', 'concluida', 'descartada')),
  evidence jsonb not null default '{}'::jsonb,
  routine_run_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, routine_run_id) references public.routine_runs (tenant_id, id)
);
-- Uma pendência aberta por chave: o Night Shift não duplica tarefas a cada noite.
create unique index tasks_one_open on public.tasks (company_id, dedupe_key) where status = 'aberta';

-- ---------------------------------------------------------------------------
-- Monitoramento de compliance: fontes oficiais (plataforma) e achados (empresa)
-- ---------------------------------------------------------------------------

create table public.compliance_sources (
  id text primary key check (id ~ '^[A-Z][A-Z0-9-]{0,15}$'),
  title text not null,
  url text not null check (url ~ '^https://'),
  check_interval_hours int not null default 24 check (check_interval_hours between 1 and 720),
  active boolean not null default true
);

create table public.compliance_source_checks (
  id bigint generated always as identity primary key,
  source_id text not null references public.compliance_sources (id),
  checked_at timestamptz not null default now(),
  ok boolean not null,
  http_status int,
  content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  error text,
  check (ok = (content_hash is not null))
);
create index compliance_source_checks_idx on public.compliance_source_checks (source_id, checked_at desc);
create trigger compliance_source_checks_append_only before update or delete on public.compliance_source_checks
  for each row execute function app_private.forbid_mutation();

-- Texto normalizado guardado só quando o hash é novo (para comparar versões).
create table public.compliance_source_versions (
  source_id text not null references public.compliance_sources (id),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  text text not null check (char_length(text) <= 2000000),
  first_seen timestamptz not null default now(),
  primary key (source_id, content_hash)
);

create table public.compliance_findings (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  source_id text not null references public.compliance_sources (id),
  kind text not null check (kind in ('linha_de_base', 'possivel_mudanca', 'fonte_indisponivel')),
  previous_hash text,
  current_hash text,
  changes jsonb not null default '[]'::jsonb,
  status text not null default 'aberta' check (status in ('aberta', 'revisada', 'descartada', 'registrada')),
  routine_run_id uuid,
  task_id uuid,
  detected_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, source_id, kind, current_hash),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, routine_run_id) references public.routine_runs (tenant_id, id),
  foreign key (tenant_id, task_id) references public.tasks (tenant_id, id)
);

insert into public.compliance_sources (id, title, url, check_interval_hours) values
  ('L1', 'LGPD (Lei 13.709/2018, compilada)', 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm', 24),
  ('L3', 'Marco Civil da Internet (Lei 12.965/2014)', 'https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm', 168),
  ('L5', 'CDC (Lei 8.078/1990, compilada)', 'https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm', 168),
  ('L7', 'LBI (Lei 13.146/2015)', 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm', 168),
  ('L8', 'ECA Digital (Lei 15.211/2025)', 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm', 24),
  ('A1', 'ANPD: regulamentações vigentes', 'https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd', 24),
  ('A2', 'ANPD: comunicação de incidente', 'https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis', 168),
  ('X2', 'X API: preços', 'https://docs.x.com/x-api/getting-started/pricing', 168),
  ('X4', 'X: regras de automação', 'https://help.x.com/en/rules-and-policies/x-automation', 168);

-- ---------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------

-- Cria a rotina e o mandato dela (propósito 'routine'), com teto agregado e validade.
create function public.create_routine(p_actor uuid, p_tenant uuid, p_company uuid, p_kind text, p_name text, p_objective text,
  p_instructions text, p_schedule jsonb, p_timezone text, p_tools jsonb, p_currency text, p_per_run_cap bigint, p_period text,
  p_period_cap bigint, p_mandate_cap bigint, p_valid_until timestamptz, p_next_run_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_mandate uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if not app_private.routine_tools_allowed(p_tools) then raise exception 'routine_tool_not_allowed' using errcode = '42501'; end if;
  v_mandate := public.grant_mandate(p_actor, p_tenant, p_company, 'autonomo', null,
    jsonb_build_object('phases', jsonb_build_array('operating'), 'tools', p_tools), p_currency, p_mandate_cap, p_valid_until);
  update public.mandates set purpose = 'routine' where id = v_mandate;
  insert into public.routines (tenant_id, company_id, kind, name, objective, instructions, schedule, timezone, tools, currency,
    per_run_cap_micros, period, period_cap_micros, mandate_id, next_run_at, created_by)
  values (p_tenant, p_company, p_kind, p_name, p_objective, coalesce(p_instructions, ''), p_schedule, p_timezone, p_tools, p_currency,
    p_per_run_cap, p_period, p_period_cap, v_mandate, p_next_run_at, p_actor)
  returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'routine.create', 'ok',
    jsonb_build_object('routine_id', v_id, 'kind', p_kind, 'tools', p_tools, 'mandate_id', v_mandate, 'per_run_cap', p_per_run_cap, 'period_cap', p_period_cap));
  return v_id;
end;
$$;

-- Edição: nova versão; mudança de ferramentas ou de verba exige novo mandato (o antigo é revogado).
create function public.update_routine(p_actor uuid, p_tenant uuid, p_routine uuid, p_patch jsonb, p_next_run_at timestamptz,
  p_mandate_cap bigint, p_valid_until timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.routines%rowtype; v_tools jsonb; v_new_mandate uuid; v_regrant boolean;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.routines where tenant_id = p_tenant and id = p_routine for update;
  if not found then raise exception 'routine_not_found' using errcode = 'P0002'; end if;
  if r.status = 'cancelada' then raise exception 'routine_cancelled' using errcode = 'P0001'; end if;
  v_tools := coalesce(p_patch -> 'tools', r.tools);
  if not app_private.routine_tools_allowed(v_tools) then raise exception 'routine_tool_not_allowed' using errcode = '42501'; end if;
  v_regrant := v_tools <> r.tools or p_mandate_cap is not null or r.status = 'requer_renovacao';
  if v_regrant then
    update public.mandates set status = 'revoked', revoked_at = now(), revoked_by = p_actor where id = r.mandate_id and status = 'active';
    v_new_mandate := public.grant_mandate(p_actor, p_tenant, r.company_id, 'autonomo', null,
      jsonb_build_object('phases', jsonb_build_array('operating'), 'tools', v_tools), r.currency,
      coalesce(p_mandate_cap, (select cap_micros from public.budget_accounts where mandate_id = r.mandate_id)), p_valid_until);
    update public.mandates set purpose = 'routine' where id = v_new_mandate;
  end if;
  update public.routines set
    name = coalesce(p_patch ->> 'name', name), objective = coalesce(p_patch ->> 'objective', objective),
    instructions = coalesce(p_patch ->> 'instructions', instructions), schedule = coalesce(p_patch -> 'schedule', schedule),
    timezone = coalesce(p_patch ->> 'timezone', timezone), tools = v_tools,
    per_run_cap_micros = coalesce((p_patch ->> 'per_run_cap_micros')::bigint, per_run_cap_micros),
    period = coalesce(p_patch ->> 'period', period), period_cap_micros = coalesce((p_patch ->> 'period_cap_micros')::bigint, period_cap_micros),
    mandate_id = coalesce(v_new_mandate, mandate_id), next_run_at = coalesce(p_next_run_at, next_run_at),
    status = case when status = 'requer_renovacao' then 'ativa' else status end,
    version = version + 1, updated_at = now()
  where id = r.id;
  perform app_private.audit(p_tenant, p_actor::text, 'routine.update', 'ok',
    jsonb_build_object('routine_id', r.id, 'patch', p_patch, 'new_mandate', v_new_mandate));
  return jsonb_build_object('routine_id', r.id, 'version', r.version + 1, 'new_mandate', v_new_mandate);
end;
$$;

-- Pausar, retomar ou cancelar. Cancelar revoga o mandato e cancela a execução em andamento.
create function public.control_routine(p_actor uuid, p_tenant uuid, p_routine uuid, p_action text, p_next_run_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.routines%rowtype; v_to text; rr record;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.routines where tenant_id = p_tenant and id = p_routine for update;
  if not found then raise exception 'routine_not_found' using errcode = 'P0002'; end if;
  if r.status = 'cancelada' then raise exception 'routine_cancelled' using errcode = 'P0001'; end if;
  v_to := case p_action when 'pause' then 'pausada' when 'resume' then 'ativa' when 'cancel' then 'cancelada' end;
  if v_to is null then raise exception 'invalid_control' using errcode = 'P0001'; end if;
  if p_action = 'resume' and r.status = 'requer_renovacao' then raise exception 'routine_needs_renewal' using errcode = 'P0001'; end if;
  update public.routines set status = v_to, updated_at = now(),
    next_run_at = case when p_action = 'resume' then p_next_run_at else next_run_at end
  where id = r.id;
  if p_action in ('cancel', 'pause') then
    -- Ocorrência na fila não começa; em execução recebe pedido de cancelamento (o gate interrompe o próximo passo).
    for rr in select x.id, x.run_id, u.state, u.version from public.routine_runs x join public.runs u on u.id = x.run_id
              where x.routine_id = r.id and x.status in ('enfileirada', 'executando') and u.state in ('queued', 'running', 'paused')
    loop
      perform app_private.transition(p_tenant, rr.run_id, rr.version, 'cancel_requested', p_actor::text);
    end loop;
  end if;
  if p_action = 'cancel' then
    update public.mandates set status = 'revoked', revoked_at = now(), revoked_by = p_actor where id = r.mandate_id and status = 'active';
  end if;
  perform app_private.audit(p_tenant, p_actor::text, 'routine.control', 'ok', jsonb_build_object('routine_id', r.id, 'action', p_action));
  return v_to;
end;
$$;

-- Agendador (servidor): cria UMA ocorrência por (rotina, instante previsto), atomicamente.
-- p_scheduled_for precisa ser o next_run_at atual (lock otimista): dois schedulers não duplicam.
-- Verifica: rotina ativa, mandato válido, empresa fora de espera, kill switch, sobreposição e
-- verba do período. Conta 'run' limita a ocorrência ao menor entre teto por execução e saldo do período.
create function public.enqueue_routine_occurrence(p_routine uuid, p_scheduled_for timestamptz, p_next_run_at timestamptz,
  p_trigger text, p_period_start timestamptz, p_late boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.routines%rowtype; m public.mandates%rowtype; c public.companies%rowtype; v_occ uuid; v_run uuid;
  v_spent bigint; v_cap bigint; v_reason text; v_creator_ok boolean;
begin
  select * into r from public.routines where id = p_routine for update;
  if not found then raise exception 'routine_not_found' using errcode = 'P0002'; end if;
  if p_trigger = 'agenda' and (r.status <> 'ativa' or r.next_run_at is distinct from p_scheduled_for) then
    return jsonb_build_object('status', 'ignorada');
  end if;
  -- Pausada significa nenhuma ação nova, inclusive manual.
  if p_trigger = 'manual' and r.status <> 'ativa' then raise exception 'routine_not_runnable' using errcode = 'P0001'; end if;
  select id into v_occ from public.routine_runs where routine_id = r.id and scheduled_for = p_scheduled_for;
  if found then return jsonb_build_object('status', 'duplicada', 'occurrence_id', v_occ); end if;

  select * into m from public.mandates where id = r.mandate_id;
  select * into c from public.companies where tenant_id = r.tenant_id and id = r.company_id;
  v_creator_ok := app_private.role_of(r.tenant_id, r.created_by) = 'owner';
  select coalesce(sum(cost_micros), 0) into v_spent from public.routine_runs
  where routine_id = r.id and scheduled_for >= p_period_start and status in ('concluida', 'falhou', 'cancelada');
  v_cap := least(r.per_run_cap_micros, r.period_cap_micros - v_spent);

  v_reason := case
    when p_late then 'ocorrencia_perdida'
    when m.status <> 'active' or m.valid_until <= now() then 'mandato_invalido'
    when not v_creator_ok then 'criador_sem_acesso'
    when c.work_hold then 'empresa_em_espera'
    when app_private.is_killed(r.tenant_id) then 'kill_switch'
    when exists (select 1 from public.routine_runs x where x.routine_id = r.id and x.status in ('enfileirada', 'executando')) then 'sobreposicao'
    when v_cap < 0 or (r.per_run_cap_micros > 0 and v_cap = 0) then 'sem_orcamento_no_periodo'
  end;
  if v_reason is not null then
    insert into public.routine_runs (tenant_id, routine_id, scheduled_for, trigger, status, skip_reason, routine_version, finished_at)
    values (r.tenant_id, r.id, p_scheduled_for, p_trigger, 'pulada', v_reason, r.version, now()) returning id into v_occ;
    if v_reason in ('mandato_invalido', 'criador_sem_acesso') then
      update public.routines set status = 'requer_renovacao', updated_at = now() where id = r.id;
    end if;
    if p_trigger = 'agenda' then update public.routines set next_run_at = p_next_run_at where id = r.id; end if;
    perform app_private.audit(r.tenant_id, 'scheduler', 'routine.skip', 'denied',
      jsonb_build_object('routine_id', r.id, 'scheduled_for', p_scheduled_for, 'reason', v_reason));
    return jsonb_build_object('status', 'pulada', 'reason', v_reason, 'occurrence_id', v_occ);
  end if;

  insert into public.runs (tenant_id, company_id, mandate_id, phase, state, idempotency_key, created_by, purpose, input)
  values (r.tenant_id, r.company_id, r.mandate_id, 'operating', 'queued', 'rotina:' || r.id || ':' || p_scheduled_for, r.created_by, 'routine',
    jsonb_build_object('routine_id', r.id, 'kind', r.kind, 'scheduled_for', p_scheduled_for))
  returning id into v_run;
  insert into public.run_events (tenant_id, run_id, kind, to_state, actor) values (r.tenant_id, v_run, 'created', 'queued', 'scheduler');
  insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
  values (r.tenant_id, 'run.dispatch', jsonb_build_object('tenant_id', r.tenant_id, 'run_id', v_run), 'run.dispatch:' || v_run);
  insert into public.budget_accounts (scope, tenant_id, run_id, currency, cap_micros) values ('run', r.tenant_id, v_run, r.currency, greatest(v_cap, 0));
  insert into public.routine_runs (tenant_id, routine_id, scheduled_for, trigger, run_id, routine_version)
  values (r.tenant_id, r.id, p_scheduled_for, p_trigger, v_run, r.version) returning id into v_occ;
  if p_trigger = 'agenda' then update public.routines set next_run_at = p_next_run_at where id = r.id; end if;
  return jsonb_build_object('status', 'enfileirada', 'occurrence_id', v_occ, 'run_id', v_run, 'run_cap_micros', greatest(v_cap, 0));
end;
$$;

-- "Executar agora" pelo fundador: só owner, rotina do próprio tenant e ativa; mesmas verificações da agenda.
create function public.run_routine_now(p_actor uuid, p_tenant uuid, p_routine uuid, p_period_start timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if not exists (select 1 from public.routines where tenant_id = p_tenant and id = p_routine) then
    raise exception 'routine_not_found' using errcode = 'P0002';
  end if;
  perform app_private.audit(p_tenant, p_actor::text, 'routine.run_now', 'ok', jsonb_build_object('routine_id', p_routine));
  return public.enqueue_routine_occurrence(p_routine, date_trunc('milliseconds', clock_timestamp()), null, 'manual', p_period_start, false);
end;
$$;

-- Horário local inexistente (salto de horário de verão): pulado com registro, sem execução.
create function public.record_routine_skip(p_routine uuid, p_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.routines%rowtype;
begin
  select * into r from public.routines where id = p_routine;
  if not found then return; end if;
  insert into public.routine_runs (tenant_id, routine_id, scheduled_for, trigger, status, skip_reason, routine_version, finished_at)
  values (r.tenant_id, r.id, p_at, 'agenda', 'pulada', p_reason, r.version, now()) on conflict (routine_id, scheduled_for) do nothing;
end;
$$;

-- Rotinas vencidas (para o agendador), travadas sem bloquear outro agendador.
create function public.due_routines(p_now timestamptz, p_limit int)
returns table (id uuid, tenant_id uuid, company_id uuid, schedule jsonb, timezone text, next_run_at timestamptz, period text)
language sql security definer set search_path = '' as $$
  select r.id, r.tenant_id, r.company_id, r.schedule, r.timezone, r.next_run_at, r.period from public.routines r
  where r.status = 'ativa' and r.next_run_at <= p_now order by r.next_run_at limit p_limit;
$$;

create function public.start_routine_run(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare x public.routine_runs%rowtype; r public.routines%rowtype;
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  update public.routine_runs set status = 'executando' where tenant_id = p_tenant and run_id = p_run and status = 'enfileirada';
  select * into x from public.routine_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then raise exception 'occurrence_not_found' using errcode = 'P0002'; end if;
  select * into r from public.routines where id = x.routine_id;
  return jsonb_build_object('occurrence_id', x.id, 'routine_id', r.id, 'kind', r.kind, 'name', r.name, 'objective', r.objective,
    'instructions', r.instructions, 'tools', r.tools, 'company_id', r.company_id, 'scheduled_for', x.scheduled_for);
end;
$$;

-- Tarefas: upsert por chave (pendência aberta não duplica) e fechamento do que foi resolvido.
create function public.sync_tasks(p_tenant uuid, p_run uuid, p_worker text, p_origin text, p_tasks jsonb, p_close_missing boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.runs%rowtype; x public.routine_runs%rowtype; t jsonb; v_created int := 0; v_closed int := 0; n int;
begin
  u := app_private.run_held(p_tenant, p_run, p_worker);
  select * into x from public.routine_runs where tenant_id = p_tenant and run_id = p_run;
  for t in select * from jsonb_array_elements(p_tasks) loop
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence, routine_run_id)
    values (p_tenant, u.company_id, p_origin, t ->> 'key', t ->> 'title', coalesce(t ->> 'description', ''), t ->> 'kind',
      coalesce((t ->> 'requiresFounder')::boolean, true), coalesce((t ->> 'priority')::int, 2), coalesce(t -> 'evidence', '{}'::jsonb), x.id)
    on conflict (company_id, dedupe_key) where status = 'aberta'
    do update set description = excluded.description, evidence = excluded.evidence, updated_at = now();
    get diagnostics n = row_count;
    v_created := v_created + n;
  end loop;
  if p_close_missing then
    -- O que deixou de ser pendência é concluído com evidência (sem apagar histórico).
    update public.tasks set status = 'concluida', closed_at = now(), updated_at = now(),
      evidence = evidence || jsonb_build_object('fechada_por', 'night_shift', 'run_id', p_run)
    where tenant_id = p_tenant and company_id = u.company_id and origin = p_origin and status = 'aberta'
      and dedupe_key not in (select e ->> 'key' from jsonb_array_elements(p_tasks) e);
    get diagnostics v_closed = row_count;
  end if;
  return jsonb_build_object('upserted', v_created, 'closed', v_closed);
end;
$$;

create function public.record_source_check(p_source text, p_ok boolean, p_http int, p_hash text, p_error text, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.compliance_source_checks (source_id, ok, http_status, content_hash, error) values (p_source, p_ok, p_http, p_hash, p_error);
  if p_ok and p_text is not null then
    insert into public.compliance_source_versions (source_id, content_hash, text) values (p_source, p_hash, p_text) on conflict do nothing;
  end if;
end;
$$;

create function public.record_compliance_finding(p_tenant uuid, p_run uuid, p_worker text, p_source text, p_kind text,
  p_previous text, p_current text, p_changes jsonb, p_task jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.runs%rowtype; x public.routine_runs%rowtype; v_task uuid; v_id uuid;
begin
  u := app_private.run_held(p_tenant, p_run, p_worker);
  select * into x from public.routine_runs where tenant_id = p_tenant and run_id = p_run;
  select id into v_id from public.compliance_findings where company_id = u.company_id and source_id = p_source and kind = p_kind
    and current_hash is not distinct from p_current;
  if found then return jsonb_build_object('finding_id', v_id, 'replayed', true); end if;
  if p_task is not null then
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence, routine_run_id)
    values (p_tenant, u.company_id, 'compliance_monitor', p_task ->> 'key', p_task ->> 'title', p_task ->> 'description', 'revisao_juridica', true, 1,
      jsonb_build_object('source', p_source, 'previous', p_previous, 'current', p_current), x.id)
    on conflict (company_id, dedupe_key) where status = 'aberta' do update set updated_at = now()
    returning id into v_task;
  end if;
  insert into public.compliance_findings (tenant_id, company_id, source_id, kind, previous_hash, current_hash, changes, status, routine_run_id, task_id)
  values (p_tenant, u.company_id, p_source, p_kind, p_previous, p_current, coalesce(p_changes, '[]'::jsonb),
    case when p_kind = 'linha_de_base' then 'registrada' else 'aberta' end, x.id, v_task)
  returning id into v_id;
  return jsonb_build_object('finding_id', v_id, 'task_id', v_task, 'replayed', false);
end;
$$;

-- Fecha a ocorrência com resultado, custo (do ledger) e status coerente com a execução.
create function public.finish_routine_run(p_tenant uuid, p_run uuid, p_summary text, p_result jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u public.runs%rowtype; v_cost bigint; v_status text;
begin
  select * into u from public.runs where tenant_id = p_tenant and id = p_run;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  select coalesce(sum(case when kind = 'settle' then amount_micros else 0 end), 0) into v_cost from public.usage_ledger where run_id = p_run;
  v_status := case u.state when 'succeeded' then 'concluida' when 'cancelled' then 'cancelada' when 'failed' then 'falhou'
    when 'budget_blocked' then 'falhou' else null end;
  if v_status is null then return jsonb_build_object('status', null, 'run_state', u.state); end if;
  update public.routine_runs set status = v_status, summary = coalesce(p_summary, summary), result = coalesce(p_result, result),
    cost_micros = v_cost, finished_at = coalesce(finished_at, now())
  where tenant_id = p_tenant and run_id = p_run and status in ('enfileirada', 'executando');
  return jsonb_build_object('status', v_status, 'cost_micros', v_cost);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['routines', 'routine_runs', 'tasks', 'compliance_findings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select app_private.is_member(tenant_id)))', t || '_read', t);
  end loop;
  -- Fontes e verificações são informação pública da plataforma: leitura por usuários autenticados.
  foreach t in array array['compliance_sources', 'compliance_source_checks', 'compliance_source_versions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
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
      'create_routine', 'update_routine', 'control_routine', 'enqueue_routine_occurrence', 'run_routine_now', 'due_routines', 'start_routine_run',
      'sync_tasks', 'record_source_check', 'record_compliance_finding', 'finish_routine_run', 'record_routine_skip')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- Fundador conclui ou descarta uma tarefa (owner ou member). O histórico permanece.
create function public.set_task_status(p_actor uuid, p_tenant uuid, p_task uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if p_status not in ('concluida', 'descartada') then raise exception 'invalid_task_status' using errcode = 'P0001'; end if;
  update public.tasks set status = p_status, closed_at = now(), updated_at = now(),
    evidence = evidence || jsonb_build_object('fechada_por', p_actor)
  where tenant_id = p_tenant and id = p_task and status = 'aberta';
  if not found then raise exception 'task_not_open' using errcode = 'P0002'; end if;
  perform app_private.audit(p_tenant, p_actor::text, 'task.close', 'ok', jsonb_build_object('task_id', p_task, 'status', p_status));
end;
$$;
revoke all on function public.set_task_status(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.set_task_status(uuid, uuid, uuid, text) to service_role;
