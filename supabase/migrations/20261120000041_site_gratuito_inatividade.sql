-- Site gratuito sem uso (fundador, 20/11/2026). Quem tem site no ar no plano gratuito e passa 6 dias sem usar o
-- Adremai recebe um e-mail avisando que o site sai do ar em 3 dias. Se não voltar nesse prazo, o site é tirado
-- do ar (retirada pelo sistema, migração 040). Voltar a usar cancela o aviso; o site retirado pode ser reativado.
--
-- "Usar" = abrir o Adremai conectado (proxy, no máximo uma gravação a cada 5 minutos). Guardamos só a data do
-- último uso, sem IP nem página: é outro dado e outra finalidade que os registros de acesso (R17), que não são
-- usados aqui. Só sites publicados de verdade entram (prévia e publicação simulada não), e só com aviso
-- realmente aceito pelo provedor de e-mail: sem e-mail entregue ao provedor, nada é desativado.

create table app_private.user_activity (
  -- Sem FK: a exclusão da conta apaga por gatilho (abaixo), depois do expurgo.
  user_id uuid primary key,
  last_seen_at timestamptz not null
);
alter table app_private.user_activity enable row level security;
revoke all on app_private.user_activity from public, anon, authenticated;

create table app_private.inactivity_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  status text not null default 'enviando' check (status in ('enviando', 'enviado', 'cancelado', 'falhou', 'desativado')),
  -- Empresas avisadas: [{tenant_id, company_id, name}], para desativar exatamente o que foi avisado.
  companies jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  deactivate_after timestamptz,
  closed_at timestamptz,
  simulated boolean,
  provider_id text,
  error text
);
create unique index inactivity_notices_open on app_private.inactivity_notices (user_id) where status in ('enviando', 'enviado');
alter table app_private.inactivity_notices enable row level security;
revoke all on app_private.inactivity_notices from public, anon, authenticated;

