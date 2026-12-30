-- Saldo livre para uma chamada OPCIONAL (nova tentativa de síntese, correção da crítica), sem efeito
-- colateral: reserve_budget pausa a execução quando falta verba, o que perdia a tentativa anterior já paga.
-- Mesmas contas da reserva (plataforma, workspace, empresa, mandato, execução e, no caminho real, platform_live).
create function public.budget_headroom(p_tenant uuid, p_run uuid, p_currency text, p_live boolean)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare r public.runs%rowtype; v bigint;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  select min(a.cap_micros - a.reserved_micros - a.spent_micros) into v
  from public.budget_accounts a
  where a.currency = p_currency and (
    a.scope = 'platform'
    or (a.scope = 'tenant' and a.tenant_id = p_tenant)
    or (a.scope = 'company' and a.company_id = r.company_id)
    or (a.scope = 'mandate' and a.mandate_id = r.mandate_id)
    or (a.scope = 'run' and a.run_id = r.id)
    or (p_live and a.scope = 'platform_live'));
  return greatest(coalesce(v, 0), 0);
end;
$$;
revoke all on function public.budget_headroom(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.budget_headroom(uuid, uuid, text, boolean) to service_role;
