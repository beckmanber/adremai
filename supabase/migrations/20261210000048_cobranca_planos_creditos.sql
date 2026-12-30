-- Marco D: planos, assinatura e créditos (definição comercial do fundador, 10/12/2026; ADR 0039).
--
-- O cliente vê só plano e créditos. Créditos pagam o trabalho (tweet, tarefa, rotina que chama modelo); o custo real
-- por crédito é interno (área de operação). Provedor de pagamento ainda não escolhido: o servidor fala com ele por um
-- adaptador e só registra aqui o que CONFERIU no provedor (webhook com assinatura verificada + reconciliação).
--
-- Regras que não podem falhar abertas ficam aqui:
--   - limite de empresas ativas por plano (sem plano: 1);
--   - reserva atômica de créditos antes da ação, liquidação depois, estorno em falha (idempotente pela chave);
--   - créditos do plano renovam por mês e não acumulam; avulsos valem 12 meses e são gastos depois dos do plano;
--   - livro-razão append-only;
--   - pagamento só vira acesso com valor conferido; evento do provedor processado uma vez só.
-- Empresas fictícias (data_class 'sintetica', só do laboratório interno) não consomem créditos.

-- ---------------------------------------------------------------------------------------------------------------
-- Catálogo (versionado; preço em centavos de real)
-- ---------------------------------------------------------------------------------------------------------------

create table public.billing_plans (
  id text primary key check (id in ('essencial', 'pro', 'max')),
  name text not null,
  rank smallint not null unique,
  monthly_price_cents int not null check (monthly_price_cents > 0),
  annual_price_cents int not null check (annual_price_cents > 0),
  max_active_companies int not null check (max_active_companies between 1 and 100),
  monthly_credits int not null check (monthly_credits between 1 and 100000),
  custom_domain boolean not null,
  queue_priority smallint not null,
  version text not null
);
alter table public.billing_plans enable row level security;
revoke all on public.billing_plans from public, anon, authenticated;
grant select on public.billing_plans to authenticated;
create policy billing_plans_read on public.billing_plans for select to authenticated using (true);

insert into public.billing_plans (id, name, rank, monthly_price_cents, annual_price_cents, max_active_companies, monthly_credits, custom_domain, queue_priority, version) values
  ('essencial', 'Essencial', 1,  9700,  93120,  1,  40, false, 0, '2026-12-10'),
  ('pro',       'Pro',       2, 29700, 285120,  3, 150, true,  1, '2026-12-10'),
  ('max',       'Max',       3, 89700, 861120, 10, 500, true,  2, '2026-12-10');

create table public.credit_packs (
  id text primary key check (id in ('p25', 'p100', 'p300')),
  credits int not null check (credits > 0),
  price_cents int not null check (price_cents > 0),
  validity_months int not null default 12 check (validity_months between 1 and 24),
  version text not null
);
alter table public.credit_packs enable row level security;
revoke all on public.credit_packs from public, anon, authenticated;
grant select on public.credit_packs to authenticated;
create policy credit_packs_read on public.credit_packs for select to authenticated using (true);

insert into public.credit_packs (id, credits, price_cents, version) values
  ('p25', 25, 5900, '2026-12-10'), ('p100', 100, 19700, '2026-12-10'), ('p300', 300, 49700, '2026-12-10');

-- Conversão interna crédito → custo real (só operação). Alvo: custo real de um crédito ≤ 30% do preço por crédito.
create table app_private.credit_tariffs (
  version text primary key,
  brl_per_usd numeric(8, 4) not null check (brl_per_usd > 0),
  target_cost_ratio numeric(4, 3) not null check (target_cost_ratio > 0 and target_cost_ratio < 1),
  valid_from timestamptz not null default now(),
  note text
);
alter table app_private.credit_tariffs enable row level security;
revoke all on app_private.credit_tariffs from public, anon, authenticated;
-- Câmbio de referência a conferir pelo operador antes de qualquer decisão de preço (não é cotação oficial).
insert into app_private.credit_tariffs (version, brl_per_usd, target_cost_ratio, note)
values ('2026-12-10', 5.5000, 0.300, 'câmbio de referência provisório; conferir antes de usar em decisão de preço');

-- ---------------------------------------------------------------------------------------------------------------
-- Pedidos, assinatura, lotes, reservas e livro-razão
-- ---------------------------------------------------------------------------------------------------------------

create table public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('assinatura', 'pacote', 'troca')),
  plan_id text references public.billing_plans (id),
  billing_interval text check (billing_interval in ('mensal', 'anual')),
  pack_id text references public.credit_packs (id),
  prev_plan_id text references public.billing_plans (id),
  prev_interval text check (prev_interval in ('mensal', 'anual')),
  amount_cents int not null check (amount_cents > 0),
  status text not null default 'aberta' check (status in ('aberta', 'paga', 'falhou', 'expirada', 'reembolso_pedido', 'reembolsada')),
  provider text not null,
  provider_ref text,
  provider_subscription_id text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 day',
  paid_at timestamptz,
  refund_reason text check (refund_reason in ('arrependimento', 'duplicado', 'operador')),
  refund_requested_at timestamptz,
  refunded_at timestamptz,
  check ((kind = 'pacote') = (pack_id is not null)),
  check ((kind = 'pacote') or (plan_id is not null and billing_interval is not null))
);
create index billing_orders_tenant on public.billing_orders (tenant_id, created_at desc);
create unique index billing_orders_provider_ref on public.billing_orders (provider, provider_ref) where provider_ref is not null;
alter table public.billing_orders enable row level security;
revoke all on public.billing_orders from public, anon, authenticated;
grant select on public.billing_orders to authenticated;
create policy billing_orders_read on public.billing_orders for select to authenticated using ((select app_private.is_member(tenant_id)));

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  plan_id text not null references public.billing_plans (id),
  billing_interval text not null check (billing_interval in ('mensal', 'anual')),
  status text not null check (status in ('ativa', 'em_atraso', 'encerrada')),
  cancel_at_period_end boolean not null default false,
  current_period_start timestamptz not null,
  current_period_end timestamptz not null check (current_period_end > current_period_start),
  -- Início das janelas mensais de créditos (o anual também recebe créditos por mês).
  credit_anchor timestamptz not null,
  pending_plan_id text references public.billing_plans (id),
  pending_interval text check (pending_interval in ('mensal', 'anual')),
  -- Empresas que ficam ativas quando a troca ou o cancelamento valer (escolha do titular; nada é apagado).
  pending_keep uuid[],
  first_order_id uuid references public.billing_orders (id),
  first_paid_at timestamptz not null,
  provider text not null,
  provider_subscription_id text,
  -- Ação pendente no provedor (o pedido do titular vale aqui na hora; o provedor é sincronizado e reconciliado).
  provider_sync text check (provider_sync in ('cancelar', 'retomar', 'trocar')),
  past_due_since timestamptz,
  ended_at timestamptz,
  ended_reason text check (ended_reason in ('cancelamento', 'arrependimento', 'falta_de_pagamento', 'exclusao_de_conta')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'encerrada') = (ended_at is not null))
);
create unique index subscriptions_one_live on public.subscriptions (tenant_id) where status <> 'encerrada';
create unique index subscriptions_provider_ref on public.subscriptions (provider, provider_subscription_id) where provider_subscription_id is not null;
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.subscriptions to authenticated;
create policy subscriptions_read on public.subscriptions for select to authenticated using ((select app_private.is_member(tenant_id)));

