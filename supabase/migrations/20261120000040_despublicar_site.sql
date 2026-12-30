-- Marco C (20/11/2026): tirar o site do ar (despublicar). Independe da hospedagem: o adaptador remove o site
-- no destino e o banco só marca "retirado" depois disso. Remover é idempotente, então repetir é seguro;
-- enquanto a remoção não for confirmada, a implantação fica "retirando" e conta como site no ar.

alter table public.deployments drop constraint deployments_status_check;
alter table public.deployments add constraint deployments_status_check
  check (status in ('publicando', 'publicado', 'falhou', 'substituido', 'desconhecido', 'retirando', 'retirado'));
-- Sem FK para auth.users: a exclusão de conta (ADR 0027) não pode esbarrar aqui.
alter table public.deployments add column retired_at timestamptz, add column retired_by uuid,
  add column retired_reason text check (retired_reason in ('titular', 'inatividade'));

alter table public.releases drop constraint releases_status_check;
alter table public.releases add constraint releases_status_check
  check (status in ('built', 'authorized', 'deploying', 'published', 'failed', 'rolled_back', 'withdrawn'));

-- Publicação: mesma função de 20261027000003, agora recusando publicar enquanto uma retirada não terminou.
create or replace function public.begin_deployment(p_actor uuid, p_tenant uuid, p_release uuid, p_kind text, p_simulated boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.releases%rowtype; v_approval uuid; v_id uuid; v_key text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into r from public.releases where tenant_id = p_tenant and id = p_release;
  if not found then raise exception 'release_not_found' using errcode = 'P0002'; end if;
  v_key := 'deploy:' || r.company_id || ':' || r.artifact_hash || ':' || r.target || ':' || r.id;
  select id into v_id from public.deployments where tenant_id = p_tenant and idempotency_key = v_key;
  if found then return jsonb_build_object('deployment_id', v_id, 'replayed', true); end if;
  if exists (select 1 from public.deployments where tenant_id = p_tenant and company_id = r.company_id and target = r.target and status = 'retirando') then
    raise exception 'unpublish_in_progress' using errcode = 'P0001';
  end if;
  if not (public.compliance_gate(p_release) ->> 'passed')::boolean then raise exception 'compliance_blocked' using errcode = 'P0001'; end if;
  v_approval := public.authorize_release(p_tenant, p_release, p_actor::text);
  update public.releases set status = 'deploying' where id = r.id;
  insert into public.deployments (tenant_id, company_id, release_id, kind, target, simulated, approval_id, idempotency_key, requested_by)
  values (p_tenant, r.company_id, r.id, p_kind, r.target, p_simulated, v_approval, v_key, p_actor) returning id into v_id;
  return jsonb_build_object('deployment_id', v_id, 'replayed', false);
end;
$$;

-- Começa a retirada do site no ar da empresa. Idempotente: com retirada em andamento, devolve a mesma
-- implantação (o servidor repete a remoção). Publicação em voo ou de efeito desconhecido precisa ser
-- reconciliada antes: retirar às cegas poderia deixar no ar o que o banco diz ter tirado.
-- Núcleo sem checagem de papel: só as duas funções abaixo o chamam.
create function app_private.begin_unpublish(p_tenant uuid, p_company uuid, p_by uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.deployments%rowtype;
begin
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.deployments where tenant_id = p_tenant and company_id = p_company and status in ('publicando', 'desconhecido')) then
    raise exception 'deployment_in_flight' using errcode = 'P0001';
  end if;
  select * into d from public.deployments where tenant_id = p_tenant and company_id = p_company and status = 'retirando'
   order by created_at desc limit 1;
  if found then
    return jsonb_build_object('deployment_id', d.id, 'remote_id', d.remote_id, 'target', d.target, 'simulated', d.simulated, 'replayed', true);
  end if;
  select * into d from public.deployments where tenant_id = p_tenant and company_id = p_company and status = 'publicado'
   order by created_at desc limit 1 for update;
  if not found then return jsonb_build_object('deployment_id', null); end if;
  update public.deployments set status = 'retirando', retired_by = p_by, retired_reason = p_reason where id = d.id;
  perform app_private.audit(p_tenant, coalesce(p_by::text, 'sistema'), 'deployment.unpublish', 'requested',
    jsonb_build_object('deployment_id', d.id, 'release_id', d.release_id, 'simulated', d.simulated, 'reason', p_reason));
  return jsonb_build_object('deployment_id', d.id, 'remote_id', d.remote_id, 'target', d.target, 'simulated', d.simulated, 'replayed', false);
end;
$$;

-- Pelo titular, na tela.
create function public.begin_unpublish(p_actor uuid, p_tenant uuid, p_company uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  return app_private.begin_unpublish(p_tenant, p_company, p_actor, 'titular');
end;
$$;

-- Pelo sistema, por regra do serviço (site gratuito sem uso: 20261120000041). Motivo em lista fechada.
create function public.begin_unpublish_by_system(p_tenant uuid, p_company uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_reason is distinct from 'inatividade' then raise exception 'invalid_reason' using errcode = '22023'; end if;
  return app_private.begin_unpublish(p_tenant, p_company, null, p_reason);
end;
$$;

-- Só depois de o destino confirmar a remoção.
create function public.complete_unpublish(p_tenant uuid, p_deployment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deployments%rowtype;
begin
  select * into d from public.deployments where tenant_id = p_tenant and id = p_deployment for update;
  if not found then raise exception 'deployment_not_found' using errcode = 'P0002'; end if;
  if d.status = 'retirado' then return; end if;
  if d.status <> 'retirando' then raise exception 'deployment_not_unpublishing' using errcode = 'P0001'; end if;
  update public.deployments set status = 'retirado', retired_at = now() where id = d.id;
  update public.releases set status = 'withdrawn' where tenant_id = p_tenant and id = d.release_id and status = 'published';
  perform app_private.audit(p_tenant, coalesce(d.retired_by::text, 'sistema'), 'deployment.unpublish', 'ok',
    jsonb_build_object('deployment_id', d.id, 'release_id', d.release_id, 'simulated', d.simulated, 'reason', d.retired_reason));
end;
$$;

revoke all on function app_private.begin_unpublish(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.begin_unpublish(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.begin_unpublish_by_system(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_unpublish_by_system(uuid, uuid, text) to service_role;
revoke all on function public.complete_unpublish(uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_unpublish(uuid, uuid, uuid) to service_role;
grant execute on function public.complete_unpublish(uuid, uuid) to service_role;

-- Exclusão de conta (ADR 0027): site em retirada ainda conta como no ar. Mesma função de 20261118000039,
-- com 'retirando' na lista.
create or replace function public.request_account_erasure(p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ws uuid[] := '{}'; v record;
begin
  if p_user is null then raise exception 'forbidden' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('erasure:' || p_user::text));
  select workspace_ids into v_ws from app_private.account_erasures where user_id = p_user;
  if found then return jsonb_build_object('replayed', true, 'workspaces', cardinality(v_ws)); end if;
  v_ws := '{}';

  if exists (select 1 from app_private.platform_operators where user_id = p_user) then
    raise exception 'erasure_operator' using errcode = '42501';
  end if;
  for v in select m.tenant_id from public.memberships m where m.user_id = p_user order by m.tenant_id loop
    perform 1 from public.workspaces where id = v.tenant_id for update;
    if exists (select 1 from public.memberships o where o.tenant_id = v.tenant_id and o.user_id <> p_user) then
      raise exception 'erasure_shared_workspace' using errcode = '55006';
    end if;
    v_ws := v_ws || v.tenant_id;
  end loop;
  if exists (select 1 from public.deployments d where d.tenant_id = any (v_ws) and not d.simulated
             and d.status in ('publicando', 'publicado', 'desconhecido', 'retirando')) then
    raise exception 'erasure_published_site' using errcode = '55006';
  end if;

  insert into app_private.account_erasures (user_id, workspace_ids) values (p_user, v_ws);
  insert into public.kill_switches (scope, tenant_id, reason) select 'tenant', w, 'exclusao_de_conta' from unnest(v_ws) w;
  update public.x_campaigns set status = 'encerrada', next_run_at = null, ended_at = now(), ended_by = p_user
   where tenant_id = any (v_ws) and status = 'ativa';
  -- Acesso cortado na hora: sem membership, nenhuma leitura ou ação passa (RLS e resolveCompany).
  delete from public.memberships where user_id = p_user;
  perform app_private.audit(w, p_user::text, 'account.erasure_request', 'ok', '{}'::jsonb) from unnest(v_ws) w;
  if cardinality(v_ws) = 0 then perform app_private.audit(null, p_user::text, 'account.erasure_request', 'ok', '{}'::jsonb); end if;
  return jsonb_build_object('replayed', false, 'workspaces', cardinality(v_ws));
end;
$$;
