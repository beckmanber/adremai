-- Reconciliação de implantação (27/11/2026): uma publicação sem confirmação do destino fica "desconhecido".
-- Repetir a mesma publicação é seguro (a hospedagem atualiza a mesma máquina com a mesma configuração) e,
-- com a confirmação do destino, conclui a implantação. Antes, "desconhecido" ficava preso para sempre.
create or replace function public.complete_deployment(p_tenant uuid, p_deployment uuid, p_status text, p_url text, p_remote_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deployments%rowtype;
begin
  if p_status not in ('publicado', 'falhou', 'desconhecido') then raise exception 'invalid_deploy_status' using errcode = 'P0001'; end if;
  select * into d from public.deployments where tenant_id = p_tenant and id = p_deployment for update;
  if not found then raise exception 'deployment_not_found' using errcode = 'P0002'; end if;
  if d.status not in ('publicando', 'desconhecido') then return; end if;
  if d.status = 'desconhecido' and p_status = 'desconhecido' then return; end if;
  if p_status = 'publicado' then
    update public.deployments set status = 'substituido'
    where tenant_id = p_tenant and company_id = d.company_id and target = d.target and status = 'publicado';
    update public.releases set status = 'rolled_back'
    where tenant_id = p_tenant and company_id = d.company_id and target = d.target and status = 'published' and id <> d.release_id;
  end if;
  update public.deployments set status = p_status, url = p_url, remote_id = p_remote_id,
    verified_at = case when p_status = 'publicado' then now() end where id = d.id;
  update public.releases set status = case p_status when 'publicado' then 'published' when 'falhou' then 'failed' else status end,
    remote_deployment_id = p_remote_id where tenant_id = p_tenant and id = d.release_id;
  perform app_private.audit(p_tenant, d.requested_by::text, case when d.status = 'desconhecido' then 'deployment.reconcile' else 'deployment.complete' end, p_status,
    jsonb_build_object('deployment_id', d.id, 'release_id', d.release_id, 'kind', d.kind, 'simulated', d.simulated));
end;
$$;
revoke all on function public.complete_deployment(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_deployment(uuid, uuid, text, text, text) to service_role;