create table public.credit_lots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  source text not null check (source in ('plano', 'pacote', 'concessao')),
  amount int not null check (amount between 0 and 1000000),
  used int not null default 0 check (used >= 0 and used <= amount),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  order_id uuid references public.billing_orders (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((source = 'plano') = (subscription_id is not null)),
  check ((source = 'pacote') = (order_id is not null))
);
create unique index credit_lots_plan_window on public.credit_lots (subscription_id, starts_at) where source = 'plano';
create index credit_lots_tenant on public.credit_lots (tenant_id, expires_at);
alter table public.credit_lots enable row level security;
revoke all on public.credit_lots from public, anon, authenticated;
grant select on public.credit_lots to authenticated;
create policy credit_lots_read on public.credit_lots for select to authenticated using ((select app_private.is_member(tenant_id)));

create table public.credit_holds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid references public.companies (id) on delete cascade,
  action text not null check (action in ('tweet', 'tarefa', 'rotina')),
  amount int not null check (amount between 1 and 100),
  key text not null check (char_length(key) between 1 and 300),
  status text not null default 'reservada' check (status in ('reservada', 'liquidada', 'estornada')),
  allocations jsonb not null,
  ref text,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (tenant_id, key)
);
create index credit_holds_open on public.credit_holds (tenant_id) where status = 'reservada';
alter table public.credit_holds enable row level security;
revoke all on public.credit_holds from public, anon, authenticated;
grant select on public.credit_holds to authenticated;
create policy credit_holds_read on public.credit_holds for select to authenticated using ((select app_private.is_member(tenant_id)));

create table public.credit_ledger (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('credito', 'reserva', 'liquidacao', 'estorno', 'expiracao', 'remocao')),
  delta int not null,
  lot_id uuid,
  hold_id uuid,
  company_id uuid,
  action text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index credit_ledger_tenant on public.credit_ledger (tenant_id, created_at desc);
alter table public.credit_ledger enable row level security;
revoke all on public.credit_ledger from public, anon, authenticated;
grant select on public.credit_ledger to authenticated;
create policy credit_ledger_read on public.credit_ledger for select to authenticated using ((select app_private.is_member(tenant_id)));

-- Append-only, com a mesma exceção dos demais: remoção em cascata durante o expurgo de conta excluída.
create or replace function app_private.forbid_mutation() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and tg_table_name in ('messages', 'build_files', 'run_events', 'credit_ledger')
     and current_setting('adremai.erasure', true) = 'on' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'append_only: % não permite %', tg_table_name, tg_op
    using errcode = 'P0001';
end;
$$;
create trigger credit_ledger_append_only before update or delete on public.credit_ledger
  for each row execute function app_private.forbid_mutation();

-- Eventos do provedor: cada id é processado uma vez (webhook repetido vira "já processado").
create table app_private.billing_events (
  provider text not null,
  event_id text not null check (char_length(event_id) between 1 and 200),
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text,
  primary key (provider, event_id)
);
alter table app_private.billing_events enable row level security;
revoke all on app_private.billing_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Leitura interna
-- ---------------------------------------------------------------------------------------------------------------

create function app_private.live_subscription(p_tenant uuid)
returns public.subscriptions language sql stable security definer set search_path = '' as $$
  select * from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' limit 1;
$$;

-- Plano que vale agora (null = sem plano). Em atraso vale por 14 dias depois do fim do período (o site não sai do ar
-- de imediato; o trabalho autônomo pausa à parte).
create function app_private.tenant_plan(p_tenant uuid)
returns text language sql stable security definer set search_path = '' as $$
  select s.plan_id from public.subscriptions s
   where s.tenant_id = p_tenant and (
     (s.status = 'ativa' and now() < s.current_period_end)
     or (s.status = 'em_atraso' and now() < s.current_period_end + interval '14 days'));
$$;

-- Plano pago (ADR 0029 previa a troca no marco D): qualquer workspace do qual a pessoa é titular com plano vigente.
create or replace function app_private.has_paid_plan(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = p_user and m.role = 'owner'
                 and app_private.tenant_plan(m.tenant_id) is not null);
$$;

-- Domínio próprio é dos planos que o incluem (Pro e Max), não de todo plano pago.
create function app_private.plan_allows_custom_domain(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.billing_plans p on p.id = app_private.tenant_plan(m.tenant_id)
                 where m.user_id = p_user and m.role = 'owner' and p.custom_domain);
$$;

-- As funções de domínio passam a conferir o direito ao domínio próprio (e não só "tem plano").
do $$
declare f text; def text; fixed text;
begin
  foreach f in array array['public.site_domain_state(uuid,uuid,uuid)', 'public.begin_site_domain(uuid,uuid,uuid,text,text,text,integer,text[])',
                           'public.record_site_domain_check(uuid,uuid,uuid,uuid,boolean,boolean,boolean,jsonb,text)'] loop
    def := pg_get_functiondef(f::regprocedure);
    fixed := replace(def, 'app_private.has_paid_plan(', 'app_private.plan_allows_custom_domain(');
    if fixed = def then raise exception 'migração 048: % não usa has_paid_plan', f; end if;
    execute fixed;
  end loop;
end;
$$;

