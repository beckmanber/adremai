-- F3: quando uma fonte oficial volta a responder, os achados "fonte_indisponivel" abertos
-- daquela fonte e empresa são encerrados (status 'registrada'), sem apagar o histórico.
create function public.close_unavailable_findings(p_tenant uuid, p_run uuid, p_worker text, p_source text)
returns int language plpgsql security definer set search_path = '' as $$
declare u public.runs%rowtype; n int;
begin
  u := app_private.run_held(p_tenant, p_run, p_worker);
  update public.compliance_findings set status = 'registrada'
  where tenant_id = p_tenant and company_id = u.company_id and source_id = p_source and kind = 'fonte_indisponivel' and status = 'aberta';
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.close_unavailable_findings(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.close_unavailable_findings(uuid, uuid, text, text) to service_role;
