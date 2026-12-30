-- D37 (28/10/2026): o Adremai se apresenta como produto para criar e operar empresas. Separa o que é
-- do cliente (conversa, tarefas, empresas) do que é interno (diagnóstico de agentes, avaliações).
-- Tudo reversível: nada é apagado; só marcações e uma coluna de arquivamento.

-- 1. Mensagens internas: messages é append-only. As novas levam refs.audience = 'interno'; as antigas
-- de diagnóstico são classificadas na leitura (src/lib/app/state.ts), sem reescrever o histórico.

-- 2. Arquivar empresa (titular): some do portfólio, nada é apagado; desarquivar volta ao normal.
alter table public.companies add column archived_at timestamptz;

create function public.set_company_archived(p_actor uuid, p_tenant uuid, p_company uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  update public.companies set archived_at = case when p_archived then coalesce(archived_at, now()) else null end
  where tenant_id = p_tenant and id = p_company;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  perform app_private.audit(p_tenant, p_actor::text, case when p_archived then 'company.archive' else 'company.unarchive' end, 'ok',
    jsonb_build_object('company_id', p_company));
end;
$$;

-- 3. Tarefas do roadmap na fila real (origem própria), vinculadas ao resultado e à tarefa do roadmap.
alter table public.tasks drop constraint tasks_origin_check;
alter table public.tasks add constraint tasks_origin_check check (origin in ('night_shift', 'compliance_monitor', 'rotina', 'fundador', 'agente', 'roadmap'));

create function public.sync_roadmap_tasks(p_tenant uuid, p_run uuid, p_worker text, p_artifact uuid, p_tasks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; t jsonb;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' then raise exception 'run_not_pipeline' using errcode = '42501'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) > 30 then raise exception 'too_many_roadmap_tasks' using errcode = '22023'; end if;
  if not exists (select 1 from public.artifacts a where a.tenant_id = p_tenant and a.id = p_artifact and a.company_id = r.company_id and a.kind = 'roadmap') then
    raise exception 'roadmap_not_found' using errcode = 'P0002';
  end if;
  -- Roadmap novo substitui as tarefas abertas do anterior (descartadas com motivo, não apagadas).
  update public.tasks set status = 'descartada', closed_at = now(), evidence = evidence || '{"motivo": "roadmap atualizado"}'::jsonb
  where tenant_id = p_tenant and company_id = r.company_id and origin = 'roadmap' and status = 'aberta'
    and coalesce(evidence ->> 'roadmap_artifact_id', '') <> p_artifact::text;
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
    where n.nspname = 'public' and p.proname in ('set_company_archived', 'sync_roadmap_tasks')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
