-- D36: a prévia automática pode tentar de novo quando a tentativa anterior falhou (a chave de
-- idempotência inclui o número de tentativas falhas). Prévia ativa ou em andamento: nada novo.
create or replace function public.auto_request_preview(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; m public.mandates%rowtype; b public.builds%rowtype; bm public.mandates%rowtype; v_run uuid; v_failed int;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' or r.phase <> 'reviewing' then raise exception 'run_not_pipeline_reviewing' using errcode = '42501'; end if;
  select * into m from public.mandates where tenant_id = p_tenant and id = r.mandate_id;
  if not ((m.scope -> 'tools') ? 'build.auto') then return jsonb_build_object('status', 'manual'); end if;
  select * into b from public.builds where tenant_id = p_tenant and company_id = r.company_id order by version desc limit 1;
  if not found or b.status <> 'aprovado_nos_testes' then return jsonb_build_object('status', 'sem_build_aprovado'); end if;
  if exists (select 1 from public.previews p where p.build_id = b.id and p.status = 'ativa' and p.expires_at > now()) then
    return jsonb_build_object('status', 'previa_ativa');
  end if;
  if exists (select 1 from public.runs x where x.tenant_id = p_tenant and x.company_id = r.company_id and x.purpose = 'build' and x.phase = 'reviewing'
      and x.state in ('queued', 'running')) then
    return jsonb_build_object('status', 'previa_em_andamento');
  end if;
  select * into bm from public.mandates where tenant_id = p_tenant and company_id = r.company_id and purpose = 'build' and status = 'active'
    and valid_until > now() order by granted_at desc limit 1;
  if not found then return jsonb_build_object('status', 'sem_mandato_de_construcao'); end if;
  select count(*) into v_failed from public.runs x where x.tenant_id = p_tenant and x.company_id = r.company_id and x.purpose = 'build'
    and x.phase = 'reviewing' and x.state = 'failed' and x.idempotency_key like 'auto-previa:' || b.id || '%';
  if v_failed >= 3 then return jsonb_build_object('status', 'tentativas_esgotadas'); end if;
  v_run := public.enqueue_build_run(m.granted_by, p_tenant, r.company_id, bm.id, 'reviewing', 'auto-previa:' || b.id || ':' || v_failed, jsonb_build_object('buildId', b.id));
  return jsonb_build_object('status', 'pedida', 'run_id', v_run, 'build_id', b.id);
end;
$$;
