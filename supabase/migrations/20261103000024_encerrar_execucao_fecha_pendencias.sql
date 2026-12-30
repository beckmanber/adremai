-- Execução encerrada fecha o que ficou aberto (teste real do diretor de site, 02/11/2026).
-- A conexão com o banco caiu depois de uma chamada de modelo já respondida: a reserva ficou 'held' e o
-- registro do agente ficou 'executando' para sempre, porque o fluxo de criação não chamava
-- finish_agent_run (só o laboratório e as rotinas chamavam). Agora a própria transição para um estado
-- final (succeeded, failed, cancelled) fecha as pendências da execução, em qualquer caminho:
--  - reserva ainda 'held' vira 'effect_unknown' (a chamada pode ter sido cobrada: a verba continua
--    retida até reconciliar; nada é liberado sem prova), com linha 'unknown' no ledger;
--  - agente 'enfileirada'/'executando' vira 'falhou'/'cancelada' com o motivo e o custo liquidado
--    (finish_agent_run, que já existia).
-- 'budget_blocked' e 'paused' ficam de fora: a execução volta a rodar e retoma de onde parou.

create function app_private.close_run_leftovers(p_tenant uuid, p_run uuid, p_to text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  for v in select id, currency from public.reservations
    where tenant_id = p_tenant and run_id = p_run and status = 'held' for update
  loop
    update public.reservations set status = 'effect_unknown' where id = v.id;
    insert into public.usage_ledger (tenant_id, run_id, reservation_id, kind, amount_micros, currency, usage)
    values (p_tenant, p_run, v.id, 'unknown', 0, v.currency,
      jsonb_build_object('motivo', 'execucao_encerrada_com_reserva_aberta', 'estado_final', p_to));
  end loop;
  if exists (select 1 from public.agent_runs where tenant_id = p_tenant and run_id = p_run) then
    perform public.finish_agent_run(p_tenant, p_run);
  end if;
end;
$$;
revoke all on function app_private.close_run_leftovers(uuid, uuid, text) from public, anon, authenticated;
grant execute on function app_private.close_run_leftovers(uuid, uuid, text) to service_role;

create or replace function app_private.transition(p_tenant uuid, p_run uuid, p_expected_version int, p_to text, p_actor text, p_detail jsonb default '{}'::jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_from text; v_version int;
begin
  select r.state, r.version into v_from, v_version from public.runs r
  where r.tenant_id = p_tenant and r.id = p_run for update;
  if not found then raise exception 'run_not_found' using errcode = 'P0002'; end if;
  if p_expected_version is not null and v_version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if not app_private.valid_transition(v_from, p_to) then
    raise exception 'invalid_transition: % -> %', v_from, p_to using errcode = 'P0001';
  end if;
  update public.runs set state = p_to, version = version + 1, updated_at = now(),
    -- Em pausa/cancelamento o worker em voo mantém o lease para salvar o passo concluído.
    lease_owner = case when p_to in ('running', 'paused', 'cancel_requested') then lease_owner else null end,
    lease_expires_at = case when p_to in ('running', 'paused', 'cancel_requested') then lease_expires_at else null end
  where tenant_id = p_tenant and id = p_run;
  insert into public.run_events (tenant_id, run_id, kind, from_state, to_state, actor, detail)
  values (p_tenant, p_run, 'transition', v_from, p_to, p_actor, p_detail);
  if p_to in ('succeeded', 'failed', 'cancelled') then
    perform app_private.close_run_leftovers(p_tenant, p_run, p_to);
  end if;
  return v_version + 1;
end;
$$;

-- Pesquisa já paga salva antes da síntese (mesmo teste real): os rastros das buscas ficam no registro do
-- agente enquanto ele ainda executa; se a síntese ou a conexão falharem depois, a pesquisa não se perde e
-- pode ser reaproveitada por uma execução nova com as mesmas instruções e os mesmos materiais.
create function public.record_agent_research(p_tenant uuid, p_run uuid, p_worker text, p_research jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.run_held(p_tenant, p_run, p_worker);
  if jsonb_typeof(p_research) <> 'object' or not (p_research ? 'pesquisa_hash') or octet_length(p_research::text) > 300000 then
    raise exception 'invalid_research_record' using errcode = '22023';
  end if;
  update public.agent_runs set result = coalesce(result, '{}'::jsonb) || jsonb_build_object('pesquisa_hash', p_research -> 'pesquisa_hash', 'pesquisa_traces', p_research -> 'pesquisa_traces')
  where tenant_id = p_tenant and run_id = p_run and status = 'executando';
  if not found then raise exception 'agent_run_not_running' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function public.record_agent_research(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_agent_research(uuid, uuid, text, jsonb) to service_role;
