-- Editor do site (fundador, 27/11/2026; pacote do redesign, "Site, editor e domínios"): o titular edita os
-- textos e a ordem das seções no painel. A edição vira uma NOVA versão do escopo (mesma avaliação de
-- conformidade da versão de base, porque só muda texto e ordem), aceita pelo titular, e uma nova construção
-- que, aprovada nos testes, é publicada. A versão anterior continua no ar até a nova passar e fica no
-- histórico para voltar (prepare_rollback).

create function public.record_site_edit(p_actor uuid, p_tenant uuid, p_company uuid, p_base_spec uuid, p_spec jsonb,
  p_spec_hash text, p_cap_micros bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare base public.build_specs%rowtype; v_spec uuid; v_version int; acc jsonb;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  select * into base from public.build_specs where tenant_id = p_tenant and company_id = p_company and status = 'aceito';
  -- Concorrência: a edição vale só sobre a versão em vigor (outra edição ou reconstrução no meio: recarregar).
  if not found or base.id <> p_base_spec then raise exception 'site_edit_conflict' using errcode = 'P0001'; end if;
  if exists (select 1 from public.runs x where x.tenant_id = p_tenant and x.company_id = p_company and x.purpose = 'build'
      and x.phase = 'building' and x.state in ('queued', 'running')) then
    raise exception 'site_build_in_progress' using errcode = 'P0001';
  end if;
  if p_spec_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_spec_hash' using errcode = '22023'; end if;
  select coalesce(max(version), 0) + 1 into v_version from public.build_specs where tenant_id = p_tenant and company_id = p_company;
  insert into public.build_specs (tenant_id, company_id, version, product_type, description, spec, spec_hash, gaps, simulated, run_id)
  values (p_tenant, p_company, v_version, base.product_type, 'Edição do site pelo titular: textos e ordem das seções.', p_spec, p_spec_hash,
    base.gaps, base.simulated, null)
  returning id into v_spec;
  insert into public.compliance_assessments (tenant_id, company_id, spec_id, rules_version, jurisdiction, requirements, data_matrix,
    documents, blockers, pending, assessment_hash)
  select tenant_id, company_id, v_spec, rules_version, jurisdiction, requirements, data_matrix, documents, blockers, pending, assessment_hash
  from public.compliance_assessments where tenant_id = p_tenant and spec_id = base.id;
  if not found then raise exception 'assessment_not_found' using errcode = 'P0002'; end if;
  acc := public.accept_build_spec(p_actor, p_tenant, v_spec, true, 'USD', p_cap_micros, now() + interval '7 days');
  perform app_private.audit(p_tenant, p_actor::text, 'site.edit', 'ok',
    jsonb_build_object('spec_id', v_spec, 'base_spec_id', base.id, 'version', v_version, 'mandate_id', acc ->> 'mandate_id'));
  return jsonb_build_object('spec_id', v_spec, 'version', v_version, 'mandate_id', acc ->> 'mandate_id');
end;
$$;

-- Publicação da construção pedida com "publicar" (edição do titular): mesmo pedido, aprovação e consumo do
-- botão, em nome de quem pediu a construção (titular, conferido em request_publish e decide_approval).
create function public.auto_publish_build(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; b public.builds%rowtype; rel public.releases%rowtype; v jsonb;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'build' or r.phase <> 'building' then raise exception 'run_not_build' using errcode = '42501'; end if;
  if coalesce(r.input ->> 'publicar', '') <> 'true' then return jsonb_build_object('status', 'manual'); end if;
  select * into b from public.builds where tenant_id = p_tenant and run_id = p_run;
  if not found or b.status <> 'aprovado_nos_testes' then return jsonb_build_object('status', 'sem_build_aprovado'); end if;
  select * into rel from public.releases where tenant_id = p_tenant and build_id = b.id and status = 'built' order by created_at desc limit 1;
  if not found then return jsonb_build_object('status', 'sem_versao_para_publicar'); end if;
  v := public.request_publish(r.created_by, p_tenant, rel.id);
  if v ->> 'approval_id' is null then return jsonb_build_object('status', 'bloqueado', 'gate', v -> 'gate'); end if;
  perform public.decide_approval(r.created_by, p_tenant, (v ->> 'approval_id')::uuid, 'approved');
  perform app_private.audit(p_tenant, p_worker, 'publish.auto_build', 'ok', jsonb_build_object('release_id', rel.id, 'run_id', p_run, 'approved_for', r.created_by));
  return jsonb_build_object('status', 'autorizada', 'release_id', rel.id, 'actor', r.created_by, 'execution', b.execution);
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('record_site_edit', 'auto_publish_build')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
