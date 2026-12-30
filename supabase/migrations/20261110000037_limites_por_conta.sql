-- Limites POR CONTA contra abuso (fundador, 10/11/2026). Não há cota geral de tweets: cada conta tem o seu limite
-- diário, que vira consumo de créditos quando os planos existirem. Serializados pela linha da conta
-- (workspaces ... for update): pedidos simultâneos não furam o limite.

-- Tweets: até 3 por conta por dia, o mesmo número do worker (BUSINESS_DAILY_PER_TENANT): até 3 avulsos pedidos em
-- 24 h e até 3 campanhas recorrentes ativas. O worker ainda confere os 3 publicados em 24 h por conta.
create or replace function public.start_x_campaign(p_actor uuid, p_tenant uuid, p_company uuid, p_frequency text, p_hour smallint,
  p_timezone text, p_next timestamptz, p_consent text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_class text; v_archived timestamptz;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select data_class, archived_at into v_class, v_archived from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if v_class <> 'real' then raise exception 'empresa_ficticia' using errcode = '42501'; end if;
  if v_archived is not null then raise exception 'empresa_arquivada' using errcode = '42501'; end if;
  if p_frequency not in ('uma_vez', 'diaria', 'dias_uteis', 'semanal') then raise exception 'agenda_invalida' using errcode = '22023'; end if;
  if p_next is null or p_next < now() - interval '1 minute' or p_next > now() + interval '8 days' then raise exception 'agenda_invalida' using errcode = '22023'; end if;
  if p_frequency = 'uma_vez' then
    if exists (select 1 from public.x_campaigns where tenant_id = p_tenant and company_id = p_company and frequency = 'uma_vez' and created_at > now() - interval '24 hours') then
      raise exception 'limite_tweet_avulso' using errcode = '54000';
    end if;
    if (select count(*) from public.x_campaigns where tenant_id = p_tenant and frequency = 'uma_vez' and created_at > now() - interval '24 hours') >= 3 then
      raise exception 'limite_tweet_conta' using errcode = '54000';
    end if;
  elsif (select count(*) from public.x_campaigns where tenant_id = p_tenant and company_id <> p_company and status = 'ativa' and frequency <> 'uma_vez') >= 3 then
    raise exception 'limite_campanhas_conta' using errcode = '54000';
  end if;
  update public.x_campaigns set status = 'encerrada', next_run_at = null, ended_at = now(), ended_by = p_actor
   where tenant_id = p_tenant and company_id = p_company and status = 'ativa' and (frequency = 'uma_vez') = (p_frequency = 'uma_vez');
  insert into public.x_campaigns (tenant_id, company_id, frequency, hour, timezone, status, next_run_at, consent_version, created_by)
  values (p_tenant, p_company, p_frequency, p_hour, p_timezone, 'ativa', p_next, p_consent, p_actor) returning id into v_id;
  return v_id;
end;
$$;

-- Tarefas: antes de pôr a IA para trabalhar, reserva a execução. Até 10 por conta em 24 h e 3 tentativas por tarefa.
create function public.reserve_task_start(p_actor uuid, p_tenant uuid, p_company uuid, p_task uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v public.tasks%rowtype; v_tries int;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select * into v from public.tasks where tenant_id = p_tenant and company_id = p_company and id = p_task for update;
  if not found or v.status <> 'aberta' or not (v.evidence ? 'executor') then raise exception 'task_not_open' using errcode = 'P0002'; end if;
  if v.evidence ? 'run_id' or v.evidence ? 'campaign_id' then raise exception 'task_already_running' using errcode = '55006'; end if;
  v_tries := coalesce((v.evidence ->> 'tentativas')::int, 0);
  if v_tries >= 3 then raise exception 'task_attempts_exceeded' using errcode = '54000'; end if;
  -- Soma as tentativas das tarefas reservadas nas últimas 24 h: reativar a mesma tarefa também conta.
  if (select coalesce(sum(coalesce((evidence ->> 'tentativas')::int, 1)), 0) from public.tasks
      where tenant_id = p_tenant and (evidence ->> 'reservada_em')::timestamptz > now() - interval '24 hours') >= 10 then
    raise exception 'limite_tarefas_dia' using errcode = '54000';
  end if;
  update public.tasks set evidence = evidence || jsonb_build_object('reservada_em', now(), 'tentativas', v_tries + 1), updated_at = now() where id = p_task;
  return v_tries + 1;
end;
$$;

-- Fim da execução: a terceira reprovação tira a tarefa da fila (não volta; outra entra no lugar).
create or replace function public.finish_task_run(p_tenant uuid, p_run uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.agent_runs%rowtype; v uuid;
begin
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then return jsonb_build_object('status', 'sem_execucao'); end if;
  if a.status in ('enfileirada', 'executando') then return jsonb_build_object('status', 'em_andamento'); end if;
  if a.status = 'concluida' then
    update public.tasks set status = 'concluida', closed_at = now(), updated_at = now(),
      evidence = evidence || jsonb_build_object('resultado_agent_run_id', a.id, 'concluida_por', 'sistema')
    where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text returning id into v;
  else
    update public.tasks set updated_at = now(), priority = 2,
      status = case when coalesce((evidence ->> 'tentativas')::int, 0) >= 3 then 'descartada' else status end,
      closed_at = case when coalesce((evidence ->> 'tentativas')::int, 0) >= 3 then now() else closed_at end,
      evidence = (evidence - 'run_id' - 'agent_run_id' - 'iniciada_em' - 'iniciada_por' - 'escolhida_em')
        || jsonb_build_object('ultima_falha', left(coalesce(a.error, a.status), 200))
    where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text returning id into v;
  end if;
  return jsonb_build_object('status', a.status, 'task_id', v);
end;
$$;

revoke all on function public.reserve_task_start(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_task_start(uuid, uuid, uuid, uuid) to service_role;
