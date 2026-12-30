-- Retomada de bloqueio por verba com espaço próprio de chaves de reserva (02/11/2026): sem isso, o agente
-- recomeçava o passo e repetia a chave de uma chamada já liquidada, e o gateway (corretamente) recusava.
create or replace function public.request_company_control(p_actor uuid, p_tenant uuid, p_company uuid, p_action text)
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
    for r in select id, version, state from public.runs where tenant_id = p_tenant and company_id = p_company
      and state in ('paused', 'budget_blocked') order by created_at for update
    loop
      -- Bloqueio por verba: a chamada recusada não aconteceu e as anteriores estão liquidadas. A retomada
      -- ganha um número no checkpoint, e as chaves de reserva do passo usam esse número (sem colidir com
      -- reservas já liquidadas). Retomada de pausa mantém as chaves (protege contra repetir após timeout).
      if r.state = 'budget_blocked' then
        update public.runs set checkpoint = jsonb_set(coalesce(checkpoint, '{"step": 0, "state": {}}'::jsonb), '{state,retomada_verba}',
          to_jsonb(coalesce((checkpoint #>> '{state,retomada_verba}')::int, 0) + 1), true)
        where id = r.id;
        select version into r.version from public.runs where id = r.id;
      end if;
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
