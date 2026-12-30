-- Adremai M2 — controle do trabalho por empresa (pausar/retomar/cancelar).
-- Motivo (teste no navegador, 27/10/2026): a interface pedia pausa pelo ID da tarefa
-- que conhecia; entre a atualização da tela e o clique a fase terminava e outra
-- começava, e a pausa caía numa tarefa concluída. O controle passa a ser resolvido
-- no banco, no momento do pedido, com a empresa travada.

alter table public.companies add column work_hold boolean not null default false;

-- enqueue_run (M1) + recusa enquanto a empresa está em espera. O FOR SHARE na
-- empresa serializa com o FOR UPDATE de request_company_control: nenhuma tarefa
-- nova escapa de uma pausa concorrente.
create or replace function public.enqueue_run(p_actor uuid, p_tenant uuid, p_company uuid, p_mandate uuid, p_phase text, p_idempotency_key text)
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
  insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
  values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', v_id), 'run.dispatch:' || v_id);
  return v_id;
end;
$$;

create function public.request_company_control(p_actor uuid, p_tenant uuid, p_company uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; v_run uuid; v_to text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if p_action not in ('pause', 'resume', 'cancel') then raise exception 'invalid_control' using errcode = 'P0001'; end if;
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;

  if p_action = 'pause' then
    update public.companies set work_hold = true where tenant_id = p_tenant and id = p_company;
    for r in select id, version from public.runs where tenant_id = p_tenant and company_id = p_company
      and state in ('queued', 'running', 'awaiting_approval') order by created_at for update
    loop
      perform app_private.transition(p_tenant, r.id, r.version, 'paused', p_actor::text);
      v_run := r.id; v_to := 'paused';
    end loop;
  elsif p_action = 'resume' then
    update public.companies set work_hold = false where tenant_id = p_tenant and id = p_company;
    for r in select id, version from public.runs where tenant_id = p_tenant and company_id = p_company
      and state = 'paused' order by created_at for update
    loop
      perform app_private.transition(p_tenant, r.id, r.version, 'queued', p_actor::text);
      insert into public.outbox_events (tenant_id, topic, payload, dedupe_key)
      values (p_tenant, 'run.dispatch', jsonb_build_object('tenant_id', p_tenant, 'run_id', r.id),
        'run.dispatch:' || r.id || ':v' || (r.version + 1));
      v_run := r.id; v_to := 'queued';
    end loop;
  else
    for r in select id, version from public.runs where tenant_id = p_tenant and company_id = p_company
      and state in ('queued', 'running', 'awaiting_approval', 'paused', 'budget_blocked') order by created_at for update
    loop
      perform app_private.transition(p_tenant, r.id, r.version, 'cancel_requested', p_actor::text);
      v_run := r.id; v_to := 'cancel_requested';
    end loop;
  end if;

  perform app_private.audit(p_tenant, p_actor::text, 'company.control', 'ok',
    jsonb_build_object('company_id', p_company, 'action', p_action, 'run_id', v_run, 'to', v_to));
  return jsonb_build_object('action', p_action, 'run_id', v_run, 'state', v_to);
end;
$$;

revoke all on function public.request_company_control(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_company_control(uuid, uuid, uuid, text) to service_role;
-- create or replace preserva os grants de enqueue_run; reforço explícito:
revoke all on function public.enqueue_run(uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.enqueue_run(uuid, uuid, uuid, uuid, text, text) to service_role;
