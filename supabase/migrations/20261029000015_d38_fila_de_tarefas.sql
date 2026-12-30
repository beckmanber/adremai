-- D38 (29/10/2026): fila de tarefas sempre abastecida e tarefa escolhida pelo fundador.
-- Propostas saem das entregas da empresa (hipóteses, experimento, canais, riscos) por código
-- determinístico, sem modelo e sem custo. Nada nasce concluído; escolher só põe no topo da fila.

alter table public.tasks drop constraint tasks_origin_check;
alter table public.tasks add constraint tasks_origin_check
  check (origin in ('night_shift', 'compliance_monitor', 'rotina', 'fundador', 'agente', 'roadmap', 'proposta'));

-- Acrescenta até p_limit propostas (owner ou member). O código decide quantas faltam (tarefas do
-- roadmap já verificadas seguem abertas no banco e não contam como visíveis); o banco limita cada
-- chamada (até 6) e a fila aberta (até 40). Chave já usada em qualquer estado não volta: tarefa
-- descartada não reaparece.
create function public.add_task_proposals(p_actor uuid, p_tenant uuid, p_company uuid, p_tasks jsonb, p_limit int)
returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; v_added int := 0; v_open int;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.companies where tenant_id = p_tenant and id = p_company) then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 40 then raise exception 'too_many_proposals' using errcode = '22023'; end if;
  if p_limit not between 1 and 6 then raise exception 'invalid_limit' using errcode = '22023'; end if;
  -- Serializa por empresa: duas abas abertas não completam a fila em dobro.
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  select count(*) into v_open from public.tasks where tenant_id = p_tenant and company_id = p_company and status = 'aberta' and origin <> 'compliance_monitor';
  for t in select * from jsonb_array_elements(p_tasks) loop
    exit when v_added >= p_limit or v_open >= 40;
    if coalesce(char_length(trim(t ->> 'titulo')), 0) not between 3 and 200 or coalesce(t ->> 'chave', '') !~ '^[a-z0-9:_-]{3,120}$' then
      raise exception 'invalid_proposal' using errcode = '22023';
    end if;
    continue when exists (select 1 from public.tasks where tenant_id = p_tenant and company_id = p_company and dedupe_key = 'proposta:' || (t ->> 'chave'));
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence)
    values (p_tenant, p_company, 'proposta', 'proposta:' || (t ->> 'chave'), trim(t ->> 'titulo'), left(coalesce(t ->> 'detalhe', ''), 4000),
      case when t ->> 'tipo' = 'pesquisa' then 'pesquisa' else 'acompanhamento' end, false, 2,
      jsonb_build_object('categoria', left(coalesce(t ->> 'categoria', 'Operação'), 40), 'fonte', left(coalesce(t ->> 'fonte', ''), 120),
        'simulada', coalesce((t ->> 'simulada')::boolean, false)));
    v_added := v_added + 1;
    v_open := v_open + 1;
  end loop;
  if v_added > 0 then
    perform app_private.audit(p_tenant, p_actor::text, 'task.propose', 'ok', jsonb_build_object('company_id', p_company, 'added', v_added));
  end if;
  return v_added;
end;
$$;

-- O fundador escolhe uma tarefa: ela vai para o topo da fila (prioridade alta) com data da escolha.
create function public.choose_task(p_actor uuid, p_tenant uuid, p_task uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  update public.tasks set priority = 1, updated_at = now(),
    evidence = evidence || jsonb_build_object('escolhida_em', now(), 'escolhida_por', p_actor)
  where tenant_id = p_tenant and id = p_task and status = 'aberta' and origin <> 'compliance_monitor';
  if not found then raise exception 'task_not_open' using errcode = 'P0002'; end if;
  perform app_private.audit(p_tenant, p_actor::text, 'task.choose', 'ok', jsonb_build_object('task_id', p_task));
end;
$$;

-- Roadmap refeito (mudança de nome, público…) não descarta a tarefa que o fundador escolheu.
create or replace function public.sync_roadmap_tasks(p_tenant uuid, p_run uuid, p_worker text, p_artifact uuid, p_tasks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; t jsonb;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' then raise exception 'run_not_pipeline' using errcode = '42501'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 30 then raise exception 'too_many_roadmap_tasks' using errcode = '22023'; end if;
  if not exists (select 1 from public.artifacts a where a.tenant_id = p_tenant and a.id = p_artifact and a.company_id = r.company_id and a.kind = 'roadmap') then
    raise exception 'roadmap_not_found' using errcode = 'P0002';
  end if;
  -- Roadmap novo substitui as tarefas abertas do anterior (descartadas com motivo, não apagadas),
  -- exceto as escolhidas pelo fundador.
  update public.tasks set status = 'descartada', closed_at = now(), evidence = evidence || '{"motivo": "roadmap atualizado"}'::jsonb
  where tenant_id = p_tenant and company_id = r.company_id and origin = 'roadmap' and status = 'aberta'
    and coalesce(evidence ->> 'roadmap_artifact_id', '') <> p_artifact::text and not (evidence ? 'escolhida_em');
  for t in select * from jsonb_array_elements(p_tasks) loop
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence)
    values (p_tenant, r.company_id, 'roadmap', left('roadmap:' || p_artifact || ':' || (t ->> 'id'), 200), left(t ->> 'titulo', 200),
      left(coalesce(t ->> 'detalhe', ''), 4000), 'acompanhamento', coalesce((t ->> 'requer_fundador')::boolean, false),
      least(greatest(coalesce((t ->> 'prioridade')::int, 2), 1), 3),
      jsonb_build_object('roadmap_artifact_id', p_artifact, 'resultado', t ->> 'resultado', 'tarefa', t ->> 'id', 'verificacao', t ->> 'verificacao',
        'autorizacao', t ->> 'autorizacao'))
    on conflict (company_id, dedupe_key) where status = 'aberta' do nothing;
  end loop;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('add_task_proposals', 'choose_task', 'sync_roadmap_tasks')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
