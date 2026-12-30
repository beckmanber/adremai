-- Adremai W1 — workspace empresarial (D29, ADR 0011). Sem mudança de autoridade dos agentes.
-- 1) O titular ou membro cria uma tarefa pelo módulo Tasks (sem passar pelo chat).
-- 2) O fluxo de criação SIMULADO não roda em empresa fictícia do laboratório (causa da mistura
--    "Silubel": a descoberta simulada ignora o contexto da empresa e renomeia a empresa).

create function public.create_founder_task(p_actor uuid, p_tenant uuid, p_company uuid, p_title text, p_description text,
  p_kind text, p_priority int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.companies where tenant_id = p_tenant and id = p_company) then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  if p_kind not in ('decisao', 'acompanhamento', 'pesquisa') then raise exception 'invalid_task_kind' using errcode = '22023'; end if;
  if coalesce(char_length(trim(p_title)), 0) not between 3 and 200 then raise exception 'invalid_task_title' using errcode = '22023'; end if;
  insert into public.tasks (tenant_id, company_id, origin, dedupe_key, title, description, kind, requires_founder, priority, evidence)
  values (p_tenant, p_company, 'fundador', 'fundador:' || gen_random_uuid(), trim(p_title), left(coalesce(p_description, ''), 4000), p_kind, true,
    least(greatest(coalesce(p_priority, 2), 1), 3), jsonb_build_object('criada_por', p_actor))
  returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'task.create', 'ok', jsonb_build_object('task_id', v_id, 'company_id', p_company));
  return v_id;
end;
$$;
revoke all on function public.create_founder_task(uuid, uuid, uuid, text, text, text, int) from public, anon, authenticated;
grant execute on function public.create_founder_task(uuid, uuid, uuid, text, text, text, int) to service_role;

-- Execução do fluxo de criação ou de construção recusada em empresa fictícia (o laboratório usa
-- runs 'agent' e 'routine'). Trava nas runs, não nos mandatos: grant_mandate cria todo mandato com
-- propósito padrão e só depois o ajusta.
create function app_private.forbid_pipeline_run_on_synthetic() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.purpose in ('pipeline', 'build') and exists (
      select 1 from public.companies where tenant_id = new.tenant_id and id = new.company_id and data_class = 'sintetica') then
    raise exception 'synthetic_company_lab_only' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger runs_no_pipeline_on_synthetic before insert on public.runs
  for each row execute function app_private.forbid_pipeline_run_on_synthetic();
