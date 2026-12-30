-- R16 e R17 (fundador, 18/11/2026; ADR 0027).
--
-- R17, registros de acesso a aplicações (Marco Civil, Lei 12.965/2014, art. 5º VIII e art. 15; Decreto 8.771/2016,
-- art. 13 e art. 15-A, incluído pelo Decreto 12.975/2026): data e hora de uso, IP e, quando houver, a porta lógica de
-- origem. Só de quem está logado (decisão do fundador: minimização). Guardados sob sigilo por 6 meses e depois
-- apagados; a exclusão da conta NÃO apaga estes registros (guarda obrigatória, Marco Civil art. 7º X; LGPD art. 16 I).
--
-- R16, exclusão de conta (LGPD art. 15, 16 e 18 VI; Marco Civil art. 7º X; Política de Privacidade: até 30 dias).
-- Imediata (decisão do fundador): o pedido tira o acesso na hora (memberships), liga a parada da conta e encerra as
-- campanhas do X; o expurgo apaga o workspace inteiro em cascata assim que nenhuma execução estiver em andamento.
-- Ficam, sem dado pessoal além do identificador: lançamentos de custo (usage_ledger) e reservas (registro financeiro),
-- auditoria (só ids) e aceites dos termos (prova de contratação, LGPD art. 16 I e art. 7º VI).

-- ---------------------------------------------------------------------------
-- R17: registros de acesso
-- ---------------------------------------------------------------------------

create table app_private.access_logs (
  id bigint generated always as identity primary key,
  -- Sem FK: a exclusão da conta não pode levar os registros de guarda obrigatória.
  user_id uuid not null,
  ip inet not null,
  port int check (port between 1 and 65535),
  -- Granularidade de minuto: "data e hora de uso" sem um registro por requisição.
  minute timestamptz not null,
  first_at timestamptz not null default now(),
  unique nulls not distinct (user_id, ip, port, minute)
);
create index access_logs_minute_idx on app_private.access_logs (minute);
alter table app_private.access_logs enable row level security;
revoke all on app_private.access_logs from public, anon, authenticated;

create function public.record_access(p_user uuid, p_ip text, p_port int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_ip is null then return; end if;
  if p_port is not null and (p_port < 1 or p_port > 65535) then p_port := null; end if;
  insert into app_private.access_logs (user_id, ip, port, minute)
  values (p_user, p_ip::inet, p_port, date_trunc('minute', now()))
  on conflict do nothing;
exception when invalid_text_representation then
  -- IP malformado vindo do cabeçalho: não grava lixo nem derruba a requisição.
  return;
end;
$$;

-- Guarda de 6 meses: apaga só o que passou de 6 meses e 1 dia (nunca antes do prazo legal).
create function public.purge_access_logs()
returns int language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  delete from app_private.access_logs where minute < now() - interval '6 months 1 day';
  get diagnostics v = row_count;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- R16: exclusão de conta
-- ---------------------------------------------------------------------------

create table app_private.account_erasures (
  -- Só o identificador: prova de que o pedido foi atendido, sem e-mail nem nome.
  user_id uuid primary key,
  workspace_ids uuid[] not null,
  requested_at timestamptz not null default now(),
  db_purged_at timestamptz,
  auth_deleted_at timestamptz,
  tweets_done_at timestamptz,
  completed_at timestamptz,
  attempts int not null default 0,
  last_error text check (char_length(last_error) <= 300)
);
alter table app_private.account_erasures enable row level security;
revoke all on app_private.account_erasures from public, anon, authenticated;

-- Aceites ficam como prova de contratação: sem FK, apagar o usuário não os leva (e o append-only seguraria a cascata).
alter table public.legal_acceptances drop constraint legal_acceptances_user_id_fkey;

-- Reservas são registro financeiro e ficam; a execução apagada deixa a referência vazia.
alter table public.reservations alter column run_id drop not null;

-- FKs "sem ação" entre tabelas do public passam a ser adiáveis (continuam conferidas na hora por padrão). Só o expurgo
-- adia para o fim da transação: a cascata do workspace apaga as tabelas em ordem arbitrária. Uma FK nova sem ação
-- precisa nascer `deferrable` (o teste de exclusão com conta populada falha se esquecer).
do $$
declare c record;
begin
  for c in select con.conname, con.conrelid::regclass as tbl from pg_constraint con
            where con.contype = 'f' and con.confdeltype = 'a' and not con.condeferrable
              and con.connamespace = 'public'::regnamespace
              and con.confrelid::regclass::text not like 'auth.%' loop
    execute format('alter table %s alter constraint %I deferrable initially immediate', c.tbl, c.conname);
  end loop;
end;
$$;

-- Append-only, com uma única exceção: DELETE em cascata (nunca direto) durante o expurgo de uma conta excluída.
-- pg_trigger_depth() > 1 exige que a remoção venha de outra remoção (workspace → empresa → conversa → mensagens).
-- Lançamentos de custo, auditoria e aceites continuam intocáveis.
create or replace function app_private.forbid_mutation() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and tg_table_name in ('messages', 'build_files', 'run_events')
     and current_setting('adremai.erasure', true) = 'on' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'append_only: % não permite %', tg_table_name, tg_op
    using errcode = 'P0001';
end;
$$;

create function public.is_account_erased(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app_private.account_erasures where user_id = p_user);
$$;

-- Pedido de exclusão. Idempotente. Recusa (falha fechada) o que ainda não tem caminho seguro:
-- operador da plataforma, workspace compartilhado com outra pessoa e site publicado de verdade (despublicar é do marco C).
create function public.request_account_erasure(p_user uuid)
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
             and d.status in ('publicando', 'publicado', 'desconhecido')) then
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