-- Plano pago ainda não existe (marco D): todos são gratuitos. O marco D substitui esta função.
create function app_private.has_paid_plan(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select false;
$$;

-- Último uso. Grava no máximo a cada 5 minutos, exceto quando há aviso enviado depois do último uso
-- (aí grava na hora e cancela o aviso: a pessoa voltou).
create function public.touch_user_activity(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  -- Conta em exclusão: o token pode valer por mais alguns minutos, mas nada novo é guardado.
  if exists (select 1 from app_private.account_erasures where user_id = p_user) then return; end if;
  insert into app_private.user_activity as a (user_id, last_seen_at) values (p_user, now())
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at
  where a.last_seen_at < now() - interval '5 minutes'
     or exists (select 1 from app_private.inactivity_notices n where n.user_id = p_user and n.status = 'enviado' and n.sent_at >= a.last_seen_at);
  update app_private.inactivity_notices set status = 'cancelado', closed_at = now()
   where user_id = p_user and status = 'enviado';
end;
$$;

-- Último uso conhecido: a atividade registrada, o último login ou a criação da conta (o que for mais recente).
create function app_private.last_seen(p_user uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest((select last_seen_at from app_private.user_activity where user_id = p_user), u.last_sign_in_at, u.created_at)
  from auth.users u where u.id = p_user;
$$;

-- Empresas do usuário com site gratuito no ar. Só workspaces em que ele é o único membro (ainda não há
-- convites; com convites, a regra precisa considerar o uso de todos).
create function app_private.free_live_sites(p_user uuid, p_include_simulated boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', c.tenant_id, 'company_id', c.id, 'name', c.working_name) order by c.created_at), '[]'::jsonb)
  from public.companies c
  join public.memberships m on m.tenant_id = c.tenant_id and m.user_id = p_user and m.role = 'owner'
  where not app_private.has_paid_plan(p_user)
    and not exists (select 1 from public.memberships o where o.tenant_id = c.tenant_id and o.user_id <> p_user)
    and exists (select 1 from public.deployments d where d.tenant_id = c.tenant_id and d.company_id = c.id
                and d.status = 'publicado' and (p_include_simulated or not d.simulated));
$$;

-- Quem deve receber o aviso agora. p_include_simulated só para testes e desenvolvimento.
create function public.inactivity_notices_due(p_idle interval, p_limit int, p_include_simulated boolean default false)
returns table (user_id uuid, email text, companies jsonb) language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text, app_private.free_live_sites(u.id, p_include_simulated)
  from auth.users u
  where u.email is not null
    and exists (select 1 from public.memberships m where m.user_id = u.id and m.role = 'owner')
    and not exists (select 1 from app_private.account_erasures e where e.user_id = u.id)
    -- Aviso 'enviando' (sem resposta do provedor) volta aqui: begin_inactivity_notice devolve o mesmo id e a mesma chave.
    and not exists (select 1 from app_private.inactivity_notices n where n.user_id = u.id and n.status = 'enviado')
    and app_private.last_seen(u.id) < now() - p_idle
    and jsonb_array_length(app_private.free_live_sites(u.id, p_include_simulated)) > 0
  order by u.id
  limit greatest(least(p_limit, 500), 0);
$$;

-- Abre o aviso antes do envio (chave de idempotência = id). Aviso preso em 'enviando' (queda entre o envio e o
-- registro) é devolvido para nova tentativa com a mesma chave: o provedor não envia duas vezes.
create function public.begin_inactivity_notice(p_user uuid, p_companies jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from app_private.inactivity_notices where user_id = p_user and status = 'enviando' for update;
  if found then return v_id; end if;
  if exists (select 1 from app_private.inactivity_notices where user_id = p_user and status = 'enviado') then return null; end if;
  if jsonb_typeof(p_companies) <> 'array' or jsonb_array_length(p_companies) = 0 then raise exception 'invalid_companies' using errcode = '22023'; end if;
  insert into app_private.inactivity_notices (user_id, companies) values (p_user, p_companies) returning id into v_id;
  return v_id;
end;
$$;

-- Resultado do envio. Só e-mail aceito pelo provedor real abre o prazo de 3 dias; simulado só nos testes
-- (p_allow_simulated), para nunca desativar um site por um aviso que ninguém recebeu.
create function public.finish_inactivity_notice(p_notice uuid, p_ok boolean, p_simulated boolean, p_provider_id text, p_error text, p_grace interval)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_ok then
    update app_private.inactivity_notices set status = 'enviado', sent_at = now(), deactivate_after = now() + p_grace,
      simulated = p_simulated, provider_id = left(p_provider_id, 200), error = null
     where id = p_notice and status = 'enviando';
  else
    update app_private.inactivity_notices set status = 'falhou', closed_at = now(), simulated = p_simulated, error = left(p_error, 500)
     where id = p_notice and status = 'enviando';
  end if;
end;
$$;

-- Avisos vencidos sem volta: a pessoa não usou o Adremai depois do envio.
create function public.inactivity_deactivations_due(p_limit int, p_allow_simulated boolean default false)
returns table (notice_id uuid, user_id uuid, companies jsonb) language sql stable security definer set search_path = '' as $$
  select n.id, n.user_id, n.companies
  from app_private.inactivity_notices n
  where n.status = 'enviado' and n.deactivate_after <= now()
    and (p_allow_simulated or not n.simulated)
    and not app_private.has_paid_plan(n.user_id)
    and app_private.last_seen(n.user_id) <= n.sent_at
  order by n.deactivate_after
  limit greatest(least(p_limit, 200), 0);
$$;

create function public.finish_inactivity_deactivation(p_notice uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update app_private.inactivity_notices set status = 'desativado', closed_at = now() where id = p_notice and status = 'enviado';
end;
$$;

-- Exclusão de conta (ADR 0027): depois do expurgo do banco, some também o último uso e os avisos.
create function app_private.forget_inactivity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from app_private.user_activity where user_id = new.user_id;
  delete from app_private.inactivity_notices where user_id = new.user_id;
  return new;
end;
$$;
create trigger account_erasures_forget_inactivity after update of db_purged_at on app_private.account_erasures
  for each row when (new.db_purged_at is not null and old.db_purged_at is null) execute function app_private.forget_inactivity();

revoke all on function app_private.has_paid_plan(uuid) from public, anon, authenticated;
revoke all on function app_private.last_seen(uuid) from public, anon, authenticated;
revoke all on function app_private.free_live_sites(uuid, boolean) from public, anon, authenticated;
revoke all on function app_private.forget_inactivity() from public, anon, authenticated;
revoke all on function public.touch_user_activity(uuid) from public, anon, authenticated;
revoke all on function public.inactivity_notices_due(interval, int, boolean) from public, anon, authenticated;
revoke all on function public.begin_inactivity_notice(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.finish_inactivity_notice(uuid, boolean, boolean, text, text, interval) from public, anon, authenticated;
revoke all on function public.inactivity_deactivations_due(int, boolean) from public, anon, authenticated;
revoke all on function public.finish_inactivity_deactivation(uuid) from public, anon, authenticated;
grant execute on function public.touch_user_activity(uuid) to service_role;
grant execute on function public.inactivity_notices_due(interval, int, boolean) to service_role;
grant execute on function public.begin_inactivity_notice(uuid, jsonb) to service_role;
grant execute on function public.finish_inactivity_notice(uuid, boolean, boolean, text, text, interval) to service_role;
grant execute on function public.inactivity_deactivations_due(int, boolean) to service_role;
grant execute on function public.finish_inactivity_deactivation(uuid) to service_role;