create function app_private.company_limit(p_tenant uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce((select p.max_active_companies from public.billing_plans p where p.id = app_private.tenant_plan(p_tenant)), 1);
$$;

create function app_private.active_companies(p_tenant uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.companies where tenant_id = p_tenant and archived_at is null and data_class = 'real';
$$;

create function app_private.ledger(p_tenant uuid, p_kind text, p_delta int, p_lot uuid, p_hold uuid, p_company uuid, p_action text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.credit_ledger (tenant_id, kind, delta, lot_id, hold_id, company_id, action, detail)
  values (p_tenant, p_kind, p_delta, p_lot, p_hold, p_company, p_action, coalesce(p_detail, '{}'::jsonb));
$$;

-- Janela mensal de créditos que contém p_at, a partir da âncora.
create function app_private.credit_window(p_anchor timestamptz, p_at timestamptz, out w_start timestamptz, out w_end timestamptz)
language plpgsql stable set search_path = '' as $$
declare n int;
begin
  n := greatest(0, (extract(year from age(p_at, p_anchor)) * 12 + extract(month from age(p_at, p_anchor)))::int);
  w_start := p_anchor + make_interval(months => n);
  if w_start > p_at and n > 0 then n := n - 1; w_start := p_anchor + make_interval(months => n); end if;
  w_end := p_anchor + make_interval(months => n + 1);
end;
$$;

-- Créditos do plano no mês corrente, criados na primeira leitura ou uso do mês (sem rotina agendada).
-- Só assinatura em dia; em atraso, o mês novo não recebe créditos.
create function app_private.ensure_plan_credits(p_tenant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype; w record; v_credits int; v_lot uuid;
begin
  select * into s from public.subscriptions where tenant_id = p_tenant and status = 'ativa' and now() < current_period_end;
  if not found then return; end if;
  select * into w from app_private.credit_window(s.credit_anchor, now());
  select monthly_credits into v_credits from public.billing_plans where id = s.plan_id;
  insert into public.credit_lots (tenant_id, source, amount, starts_at, expires_at, subscription_id)
  values (p_tenant, 'plano', v_credits, w.w_start, least(w.w_end, s.current_period_end), s.id)
  on conflict (subscription_id, starts_at) where source = 'plano' do nothing returning id into v_lot;
  if v_lot is not null then
    perform app_private.ledger(p_tenant, 'credito', v_credits, v_lot, null, null, null, jsonb_build_object('origem', 'plano', 'plano', s.plan_id));
  end if;
end;
$$;

create function app_private.credit_available(p_tenant uuid)
returns int language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount - used), 0)::int from public.credit_lots
   where tenant_id = p_tenant and starts_at <= now() and expires_at > now();
$$;

-- Assinatura que passou do fim sem renovação confirmada: cancelada → encerra no fim do período; em atraso ou sem
-- notícia do provedor → encerra 14 dias depois (falha fechada: sem pagamento confirmado, sem plano).
create function app_private.settle_lapsed(p_tenant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  select * into s from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' for update;
  if not found then return; end if;
  if s.cancel_at_period_end and now() >= s.current_period_end then
    perform app_private.end_subscription(s.id, 'cancelamento');
  elsif now() >= s.current_period_end + interval '14 days' then
    perform app_private.end_subscription(s.id, 'falta_de_pagamento');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Créditos: reservar, liquidar, estornar
-- ---------------------------------------------------------------------------------------------------------------

-- Reserva antes da ação (o servidor já conferiu quem pede). Serializa pela linha da conta: duas ações simultâneas
-- com saldo para uma só → uma reserva, uma recusa. A mesma chave devolve a mesma reserva (repetição não cobra duas vezes).
-- Autônomo (rotina, tweet recorrente) exige assinatura em dia.
create function public.credit_reserve(p_tenant uuid, p_company uuid, p_action text, p_amount int, p_key text, p_ref text, p_autonomous boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare h public.credit_holds%rowtype; v_class text; v_need int := p_amount; v_take int; l record; v_alloc jsonb := '[]'::jsonb;
begin
  if p_action not in ('tweet', 'tarefa', 'rotina') or p_amount is null or p_amount < 1 or p_amount > 100 or p_key is null then
    raise exception 'credito_invalido' using errcode = '22023';
  end if;
  perform 1 from public.workspaces where id = p_tenant for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app_private.settle_lapsed(p_tenant);
  if p_company is not null then
    select data_class into v_class from public.companies where tenant_id = p_tenant and id = p_company;
    if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
    if v_class <> 'real' then return jsonb_build_object('status', 'isento', 'hold_id', null); end if;
  end if;
  select * into h from public.credit_holds where tenant_id = p_tenant and key = p_key;
  if found then return jsonb_build_object('status', 'repetida', 'hold_id', h.id, 'hold_status', h.status); end if;
  if p_autonomous then
    if exists (select 1 from public.subscriptions where tenant_id = p_tenant and status = 'em_atraso') then
      raise exception 'pagamento_pendente' using errcode = '54000';
    end if;
    if not exists (select 1 from public.subscriptions where tenant_id = p_tenant and status = 'ativa' and now() < current_period_end) then
      raise exception 'plano_necessario' using errcode = '54000';
    end if;
  end if;
  perform app_private.ensure_plan_credits(p_tenant);
  if app_private.credit_available(p_tenant) < p_amount then raise exception 'sem_creditos' using errcode = '54000'; end if;
  -- Primeiro os do plano (não acumulam), depois os que vencem antes.
  for l in select id, amount - used as free from public.credit_lots
            where tenant_id = p_tenant and starts_at <= now() and expires_at > now() and used < amount
            order by (source = 'plano') desc, expires_at, created_at for update loop
    exit when v_need = 0;
    v_take := least(v_need, l.free);
    update public.credit_lots set used = used + v_take where id = l.id;
    v_alloc := v_alloc || jsonb_build_object('lot', l.id, 'n', v_take);
    v_need := v_need - v_take;
  end loop;
  if v_need > 0 then raise exception 'sem_creditos' using errcode = '54000'; end if;
  insert into public.credit_holds (tenant_id, company_id, action, amount, key, allocations, ref)
  values (p_tenant, p_company, p_action, p_amount, p_key, v_alloc, left(p_ref, 300)) returning * into h;
  perform app_private.ledger(p_tenant, 'reserva', -(a ->> 'n')::int, (a ->> 'lot')::uuid, h.id, p_company, p_action, '{}'::jsonb)
    from jsonb_array_elements(v_alloc) a;
  return jsonb_build_object('status', 'reservada', 'hold_id', h.id);
end;
$$;

create function public.credit_settle(p_tenant uuid, p_hold uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare h public.credit_holds%rowtype;
begin
  select * into h from public.credit_holds where tenant_id = p_tenant and id = p_hold for update;
  if not found then raise exception 'credito_reserva_inexistente' using errcode = 'P0002'; end if;
  if h.status <> 'reservada' then return h.status; end if;
  update public.credit_holds set status = 'liquidada', closed_at = now() where id = h.id;
  perform app_private.ledger(p_tenant, 'liquidacao', 0, null, h.id, h.company_id, h.action, jsonb_build_object('creditos', h.amount));
  return 'liquidada';
end;
$$;

-- Estorno: devolve aos lotes de origem (lote vencido nesse meio-tempo não volta a valer: a data de validade manda).
create function public.credit_release(p_tenant uuid, p_hold uuid, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare h public.credit_holds%rowtype; a jsonb;
begin
  select * into h from public.credit_holds where tenant_id = p_tenant and id = p_hold for update;
  if not found then raise exception 'credito_reserva_inexistente' using errcode = 'P0002'; end if;
  if h.status <> 'reservada' then return h.status; end if;
  for a in select * from jsonb_array_elements(h.allocations) loop
    update public.credit_lots set used = greatest(0, used - (a ->> 'n')::int) where id = (a ->> 'lot')::uuid;
    perform app_private.ledger(p_tenant, 'estorno', (a ->> 'n')::int, (a ->> 'lot')::uuid, h.id, h.company_id, h.action,
      jsonb_build_object('motivo', left(coalesce(p_reason, ''), 120)));
  end loop;
  update public.credit_holds set status = 'estornada', closed_at = now() where id = h.id;
  return 'estornada';
end;
$$;

-- Saldo para a tela e para conferir antes de pedir (o servidor lê; a reserva continua sendo a garantia).
create function public.credit_balance(p_tenant uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.settle_lapsed(p_tenant);
  perform app_private.ensure_plan_credits(p_tenant);
  return (select jsonb_build_object(
    'plano', coalesce(sum(amount - used) filter (where source = 'plano'), 0),
    'avulsos', coalesce(sum(amount - used) filter (where source <> 'plano'), 0),
    'total', coalesce(sum(amount - used), 0))
    from public.credit_lots where tenant_id = p_tenant and starts_at <= now() and expires_at > now());
end;
$$;

-- Concessão auditada (piloto, suporte, contas de teste): só operador da plataforma.
create function public.credit_grant(p_operator uuid, p_tenant uuid, p_amount int, p_days int, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_lot uuid;
begin
  if not exists (select 1 from app_private.platform_operators where user_id = p_operator) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000 or p_days is null or p_days < 1 or p_days > 366
     or p_reason is null or char_length(trim(p_reason)) < 3 then
    raise exception 'credito_invalido' using errcode = '22023';
  end if;
  perform 1 from public.workspaces where id = p_tenant for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.credit_lots (tenant_id, source, amount, expires_at) values (p_tenant, 'concessao', p_amount, now() + make_interval(days => p_days))
  returning id into v_lot;
  perform app_private.ledger(p_tenant, 'credito', p_amount, v_lot, null, null, null, jsonb_build_object('origem', 'concessao', 'motivo', left(p_reason, 200)));
  perform app_private.audit(p_tenant, p_operator::text, 'billing.credit_grant', 'ok', jsonb_build_object('lot', v_lot, 'creditos', p_amount));
  return v_lot;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Empresas ativas dentro do limite do plano
-- ---------------------------------------------------------------------------------------------------------------

-- Criação pelo produto: confere o limite com a conta travada (duas criações simultâneas não furam o limite).
create function public.create_company_within_plan(p_actor uuid, p_tenant uuid, p_name text, p_stage text, p_entry_mode text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  perform 1 from public.workspaces where id = p_tenant for update;
  if app_private.active_companies(p_tenant) >= app_private.company_limit(p_tenant) then
    raise exception 'limite_empresas_plano' using errcode = '54000';
  end if;
  return public.create_company(p_actor, p_tenant, p_name, p_stage, p_entry_mode);
end;
$$;

-- Desarquivar também respeita o limite.
create or replace function public.set_company_archived(p_actor uuid, p_tenant uuid, p_company uuid, p_archived boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_was timestamptz; v_class text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select archived_at, data_class into v_was, v_class from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if not p_archived and v_was is not null and v_class = 'real'
     and app_private.active_companies(p_tenant) >= app_private.company_limit(p_tenant) then
    raise exception 'limite_empresas_plano' using errcode = '54000';
  end if;
  update public.companies set archived_at = case when p_archived then coalesce(archived_at, now()) else null end
  where tenant_id = p_tenant and id = p_company;
  perform app_private.audit(p_tenant, p_actor::text, case when p_archived then 'company.archive' else 'company.unarchive' end, 'ok',
    jsonb_build_object('company_id', p_company));
end;
$$;

-- Confere a escolha de empresas que ficam ativas: todas da conta, ativas, reais, entre 1 e o limite.
create function app_private.check_keep(p_tenant uuid, p_keep uuid[], p_limit int)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v_active int := app_private.active_companies(p_tenant); v uuid[];
begin
  if v_active <= p_limit then return null; end if;
  select array_agg(distinct k) into v from unnest(coalesce(p_keep, '{}')) k;
  if v is null or cardinality(v) < 1 or cardinality(v) > p_limit then raise exception 'escolha_empresas_necessaria' using errcode = '22023'; end if;
  if exists (select 1 from unnest(v) k where not exists (
      select 1 from public.companies c where c.tenant_id = p_tenant and c.id = k and c.archived_at is null and c.data_class = 'real')) then
    raise exception 'escolha_empresas_invalida' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- Aplica a escolha: as outras empresas reais ativas ficam arquivadas (documentos continuam legíveis; nada é apagado).
-- Sem escolha registrada e acima do limite, ficam as mais antigas.
create function app_private.apply_keep(p_tenant uuid, p_keep uuid[], p_limit int, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_keep uuid[] := p_keep; n int;
begin
  if app_private.active_companies(p_tenant) <= p_limit then return 0; end if;
  if v_keep is null or cardinality(v_keep) = 0 then
    select array_agg(id) into v_keep from (select id from public.companies where tenant_id = p_tenant and archived_at is null and data_class = 'real'
      order by created_at limit p_limit) x;
  end if;
  update public.companies set archived_at = now()
   where tenant_id = p_tenant and archived_at is null and data_class = 'real' and not (id = any (v_keep));
  get diagnostics n = row_count;
  perform app_private.audit(p_tenant, 'sistema', 'billing.companies_archived', 'ok', jsonb_build_object('motivo', p_reason, 'arquivadas', n));
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Pedidos (o titular pede; o servidor abre o checkout no provedor; o webhook reconciliado marca pago)
-- ---------------------------------------------------------------------------------------------------------------

create function app_private.plan_price(p_plan text, p_interval text)
returns int language sql stable security definer set search_path = '' as $$
  select case when p_interval = 'anual' then annual_price_cents else monthly_price_cents end from public.billing_plans where id = p_plan;
$$;

create function public.billing_open_order(p_actor uuid, p_tenant uuid, p_kind text, p_plan text, p_interval text, p_pack text, p_provider text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype; v_amount int; v_id uuid; v_new_rank int; v_old_rank int; v_rem numeric;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  if exists (select 1 from app_private.account_erasures e where p_tenant = any (e.workspace_ids)) then raise exception 'forbidden' using errcode = '42501'; end if;
  perform app_private.settle_lapsed(p_tenant);
  update public.billing_orders set status = 'expirada' where tenant_id = p_tenant and status = 'aberta' and expires_at < now();
  if (select count(*) from public.billing_orders where tenant_id = p_tenant and status = 'aberta') >= 5 then
    raise exception 'pedidos_abertos_demais' using errcode = '54000';
  end if;
  select * into s from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' for update;
  if p_kind = 'assinatura' then
    if found then raise exception 'assinatura_existente' using errcode = '55006'; end if;
    if p_interval not in ('mensal', 'anual') then raise exception 'plano_invalido' using errcode = '22023'; end if;
    v_amount := app_private.plan_price(p_plan, p_interval);
    if v_amount is null then raise exception 'plano_invalido' using errcode = '22023'; end if;
    insert into public.billing_orders (tenant_id, kind, plan_id, billing_interval, amount_cents, provider, created_by)
    values (p_tenant, 'assinatura', p_plan, p_interval, v_amount, p_provider, p_actor) returning id into v_id;
  elsif p_kind = 'pacote' then
    -- Pacote é complemento do plano: exige assinatura em dia.
    if not found or s.status <> 'ativa' or now() >= s.current_period_end then raise exception 'plano_necessario' using errcode = '54000'; end if;
    select price_cents into v_amount from public.credit_packs where id = p_pack;
    if v_amount is null then raise exception 'pacote_invalido' using errcode = '22023'; end if;
    insert into public.billing_orders (tenant_id, kind, pack_id, amount_cents, provider, created_by)
    values (p_tenant, 'pacote', p_pack, v_amount, p_provider, p_actor) returning id into v_id;
  elsif p_kind = 'troca' then
    -- Upgrade: imediato, com valor proporcional ao que falta do período. Downgrade não passa aqui (vale no próximo ciclo).
    if not found or s.status <> 'ativa' or now() >= s.current_period_end then raise exception 'plano_necessario' using errcode = '54000'; end if;
    if p_interval not in ('mensal', 'anual') then raise exception 'plano_invalido' using errcode = '22023'; end if;
    select rank into v_new_rank from public.billing_plans where id = p_plan;
    select rank into v_old_rank from public.billing_plans where id = s.plan_id;
    if v_new_rank is null then raise exception 'plano_invalido' using errcode = '22023'; end if;
    if not (v_new_rank > v_old_rank and p_interval = s.billing_interval) and not (v_new_rank >= v_old_rank and s.billing_interval = 'mensal' and p_interval = 'anual') then
      raise exception 'troca_nao_e_upgrade' using errcode = '22023';
    end if;
    v_rem := greatest(0, least(1, extract(epoch from (s.current_period_end - now())) / extract(epoch from (s.current_period_end - s.current_period_start))));
    if p_interval = s.billing_interval then
      v_amount := ceil((app_private.plan_price(p_plan, p_interval) - app_private.plan_price(s.plan_id, s.billing_interval)) * v_rem)::int;
    else
      -- Mensal → anual: o ano começa agora; o que falta do mês já pago é abatido.
      v_amount := app_private.plan_price(p_plan, 'anual') - floor(app_private.plan_price(s.plan_id, 'mensal') * v_rem)::int;
    end if;
    if v_amount < 100 then v_amount := 100; end if;
    insert into public.billing_orders (tenant_id, kind, plan_id, billing_interval, prev_plan_id, prev_interval, amount_cents, provider, provider_subscription_id, created_by)
    values (p_tenant, 'troca', p_plan, p_interval, s.plan_id, s.billing_interval, v_amount, p_provider, s.provider_subscription_id, p_actor) returning id into v_id;
  else
    raise exception 'pedido_invalido' using errcode = '22023';
  end if;
  perform app_private.audit(p_tenant, p_actor::text, 'billing.order_open', 'ok', jsonb_build_object('order', v_id, 'kind', p_kind, 'valor', v_amount));
  return jsonb_build_object('order_id', v_id, 'amount_cents', v_amount, 'kind', p_kind);
end;
$$;

-- Referência do checkout no provedor (gravada antes de mandar a pessoa para lá).
create function public.billing_set_order_ref(p_tenant uuid, p_order uuid, p_ref text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_orders set provider_ref = p_ref where tenant_id = p_tenant and id = p_order and status = 'aberta' and provider_ref is null;
  if not found then raise exception 'pedido_inexistente' using errcode = 'P0002'; end if;
end;
$$;

-- Pagamento CONFERIDO no provedor (o servidor reconciliou: status pago e valor). Idempotente.
-- Devolve o que aconteceu; 'duplicado' = pago mas sem efeito (o servidor pede o reembolso).
create function public.billing_mark_order_paid(p_order uuid, p_provider text, p_amount_cents int, p_provider_subscription_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.billing_orders%rowtype; s public.subscriptions%rowtype; v_sub uuid; v_lot uuid; v_period interval; p public.billing_plans%rowtype;
  v_old_credits int; l public.credit_lots%rowtype; w record;
begin
  select * into o from public.billing_orders where id = p_order for update;
  if not found or o.provider <> p_provider then raise exception 'pedido_inexistente' using errcode = 'P0002'; end if;
  if o.status in ('paga', 'reembolso_pedido', 'reembolsada') then return jsonb_build_object('status', 'repetido', 'tenant_id', o.tenant_id); end if;
  if p_amount_cents is distinct from o.amount_cents then raise exception 'valor_divergente' using errcode = '22023'; end if;
  perform 1 from public.workspaces where id = o.tenant_id for update;
  update public.billing_orders set status = 'paga', paid_at = now(), provider_subscription_id = coalesce(p_provider_subscription_id, provider_subscription_id)
   where id = o.id;
  select * into s from public.subscriptions where tenant_id = o.tenant_id and status <> 'encerrada' for update;

  if o.kind = 'assinatura' then
    if found then
      update public.billing_orders set status = 'reembolso_pedido', refund_reason = 'duplicado', refund_requested_at = now() where id = o.id;
      return jsonb_build_object('status', 'duplicado', 'tenant_id', o.tenant_id);
    end if;
    v_period := case when o.billing_interval = 'anual' then interval '1 year' else interval '1 month' end;
    insert into public.subscriptions (tenant_id, plan_id, billing_interval, status, current_period_start, current_period_end, credit_anchor,
      first_order_id, first_paid_at, provider, provider_subscription_id)
    values (o.tenant_id, o.plan_id, o.billing_interval, 'ativa', now(), now() + v_period, now(), o.id, now(), o.provider, p_provider_subscription_id)
    returning id into v_sub;
    perform app_private.ensure_plan_credits(o.tenant_id);
  elsif o.kind = 'pacote' then
    if not found then
      update public.billing_orders set status = 'reembolso_pedido', refund_reason = 'duplicado', refund_requested_at = now() where id = o.id;
      return jsonb_build_object('status', 'duplicado', 'tenant_id', o.tenant_id);
    end if;
    insert into public.credit_lots (tenant_id, source, amount, expires_at, order_id)
    select o.tenant_id, 'pacote', k.credits, now() + make_interval(months => k.validity_months), o.id from public.credit_packs k where k.id = o.pack_id
    returning id into v_lot;
    perform app_private.ledger(o.tenant_id, 'credito', (select credits from public.credit_packs where id = o.pack_id), v_lot, null, null, null,
      jsonb_build_object('origem', 'pacote', 'pacote', o.pack_id));
  else
    -- Troca: só vale sobre a mesma assinatura e o mesmo plano de origem (outra mudança no meio = reembolso).
    if not found or s.plan_id <> o.prev_plan_id or s.billing_interval <> o.prev_interval then
      update public.billing_orders set status = 'reembolso_pedido', refund_reason = 'duplicado', refund_requested_at = now() where id = o.id;
      return jsonb_build_object('status', 'duplicado', 'tenant_id', o.tenant_id);
    end if;
    select * into p from public.billing_plans where id = o.plan_id;
    select monthly_credits into v_old_credits from public.billing_plans where id = s.plan_id;
    perform app_private.ensure_plan_credits(o.tenant_id);
    select * into w from app_private.credit_window(s.credit_anchor, now());
    select * into l from public.credit_lots where subscription_id = s.id and source = 'plano' and starts_at = w.w_start for update;
    if o.billing_interval = s.billing_interval then
      update public.subscriptions set plan_id = o.plan_id, pending_plan_id = null, pending_interval = null, pending_keep = null, updated_at = now() where id = s.id;
      -- Créditos do mês sobem na hora pela diferença entre os planos.
      if l.id is not null and p.monthly_credits > v_old_credits then
        update public.credit_lots set amount = amount + (p.monthly_credits - v_old_credits) where id = l.id;
        perform app_private.ledger(o.tenant_id, 'credito', p.monthly_credits - v_old_credits, l.id, null, null, null, jsonb_build_object('origem', 'troca', 'plano', o.plan_id));
      end if;
    else
      -- Mensal → anual: período e janela de créditos recomeçam agora; o já usado no mês acompanha.
      update public.subscriptions set plan_id = o.plan_id, billing_interval = 'anual', current_period_start = now(), current_period_end = now() + interval '1 year',
        credit_anchor = now(), cancel_at_period_end = false, pending_plan_id = null, pending_interval = null, pending_keep = null, updated_at = now() where id = s.id;
      if l.id is not null then
        update public.credit_lots set expires_at = now() where id = l.id and expires_at > now();
        perform app_private.ledger(o.tenant_id, 'expiracao', -(l.amount - l.used), l.id, null, null, null, jsonb_build_object('motivo', 'troca_de_periodo'));
      end if;
      insert into public.credit_lots (tenant_id, source, amount, used, starts_at, expires_at, subscription_id)
      values (o.tenant_id, 'plano', p.monthly_credits, least(coalesce(l.used, 0), p.monthly_credits), now(), now() + interval '1 month', s.id) returning id into v_lot;
      perform app_private.ledger(o.tenant_id, 'credito', p.monthly_credits - least(coalesce(l.used, 0), p.monthly_credits), v_lot, null, null, null,
        jsonb_build_object('origem', 'troca', 'plano', o.plan_id));
    end if;
  end if;
  perform app_private.audit(o.tenant_id, 'provedor', 'billing.order_paid', 'ok', jsonb_build_object('order', o.id, 'kind', o.kind));
  return jsonb_build_object('status', 'aplicado', 'tenant_id', o.tenant_id, 'kind', o.kind);
end;
$$;

create function public.billing_mark_order_failed(p_order uuid, p_provider text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_orders set status = 'falhou' where id = p_order and provider = p_provider and status = 'aberta';
end;
$$;

-- Renovação confirmada no provedor: aplica a troca agendada (downgrade) e a escolha de empresas.
create function public.billing_record_renewal(p_provider text, p_subscription_ref text, p_period_start timestamptz, p_period_end timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype; v_plan text; v_interval text; v_limit int;
begin
  select * into s from public.subscriptions where provider = p_provider and provider_subscription_id = p_subscription_ref and status <> 'encerrada' for update;
  if not found then raise exception 'assinatura_inexistente' using errcode = 'P0002'; end if;
  if p_period_end <= p_period_start then raise exception 'periodo_invalido' using errcode = '22023'; end if;
  if p_period_end <= s.current_period_end then return jsonb_build_object('status', 'repetido', 'tenant_id', s.tenant_id); end if;
  perform 1 from public.workspaces where id = s.tenant_id for update;
  v_plan := coalesce(s.pending_plan_id, s.plan_id);
  v_interval := coalesce(s.pending_interval, s.billing_interval);
  -- Créditos do plano não acumulam: o que sobrou do ciclo anterior acaba aqui e o mês novo começa na renovação.
  perform app_private.ledger(s.tenant_id, 'expiracao', -(l.amount - l.used), l.id, null, null, null, jsonb_build_object('motivo', 'renovacao'))
    from public.credit_lots l where l.subscription_id = s.id and l.source = 'plano' and l.expires_at > now() and l.amount > l.used;
  update public.credit_lots set expires_at = now() where subscription_id = s.id and source = 'plano' and expires_at > now();
  update public.subscriptions set plan_id = v_plan, billing_interval = v_interval, status = 'ativa', past_due_since = null,
    current_period_start = p_period_start, current_period_end = p_period_end, credit_anchor = least(p_period_start, now()),
    pending_plan_id = null, pending_interval = null, pending_keep = null, updated_at = now() where id = s.id;
  select max_active_companies into v_limit from public.billing_plans where id = v_plan;
  perform app_private.apply_keep(s.tenant_id, s.pending_keep, v_limit, 'troca_de_plano');
  perform app_private.ensure_plan_credits(s.tenant_id);
  perform app_private.audit(s.tenant_id, 'provedor', 'billing.renewal', 'ok', jsonb_build_object('plano', v_plan, 'periodo', v_interval));
  return jsonb_build_object('status', 'aplicado', 'tenant_id', s.tenant_id);
end;
$$;

-- Falha de cobrança confirmada: o trabalho autônomo pausa (credit_reserve autônomo recusa); o site não sai do ar.
create function public.billing_record_payment_failed(p_provider text, p_subscription_ref text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  select * into s from public.subscriptions where provider = p_provider and provider_subscription_id = p_subscription_ref and status <> 'encerrada' for update;
  if not found then raise exception 'assinatura_inexistente' using errcode = 'P0002'; end if;
  update public.subscriptions set status = 'em_atraso', past_due_since = coalesce(past_due_since, now()), updated_at = now() where id = s.id;
  perform app_private.audit(s.tenant_id, 'provedor', 'billing.payment_failed', 'ok', '{}'::jsonb);
  return jsonb_build_object('status', 'em_atraso', 'tenant_id', s.tenant_id);
end;
$$;

-- Fim da assinatura (fim do período depois do cancelamento, ou cobrança desistida pelo provedor).
-- A conta volta às regras do site gratuito; créditos do plano acabam; avulsos seguem valendo até vencerem.
create function app_private.end_subscription(p_sub uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  select * into s from public.subscriptions where id = p_sub for update;
  if s.status = 'encerrada' then return; end if;
  update public.subscriptions set status = 'encerrada', ended_at = now(), ended_reason = p_reason, cancel_at_period_end = false, provider_sync = null,
    updated_at = now() where id = s.id;
  perform app_private.ledger(s.tenant_id, 'expiracao', -(l.amount - l.used), l.id, null, null, null, jsonb_build_object('motivo', p_reason))
    from public.credit_lots l where l.subscription_id = s.id and l.expires_at > now() and l.amount > l.used;
  update public.credit_lots set expires_at = now() where subscription_id = s.id and expires_at > now();
  perform app_private.apply_keep(s.tenant_id, s.pending_keep, 1, p_reason);
  -- X recorrente é trabalho autônomo: encerra com a assinatura.
  update public.x_campaigns set status = 'encerrada', next_run_at = null, ended_at = now()
   where tenant_id = s.tenant_id and status = 'ativa' and frequency <> 'uma_vez';
  perform app_private.audit(s.tenant_id, 'sistema', 'billing.subscription_end', 'ok', jsonb_build_object('motivo', p_reason));
end;
$$;

create function public.billing_record_subscription_ended(p_provider text, p_subscription_ref text, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  if p_reason not in ('cancelamento', 'falta_de_pagamento') then raise exception 'motivo_invalido' using errcode = '22023'; end if;
  select * into s from public.subscriptions where provider = p_provider and provider_subscription_id = p_subscription_ref order by created_at desc limit 1;
  if not found then raise exception 'assinatura_inexistente' using errcode = 'P0002'; end if;
  if s.status = 'encerrada' then return jsonb_build_object('status', 'repetido', 'tenant_id', s.tenant_id); end if;
  perform 1 from public.workspaces where id = s.tenant_id for update;
  perform app_private.end_subscription(s.id, p_reason);
  return jsonb_build_object('status', 'encerrada', 'tenant_id', s.tenant_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Pedidos do titular sobre a assinatura
-- ---------------------------------------------------------------------------------------------------------------

-- Downgrade (plano menor, ou anual → mensal): vale no próximo ciclo. Acima do novo limite, o titular escolhe quais ficam.
create function public.billing_schedule_change(p_actor uuid, p_tenant uuid, p_plan text, p_interval text, p_keep uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype; v_new public.billing_plans%rowtype; v_old_rank int; v_keep uuid[];
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select * into s from public.subscriptions where tenant_id = p_tenant and status = 'ativa' for update;
  if not found then raise exception 'plano_necessario' using errcode = '54000'; end if;
  select * into v_new from public.billing_plans where id = p_plan;
  if v_new.id is null or p_interval not in ('mensal', 'anual') then raise exception 'plano_invalido' using errcode = '22023'; end if;
  select rank into v_old_rank from public.billing_plans where id = s.plan_id;
  if not (v_new.rank < v_old_rank and p_interval = s.billing_interval) and not (v_new.rank <= v_old_rank and s.billing_interval = 'anual' and p_interval = 'mensal') then
    raise exception 'troca_nao_e_downgrade' using errcode = '22023';
  end if;
  v_keep := app_private.check_keep(p_tenant, p_keep, v_new.max_active_companies);
  update public.subscriptions set pending_plan_id = p_plan, pending_interval = p_interval, pending_keep = v_keep, cancel_at_period_end = false,
    provider_sync = 'trocar', updated_at = now() where id = s.id;
  perform app_private.audit(p_tenant, p_actor::text, 'billing.downgrade_scheduled', 'ok', jsonb_build_object('plano', p_plan, 'periodo', p_interval));
  return jsonb_build_object('vale_em', s.current_period_end, 'provider_subscription_id', s.provider_subscription_id);
end;
$$;

create function public.billing_clear_pending_change(p_actor uuid, p_tenant uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into s from public.subscriptions where tenant_id = p_tenant and status = 'ativa' and pending_plan_id is not null for update;
  if not found then raise exception 'nada_agendado' using errcode = 'P0002'; end if;
  update public.subscriptions set pending_plan_id = null, pending_interval = null, pending_keep = null, provider_sync = 'trocar', updated_at = now() where id = s.id;
  return jsonb_build_object('provider_subscription_id', s.provider_subscription_id, 'plan_id', s.plan_id, 'interval', s.billing_interval);
end;
$$;

-- Cancelamento: o pedido vale na hora (não renova); o acesso segue até o fim do período pago.
create function public.billing_cancel(p_actor uuid, p_tenant uuid, p_keep uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype; v_keep uuid[];
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select * into s from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' for update;
  if not found then raise exception 'plano_necessario' using errcode = '54000'; end if;
  v_keep := app_private.check_keep(p_tenant, p_keep, 1);
  update public.subscriptions set cancel_at_period_end = true, pending_plan_id = null, pending_interval = null, pending_keep = v_keep,
    provider_sync = 'cancelar', updated_at = now() where id = s.id;
  perform app_private.audit(p_tenant, p_actor::text, 'billing.cancel', 'ok', jsonb_build_object('vale_em', s.current_period_end));
  return jsonb_build_object('vale_em', s.current_period_end, 'provider_subscription_id', s.provider_subscription_id);
end;
$$;

create function public.billing_resume(p_actor uuid, p_tenant uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into s from public.subscriptions where tenant_id = p_tenant and status = 'ativa' and cancel_at_period_end and now() < current_period_end for update;
  if not found then raise exception 'nada_agendado' using errcode = 'P0002'; end if;
  update public.subscriptions set cancel_at_period_end = false, pending_keep = null, provider_sync = 'retomar', updated_at = now() where id = s.id;
  perform app_private.audit(p_tenant, p_actor::text, 'billing.resume', 'ok', '{}'::jsonb);
  return jsonb_build_object('provider_subscription_id', s.provider_subscription_id);
end;
$$;

-- Provedor confirmou a ação pendente.
create function public.billing_provider_synced(p_tenant uuid, p_sync text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.subscriptions set provider_sync = null, updated_at = now() where tenant_id = p_tenant and provider_sync = p_sync;
end;
$$;

-- Direito de arrependimento (CDC art. 49; Decreto 7.962/2013 art. 5º): até 7 dias depois do pagamento, pelo mesmo
-- painel da compra, devolução integral. Pesquisa e decisões em docs/compliance/fontes-e-pesquisas.md (10/12/2026).
-- Assinatura: encerra na hora. Pacote: os créditos que restam saem. Troca: volta ao plano anterior.
create function public.billing_withdraw(p_actor uuid, p_tenant uuid, p_order uuid, p_keep uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.billing_orders%rowtype; s public.subscriptions%rowtype; l public.credit_lots%rowtype; v_keep uuid[]; v_refund jsonb := '[]'::jsonb;
  v_old_credits int; v_new_credits int; w record; v_has_sub boolean;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.workspaces where id = p_tenant for update;
  select * into o from public.billing_orders where tenant_id = p_tenant and id = p_order for update;
  if not found then raise exception 'pedido_inexistente' using errcode = 'P0002'; end if;
  if o.status <> 'paga' or o.paid_at < now() - interval '7 days' then raise exception 'arrependimento_fora_do_prazo' using errcode = '55006'; end if;
  select * into s from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' for update;
  v_has_sub := found;

  if o.kind = 'assinatura' then
    if not v_has_sub or s.first_order_id <> o.id then raise exception 'arrependimento_fora_do_prazo' using errcode = '55006'; end if;
    v_keep := app_private.check_keep(p_tenant, p_keep, 1);
    update public.subscriptions set pending_keep = v_keep where id = s.id;
    perform app_private.end_subscription(s.id, 'arrependimento');
    update public.subscriptions set provider_sync = 'cancelar' where id = s.id;
    -- Tudo o que foi pago nesse contrato dentro do prazo volta junto (contratos acessórios: §2º do art. 5º).
    update public.billing_orders set status = 'reembolso_pedido', refund_reason = 'arrependimento', refund_requested_at = now()
     where tenant_id = p_tenant and status = 'paga' and paid_at >= s.first_paid_at;
    select coalesce(jsonb_agg(jsonb_build_object('order_id', x.id, 'provider_ref', x.provider_ref, 'amount_cents', x.amount_cents)), '[]'::jsonb) into v_refund
      from public.billing_orders x where x.tenant_id = p_tenant and x.status = 'reembolso_pedido' and x.refund_reason = 'arrependimento' and x.refunded_at is null;
    update public.credit_lots set expires_at = now() where tenant_id = p_tenant and source = 'pacote' and expires_at > now()
       and order_id in (select x.id from public.billing_orders x where x.tenant_id = p_tenant and x.refund_reason = 'arrependimento');
    return jsonb_build_object('reembolsos', v_refund, 'provider_subscription_id', s.provider_subscription_id, 'encerrou', true);
  elsif o.kind = 'pacote' then
    select * into l from public.credit_lots where order_id = o.id for update;
    if l.id is not null and l.expires_at > now() then
      perform app_private.ledger(p_tenant, 'remocao', -(l.amount - l.used), l.id, null, null, null, jsonb_build_object('motivo', 'arrependimento'));
      update public.credit_lots set expires_at = now() where id = l.id;
    end if;
  else
    if not v_has_sub or s.plan_id <> o.plan_id then raise exception 'arrependimento_fora_do_prazo' using errcode = '55006'; end if;
    if o.billing_interval <> o.prev_interval then
      -- Mensal → anual desfeito: a forma mais simples e segura é encerrar e devolver a troca; o contrato original já foi abatido.
      raise exception 'arrependimento_troca_de_periodo' using errcode = '55006';
    end if;
    select monthly_credits into v_old_credits from public.billing_plans where id = o.prev_plan_id;
    select monthly_credits into v_new_credits from public.billing_plans where id = o.plan_id;
    select * into w from app_private.credit_window(s.credit_anchor, now());
    select * into l from public.credit_lots where subscription_id = s.id and source = 'plano' and starts_at = w.w_start for update;
    if l.id is not null then
      update public.credit_lots set amount = greatest(used, amount - (v_new_credits - v_old_credits)) where id = l.id;
      perform app_private.ledger(p_tenant, 'remocao', -(v_new_credits - v_old_credits), l.id, null, null, null, jsonb_build_object('motivo', 'arrependimento'));
    end if;
    update public.subscriptions set plan_id = o.prev_plan_id, provider_sync = 'trocar', updated_at = now() where id = s.id;
    perform app_private.apply_keep(p_tenant, p_keep, (select max_active_companies from public.billing_plans where id = o.prev_plan_id), 'arrependimento');
  end if;
  update public.billing_orders set status = 'reembolso_pedido', refund_reason = 'arrependimento', refund_requested_at = now() where id = o.id;
  perform app_private.audit(p_tenant, p_actor::text, 'billing.withdraw', 'ok', jsonb_build_object('order', o.id, 'kind', o.kind));
  return jsonb_build_object('reembolsos', jsonb_build_array(jsonb_build_object('order_id', o.id, 'provider_ref', o.provider_ref, 'amount_cents', o.amount_cents)),
    'provider_subscription_id', case when v_has_sub then s.provider_subscription_id end, 'encerrou', false);
end;
$$;

-- Provedor confirmou o reembolso.
create function public.billing_mark_refunded(p_order uuid, p_provider text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.billing_orders set status = 'reembolsada', refunded_at = now() where id = p_order and provider = p_provider and status = 'reembolso_pedido';
end;
$$;

-- Eventos do provedor: true = primeira vez (processar); false = já visto.
create function public.billing_event_begin(p_provider text, p_event_id text, p_type text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v boolean;
begin
  insert into app_private.billing_events (provider, event_id, type) values (p_provider, p_event_id, left(p_type, 100))
  on conflict (provider, event_id) do nothing returning true into v;
  if coalesce(v, false) then return true; end if;
  -- Visto mas não concluído (queda no meio): processa de novo; as funções acima são idempotentes.
  return exists (select 1 from app_private.billing_events where provider = p_provider and event_id = p_event_id and processed_at is null);
end;
$$;

create function public.billing_event_done(p_provider text, p_event_id text, p_result text)
returns void language sql security definer set search_path = '' as $$
  update app_private.billing_events set processed_at = now(), result = left(p_result, 200) where provider = p_provider and event_id = p_event_id;
$$;

-- Exclusão de conta com assinatura viva é recusada: o servidor cancela no provedor e encerra antes (R16).
create function app_private.erasure_requires_no_subscription() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.subscriptions where tenant_id = any (new.workspace_ids) and status <> 'encerrada') then
    raise exception 'erasure_active_subscription' using errcode = '55006';
  end if;
  return new;
end;
$$;
create trigger account_erasures_no_subscription before insert on app_private.account_erasures
  for each row execute function app_private.erasure_requires_no_subscription();

-- Exclusão de conta: encerra a assinatura depois de o provedor confirmar o cancelamento imediato.
create function public.billing_end_for_erasure(p_actor uuid, p_tenant uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.subscriptions%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into s from public.subscriptions where tenant_id = p_tenant and status <> 'encerrada' for update;
  if not found then return; end if;
  perform app_private.end_subscription(s.id, 'exclusao_de_conta');
end;
$$;

-- Ligação da tarefa à execução aceita também a reserva de créditos, se for desta conta e estiver aberta.
create or replace function public.mark_task_started(p_actor uuid, p_tenant uuid, p_company uuid, p_task uuid, p_link jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.tasks%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into v from public.tasks where tenant_id = p_tenant and company_id = p_company and id = p_task for update;
  if not found or v.status <> 'aberta' or not (v.evidence ? 'executor') then raise exception 'task_not_open' using errcode = 'P0002'; end if;
  if v.evidence ? 'run_id' or v.evidence ? 'campaign_id' then raise exception 'task_already_running' using errcode = '55006'; end if;
  if jsonb_typeof(p_link) <> 'object' or exists (select 1 from jsonb_object_keys(p_link) k where k not in ('run_id', 'agent_run_id', 'campaign_id', 'credit_hold'))
     or not (p_link ? 'run_id' or p_link ? 'campaign_id') then
    raise exception 'invalid_task_link' using errcode = '22023';
  end if;
  if p_link ? 'credit_hold' and not exists (select 1 from public.credit_holds h where h.tenant_id = p_tenant and h.company_id = p_company
      and h.id::text = p_link ->> 'credit_hold' and h.status = 'reservada') then
    raise exception 'invalid_task_link' using errcode = '22023';
  end if;
  update public.tasks set priority = 1, updated_at = now(),
    evidence = (evidence - 'ultima_falha') || p_link || jsonb_build_object('iniciada_em', now(), 'iniciada_por', p_actor)
  where id = p_task;
  perform app_private.audit(p_tenant, p_actor::text, 'task.start', 'ok', jsonb_build_object('task_id', p_task) || p_link);
end;
$$;

-- Tarefa: a reserva de créditos fica na evidência; o fim da execução liquida (concluída) ou estorna (qualquer outro fim).
create or replace function public.finish_task_run(p_tenant uuid, p_run uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.agent_runs%rowtype; v uuid; v_hold uuid;
begin
  select * into a from public.agent_runs where tenant_id = p_tenant and run_id = p_run;
  if not found then return jsonb_build_object('status', 'sem_execucao'); end if;
  if a.status in ('enfileirada', 'executando') then return jsonb_build_object('status', 'em_andamento'); end if;
  select (evidence ->> 'credit_hold')::uuid into v_hold from public.tasks where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text;
  if a.status = 'concluida' then
    update public.tasks set status = 'concluida', closed_at = now(), updated_at = now(),
      evidence = evidence || jsonb_build_object('resultado_agent_run_id', a.id, 'concluida_por', 'sistema')
    where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text returning id into v;
    if v_hold is not null then
      update public.credit_holds set ref = p_run::text where tenant_id = p_tenant and id = v_hold;
      perform public.credit_settle(p_tenant, v_hold);
    end if;
  else
    update public.tasks set updated_at = now(), priority = 2,
      status = case when coalesce((evidence ->> 'tentativas')::int, 0) >= 3 then 'descartada' else status end,
      closed_at = case when coalesce((evidence ->> 'tentativas')::int, 0) >= 3 then now() else closed_at end,
      evidence = (evidence - 'run_id' - 'agent_run_id' - 'iniciada_em' - 'iniciada_por' - 'escolhida_em' - 'credit_hold')
        || jsonb_build_object('ultima_falha', left(coalesce(a.error, a.status), 200))
    where tenant_id = p_tenant and status = 'aberta' and evidence ->> 'run_id' = p_run::text returning id into v;
    if v_hold is not null then perform public.credit_release(p_tenant, v_hold, 'tarefa_' || a.status); end if;
  end if;
  return jsonb_build_object('status', a.status, 'task_id', v);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Operação: margem por plano, custo real por crédito e contas acima do esperado (últimos 30 dias)
-- ---------------------------------------------------------------------------------------------------------------

create function public.billing_ops_report(p_operator uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t app_private.credit_tariffs%rowtype;
begin
  if not exists (select 1 from app_private.platform_operators where user_id = p_operator) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into t from app_private.credit_tariffs order by valid_from desc limit 1;
  return jsonb_build_object(
    'tarifa', jsonb_build_object('versao', t.version, 'brl_por_usd', t.brl_per_usd, 'alvo', t.target_cost_ratio),
    'planos', (select coalesce(jsonb_agg(x order by x ->> 'plano'), '[]'::jsonb) from (
      select jsonb_build_object('plano', p.id,
        'assinaturas', (select count(*) from public.subscriptions s where s.plan_id = p.id and s.status <> 'encerrada'),
        'preco_por_credito_centavos', round(p.monthly_price_cents::numeric / p.monthly_credits, 2),
        'custo_alvo_por_credito_centavos', round(p.monthly_price_cents::numeric / p.monthly_credits * t.target_cost_ratio, 2)) as x
      from public.billing_plans p) q),
    'consumo', (select coalesce(jsonb_agg(c), '[]'::jsonb) from (
      select jsonb_build_object('tenant_id', h.tenant_id, 'plano', app_private.tenant_plan(h.tenant_id),
        'creditos', sum(h.amount),
        'custo_usd_micros', coalesce(sum(ar.cost_micros), 0),
        'custo_centavos', round(coalesce(sum(ar.cost_micros), 0)::numeric / 10000 * t.brl_per_usd, 0)) as c
      from public.credit_holds h
      left join lateral (select coalesce(sum(r.cost_micros), 0) as cost_micros from public.agent_runs r
        where r.tenant_id = h.tenant_id and r.run_id::text = h.ref) ar on true
      where h.status = 'liquidada' and h.created_at > now() - interval '30 days'
      group by h.tenant_id) z));
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Privilégios: todas as funções acima só para o servidor
-- ---------------------------------------------------------------------------------------------------------------

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('credit_reserve', 'credit_settle', 'credit_release', 'credit_balance', 'credit_grant',
             'create_company_within_plan', 'set_company_archived', 'billing_open_order', 'billing_set_order_ref', 'billing_mark_order_paid',
             'billing_mark_order_failed', 'billing_record_renewal', 'billing_record_payment_failed', 'billing_record_subscription_ended',
             'billing_schedule_change', 'billing_clear_pending_change', 'billing_cancel', 'billing_resume', 'billing_provider_synced',
             'billing_withdraw', 'billing_mark_refunded', 'billing_event_begin', 'billing_event_done', 'billing_end_for_erasure',
             'finish_task_run', 'mark_task_started', 'billing_ops_report', 'site_domain_state', 'begin_site_domain', 'record_site_domain_check'))
       or (n.nspname = 'app_private' and p.proname in ('live_subscription', 'tenant_plan', 'has_paid_plan', 'plan_allows_custom_domain',
             'company_limit', 'active_companies', 'ledger', 'credit_window', 'ensure_plan_credits', 'credit_available', 'check_keep',
             'apply_keep', 'plan_price', 'end_subscription', 'settle_lapsed'))
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