-- Expurgo do banco. 'aguardando' enquanto houver execução com lease válido (a parada impede que comece outra).
create function public.purge_erased_account(p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare e app_private.account_erasures%rowtype; r record;
begin
  select * into e from app_private.account_erasures where user_id = p_user for update;
  if not found then raise exception 'erasure_not_found' using errcode = 'P0002'; end if;
  if e.db_purged_at is not null then return 'ok'; end if;
  update app_private.account_erasures set attempts = attempts + 1 where user_id = p_user;
  if exists (select 1 from public.runs where tenant_id = any (e.workspace_ids) and state = 'running' and lease_expires_at > now()) then
    return 'aguardando';
  end if;

  -- Reservas abertas: liquidadas pelo máximo (o consumo pode ter acontecido), para a conta da plataforma fechar.
  for r in select tenant_id, id, amount_micros from public.reservations
            where tenant_id = any (e.workspace_ids) and status in ('held', 'effect_unknown') loop
    perform public.settle_reservation(r.tenant_id, r.id, r.amount_micros, jsonb_build_object('motivo', 'exclusao_de_conta'));
  end loop;
  update public.reservations set run_id = null where tenant_id = any (e.workspace_ids) and run_id is not null;
  delete from public.reservation_lines l using public.budget_accounts a
   where l.account_id = a.id and a.tenant_id = any (e.workspace_ids);

  -- Tweets da conta: o texto sai daqui agora; o post no X é apagado pelo worker (marca apagar_no_x).
  update app_private.social_posts
     set text = null, text_skeleton = null,
         data = jsonb_build_object('tenant_id', data -> 'tenant_id', 'apagar_no_x', true)
   where automation = 'tweets_negocios' and data ->> 'tenant_id' = any (e.workspace_ids::text[]);

  perform set_config('adremai.erasure', 'on', true);
  -- FKs sem ação entre tabelas da conta são conferidas no fim da transação (a cascata apaga em ordem arbitrária).
  set constraints all deferred;
  delete from public.workspaces where id = any (e.workspace_ids);
  perform set_config('adremai.erasure', 'off', true);

  update app_private.account_erasures set db_purged_at = now(), last_error = null where user_id = p_user;
  perform app_private.audit(null, 'sistema', 'account.erasure_purge', 'ok',
    jsonb_build_object('user_id', p_user, 'workspaces', cardinality(e.workspace_ids)));
  return 'ok';
end;
$$;

-- Tweets ainda no X de contas excluídas (o worker apaga e marca).
create function public.erasure_pending_tweets(p_user uuid)
returns table (post_id uuid, x_post_id text) language sql stable security definer set search_path = '' as $$
  select p.id, p.x_post_id from app_private.social_posts p, app_private.account_erasures e
   where e.user_id = p_user and p.automation = 'tweets_negocios' and p.status = 'publicado' and p.x_post_id is not null
     and p.data ->> 'tenant_id' = any (e.workspace_ids::text[]) and not (p.data ? 'apagado_no_x_em')
   order by p.published_at;
$$;

create function public.mark_erasure_tweet_deleted(p_post uuid)
returns void language sql security definer set search_path = '' as $$
  update app_private.social_posts
     set text = null, text_skeleton = null,
         data = jsonb_build_object('tenant_id', data -> 'tenant_id', 'apagar_no_x', true, 'apagado_no_x_em', now())
   where id = p_post and automation = 'tweets_negocios';
$$;

-- Fecha uma etapa ('auth' ou 'tweets'); conclui quando banco, login e X estiverem feitos.
-- 'tweets' só fecha sem tweet publicado pendente e sem envio em voo ou de efeito desconhecido da conta.
create function public.mark_erasure_step(p_user uuid, p_step text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e app_private.account_erasures%rowtype;
begin
  select * into e from app_private.account_erasures where user_id = p_user for update;
  if not found then raise exception 'erasure_not_found' using errcode = 'P0002'; end if;
  if p_step = 'auth' then
    if e.db_purged_at is null then raise exception 'erasure_db_first' using errcode = '55006'; end if;
    update app_private.account_erasures set auth_deleted_at = coalesce(auth_deleted_at, now()) where user_id = p_user;
  elsif p_step = 'tweets' then
    if exists (select 1 from public.erasure_pending_tweets(p_user))
       or exists (select 1 from app_private.social_posts p where p.automation = 'tweets_negocios'
                   and p.status in ('enviando', 'efeito_desconhecido') and p.data ->> 'tenant_id' = any (e.workspace_ids::text[])) then
      raise exception 'erasure_tweets_pending' using errcode = '55006';
    end if;
    update app_private.account_erasures set tweets_done_at = coalesce(tweets_done_at, now()) where user_id = p_user;
  else
    raise exception 'invalid_step' using errcode = '22023';
  end if;
  update app_private.account_erasures set completed_at = now()
   where user_id = p_user and completed_at is null and db_purged_at is not null and auth_deleted_at is not null and tweets_done_at is not null;
  select * into e from app_private.account_erasures where user_id = p_user;
  return jsonb_build_object('completed', e.completed_at is not null);
end;
$$;

create function public.mark_erasure_error(p_user uuid, p_error text)
returns void language sql security definer set search_path = '' as $$
  update app_private.account_erasures set last_error = left(p_error, 300) where user_id = p_user;
$$;

-- Pedidos em aberto, para o worker (o mais antigo primeiro; o prazo prometido é de 30 dias).
create function public.pending_account_erasures()
returns table (user_id uuid, requested_at timestamptz, db_purged_at timestamptz, auth_deleted_at timestamptz,
  tweets_done_at timestamptz, attempts int) language sql stable security definer set search_path = '' as $$
  select user_id, requested_at, db_purged_at, auth_deleted_at, tweets_done_at, attempts
    from app_private.account_erasures where completed_at is null order by requested_at limit 50;
$$;

revoke all on function public.record_access(uuid, text, int) from public, anon, authenticated;
revoke all on function public.purge_access_logs() from public, anon, authenticated;
revoke all on function public.is_account_erased(uuid) from public, anon, authenticated;
revoke all on function public.request_account_erasure(uuid) from public, anon, authenticated;
revoke all on function public.purge_erased_account(uuid) from public, anon, authenticated;
revoke all on function public.erasure_pending_tweets(uuid) from public, anon, authenticated;
revoke all on function public.mark_erasure_tweet_deleted(uuid) from public, anon, authenticated;
revoke all on function public.mark_erasure_step(uuid, text) from public, anon, authenticated;
revoke all on function public.mark_erasure_error(uuid, text) from public, anon, authenticated;
revoke all on function public.pending_account_erasures() from public, anon, authenticated;
grant execute on function public.record_access(uuid, text, int) to service_role;
grant execute on function public.purge_access_logs() to service_role;
grant execute on function public.is_account_erased(uuid) to service_role;
grant execute on function public.request_account_erasure(uuid) to service_role;
grant execute on function public.purge_erased_account(uuid) to service_role;
grant execute on function public.erasure_pending_tweets(uuid) to service_role;
grant execute on function public.mark_erasure_tweet_deleted(uuid) to service_role;
grant execute on function public.mark_erasure_step(uuid, text) to service_role;
grant execute on function public.mark_erasure_error(uuid, text) to service_role;
grant execute on function public.pending_account_erasures() to service_role;
