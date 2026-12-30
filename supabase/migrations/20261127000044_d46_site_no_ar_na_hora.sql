-- D46 (ordem do fundador, 27/11/2026): "nunca deixe de botar um site no ar. Quando alguém fizer o
-- onboarding o site tem que ir no ar na hora." E: "nenhuma dessas 6 pendências é problema do Adremai."
--
-- 1. Pendências do titular ou de profissional (registros de acesso, encarregado, transferência
--    internacional, incidente, CDC, revisão jurídica) deixam de bloquear a publicação: continuam no
--    portão como 'pending' (aviso visível ao cliente), sem exigir ciência registrada (CMP-CIENCIA).
--    Continuam bloqueando: build não aprovado nos testes, verificações do site reprovadas e os
--    bloqueios críticos da avaliação (jurisdição sem pesquisa, dados sensíveis, crianças e adolescentes).
-- 2. auto_publish_site: no fim do onboarding (fase reviewing, mandato com 'build.auto'), pede a
--    publicação e a aprova em nome do titular que concedeu o mandato. A aprovação continua vinculada
--    a hash, commit, destino e versão, e é consumida uma vez em begin_deployment, como no botão.

create or replace function public.compliance_gate(p_release uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare rel record; v_blockers jsonb := '[]'::jsonb;
begin
  select r.id, r.status, b.status as build_status, b.execution, b.report, a.id as assessment_id, a.assessment_hash,
         a.blockers, a.pending, (k.assessment_id is not null) as acknowledged
  into rel
  from public.releases r
  join public.builds b on b.tenant_id = r.tenant_id and b.id = r.build_id
  join public.compliance_assessments a on a.tenant_id = b.tenant_id and a.spec_id = b.spec_id
  left join public.compliance_acknowledgments k on k.assessment_id = a.id and k.assessment_hash = a.assessment_hash
  where r.id = p_release;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  if rel.build_status <> 'aprovado_nos_testes' then v_blockers := v_blockers || '[{"id": "BUILD", "reason": "build não aprovado nos testes"}]'::jsonb; end if;
  if coalesce((rel.report -> 'verify' ->> 'passed')::boolean, false) is not true then
    v_blockers := v_blockers || '[{"id": "CMP-TESTES", "reason": "verificações de conformidade não aprovadas"}]'::jsonb;
  end if;
  v_blockers := v_blockers || coalesce(rel.blockers, '[]'::jsonb);
  -- D46: pendências são aviso, não bloqueio (a ciência continua registrável e aparece no portão).
  return jsonb_build_object('release_id', rel.id, 'assessment_id', rel.assessment_id, 'passed', jsonb_array_length(v_blockers) = 0,
    'blockers', v_blockers, 'pending', rel.pending, 'acknowledged', rel.acknowledged, 'execution', rel.execution);
end;
$$;
revoke all on function public.compliance_gate(uuid) from public, anon;
grant execute on function public.compliance_gate(uuid) to authenticated, service_role;

create function public.auto_publish_site(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; m public.mandates%rowtype; b public.builds%rowtype; rel public.releases%rowtype; v jsonb;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' or r.phase <> 'reviewing' then raise exception 'run_not_pipeline_reviewing' using errcode = '42501'; end if;
  select * into m from public.mandates where tenant_id = p_tenant and id = r.mandate_id;
  if not ((m.scope -> 'tools') ? 'build.auto') then return jsonb_build_object('status', 'manual'); end if;
  -- Site já no ar (ou em transição) nesta empresa: nada novo; trocar de versão continua sendo pelo botão.
  if exists (select 1 from public.deployments d where d.tenant_id = p_tenant and d.company_id = r.company_id
      and d.status in ('publicando', 'publicado', 'desconhecido', 'retirando')) then
    return jsonb_build_object('status', 'ja_publicado');
  end if;
  select * into b from public.builds where tenant_id = p_tenant and company_id = r.company_id order by version desc limit 1;
  if not found or b.status <> 'aprovado_nos_testes' then return jsonb_build_object('status', 'sem_build_aprovado'); end if;
  select * into rel from public.releases where tenant_id = p_tenant and build_id = b.id and status = 'built' order by created_at desc limit 1;
  if not found then return jsonb_build_object('status', 'sem_versao_para_publicar'); end if;
  v := public.request_publish(m.granted_by, p_tenant, rel.id);
  if v ->> 'approval_id' is null then
    return jsonb_build_object('status', 'bloqueado', 'gate', v -> 'gate');
  end if;
  perform public.decide_approval(m.granted_by, p_tenant, (v ->> 'approval_id')::uuid, 'approved');
  perform app_private.audit(p_tenant, p_worker, 'publish.auto', 'ok',
    jsonb_build_object('release_id', rel.id, 'run_id', p_run, 'mandate_id', m.id, 'approved_for', m.granted_by));
  return jsonb_build_object('status', 'autorizada', 'release_id', rel.id, 'actor', m.granted_by, 'execution', b.execution);
end;
$$;
revoke all on function public.auto_publish_site(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.auto_publish_site(uuid, uuid, text) to service_role;
