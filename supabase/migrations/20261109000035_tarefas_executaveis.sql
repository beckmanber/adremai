-- Tarefas que o Adremai executa sozinho (fundador, 09/11/2026, D44). A fila do cliente só tem tarefas com
-- executor ('documento', 'tweet', 'analise'); nada que dependa do cliente nem que ele marque como concluída.
-- Concluir é do sistema, com evidência: a execução do agente terminou aprovada ou o tweet saiu.

-- Propostas passam a carregar o executor e o modelo da tarefa; a fila conta só as executáveis.
create or replace function public.add_task_proposals(p_actor uuid, p_tenant uuid, p_company uuid, p_tasks jsonb, p_limit int)
returns int language plpgsql security definer set search_path = '' as $$
declare t jsonb; v_added int := 0; v_open int;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.companies where tenant_id = p_tenant and id = p_company) then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 40 then raise exception 'too_many_proposals' using errcode = '22023'; end if;
  if p_limit not between 1 and 6 then raise exception 'invalid_limit' using errcode = '22023'; end if;
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  select count(*) into v_open from public.tasks where tenant_id = p_tenant and company_id = p_company and status = 'aberta' and evidence ? 'executor';
  for t in select * from jsonb_array_elements(p_tasks) loop
    exit when v_added >= p_limit or v_open >= 12;
    if coalesce(char_length(trim(t ->> 'titulo')), 0) not between 3 and 200 or coalesce(t ->> 'chave', '') !~ '^[a-z0-9:_-]{3,120}$'
       or coalesce(t ->> 'executor', '') not in ('documento', 'tweet', 'analise') or coalesce(t ->> 'modelo', '') !~ '^[a-z0-9_]{2,40}$' then
      raise exception 'invalid_proposal' using errcode = '22023';
    end if;
    continue when exists (select 1 from public.tasks where tenant_id = p_tenant and company_id = p_company and dedupe_key = 'proposta:' || (t ->> 'chave'));
    insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence)
    values (p_tenant, p_company, 'proposta', 'proposta:' || (t ->> 'chave'), trim(t ->> 'titulo'), left(coalesce(t ->> 'detalhe', ''), 4000),
      'acompanhamento', false, 2,
      jsonb_build_object('categoria', left(coalesce(t ->> 'categoria', 'Operação'), 40), 'executor', t ->> 'executor', 'modelo', t ->> 'modelo',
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

-- Liga a tarefa à execução que acabou de começar (agente ou campanha de tweet). Só o titular; só tarefa
-- executável, aberta, desta empresa e sem execução em andamento.
create function public.mark_task_started(p_actor uuid, p_tenant uuid, p_company uuid, p_task uuid, p_link jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.tasks%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into v from public.tasks where tenant_id = p_tenant and company_id = p_company and id = p_task for update;
  if not found or v.status <> 'aberta' or not (v.evidence ? 'executor') then raise exception 'task_not_open' using errcode = 'P0002'; end if;
  if v.evidence ? 'run_id' or v.evidence ? 'campaign_id' then raise exception 'task_already_running' using errcode = '55006'; end if;
  if jsonb_typeof(p_link) <> 'object' or exists (select 1 from jsonb_object_keys(p_link) k where k not in ('run_id', 'agent_run_id', 'campaign_id'))
     or not (p_link ? 'run_id' or p_link ? 'campaign_id') then
    raise exception 'invalid_task_link' using errcode = '22023';
  end if;
  update public.tasks set priority = 1, updated_at = now(),
    evidence = (evidence - 'ultima_falha') || p_link || jsonb_build_object('iniciada_em', now(), 'iniciada_por', p_actor)
  where id = p_task;
  perform app_private.audit(p_tenant, p_actor::text, 'task.start', 'ok', jsonb_build_object('task_id', p_task) || p_link);
end;
$$;

-- Fim da execução de agente de uma tarefa (servidor): aprovada → tarefa concluída com o resultado; reprovada ou
-- falha → a tarefa volta para a fila, com o motivo, e pode ser ativada de novo.
create function public.finish_task_run(p_tenant uuid, p_run uuid)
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
      evidence = (evidence - 'run_id' - 'agent_run_id' - 'iniciada_em' - 'iniciada_por' - 'escolhida_em')
        || jsonb_build_object('ultima_falha', left(coalesce(a.error, a.status), 200))
    where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text returning id into v;
  end if;
  return jsonb_build_object('status', a.status, 'task_id', v);
end;
$$;

-- Fim de uma ocorrência de tweet de tarefa (worker do X): publicado → concluída; não publicado → volta para a fila.
create function public.finish_task_tweet(p_campaign uuid, p_published boolean, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if p_published then
    update public.tasks set status = 'concluida', closed_at = now(), updated_at = now(),
      evidence = evidence || jsonb_build_object('concluida_por', 'sistema')
    where status = 'aberta' and evidence ->> 'campaign_id' = p_campaign::text returning id into v;
  else
    update public.tasks set updated_at = now(), priority = 2,
      evidence = (evidence - 'campaign_id' - 'iniciada_em' - 'iniciada_por' - 'escolhida_em') || jsonb_build_object('ultima_falha', left(coalesce(p_reason, 'não publicado'), 200))
    where status = 'aberta' and evidence ->> 'campaign_id' = p_campaign::text returning id into v;
  end if;
  return v;
end;
$$;

revoke all on function public.mark_task_started(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.finish_task_run(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_task_tweet(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.mark_task_started(uuid, uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.finish_task_run(uuid, uuid) to service_role;
grant execute on function public.finish_task_tweet(uuid, boolean, text) to service_role;

-- Reparo: propostas do catálogo gravadas pela função antiga (código novo rodando antes desta migração) ficaram sem
-- executor e invisíveis. Ganham o executor e o modelo pela própria chave ('proposta:tpl:<modelo>').
update public.tasks set evidence = evidence || jsonb_build_object(
    'modelo', substring(dedupe_key from '^proposta:tpl:([a-z0-9_]+)$'),
    'executor', case substring(dedupe_key from '^proposta:tpl:([a-z0-9_]+)$') when 'tweet' then 'tweet' when 'analise' then 'analise' else 'documento' end)
 where origin = 'proposta' and dedupe_key ~ '^proposta:tpl:[a-z0-9_]+$' and not (evidence ? 'executor');
