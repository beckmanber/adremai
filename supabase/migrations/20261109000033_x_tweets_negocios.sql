-- Tweets sobre o negócio do cliente na conta oficial do Adremai (fundador, 09/11/2026). Em vez de gerenciar a
-- conta de cada empresa, o Adremai publica na PRÓPRIA conta do X posts sobre a empresa, quando o titular pede:
-- uma vez, todo dia, em dias úteis ou toda semana. O titular consente na hora (versão do texto gravada).
--
-- Controles: só o titular inicia ou para; só empresa real (fictícia nunca vira post público); uma campanha
-- ativa por empresa; tweet avulso no máximo uma vez a cada 24 h por empresa. Publicação, travas de texto,
-- limites e teto mensal do X ficam no worker (mesmo módulo das threads), com a automação `tweets_negocios`.

alter table app_private.social_automations drop constraint social_automations_id_check;
alter table app_private.social_automations add constraint social_automations_id_check
  check (id in ('diario_dev', 'boletim_clima', 'threads_educativas', 'tweets_negocios'));
insert into app_private.social_automations (id, status, note) values
  ('tweets_negocios', 'ativa', 'Tweets sobre empresas de clientes, a pedido do titular (fundador, 09/11/2026).')
on conflict (id) do nothing;

create table public.x_campaigns (
  tenant_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  frequency text not null check (frequency in ('uma_vez', 'diaria', 'dias_uteis', 'semanal')),
  hour smallint not null check (hour between 0 and 23),
  timezone text not null default 'America/Sao_Paulo' check (char_length(timezone) between 1 and 64),
  status text not null check (status in ('ativa', 'encerrada')),
  next_run_at timestamptz,
  last_run_at timestamptz,
  consent_version text not null check (char_length(consent_version) between 1 and 40),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  check ((status = 'ativa') = (next_run_at is not null))
);
-- Uma recorrente e um avulso, no máximo, ativos por empresa: o avulso não derruba a recorrente.
create unique index x_campaigns_one_active on public.x_campaigns (company_id, (frequency = 'uma_vez')) where status = 'ativa';
create index x_campaigns_due on public.x_campaigns (next_run_at) where status = 'ativa';

alter table public.x_campaigns enable row level security;
revoke all on public.x_campaigns from public, anon, authenticated;
grant select on public.x_campaigns to authenticated;
create policy x_campaigns_read on public.x_campaigns for select to authenticated using ((select app_private.is_member(tenant_id)));

-- Inicia (ou troca) a campanha da empresa: recorrente substitui recorrente; avulso convive com ela. Só o titular, só empresa real e não arquivada.
create function public.start_x_campaign(p_actor uuid, p_tenant uuid, p_company uuid, p_frequency text, p_hour smallint,
  p_timezone text, p_next timestamptz, p_consent text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_class text; v_archived timestamptz;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select data_class, archived_at into v_class, v_archived from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if v_class <> 'real' then raise exception 'empresa_ficticia' using errcode = '42501'; end if;
  if v_archived is not null then raise exception 'empresa_arquivada' using errcode = '42501'; end if;
  if p_next is null or p_next < now() - interval '1 minute' or p_next > now() + interval '8 days' then raise exception 'agenda_invalida' using errcode = '22023'; end if;
  if p_frequency = 'uma_vez' and exists (select 1 from public.x_campaigns where tenant_id = p_tenant and company_id = p_company
      and frequency = 'uma_vez' and created_at > now() - interval '24 hours') then
    raise exception 'limite_tweet_avulso' using errcode = '54000';
  end if;
  update public.x_campaigns set status = 'encerrada', next_run_at = null, ended_at = now(), ended_by = p_actor
   where tenant_id = p_tenant and company_id = p_company and status = 'ativa' and (frequency = 'uma_vez') = (p_frequency = 'uma_vez');
  insert into public.x_campaigns (tenant_id, company_id, frequency, hour, timezone, status, next_run_at, consent_version, created_by)
  values (p_tenant, p_company, p_frequency, p_hour, p_timezone, 'ativa', p_next, p_consent, p_actor) returning id into v_id;
  return v_id;
end;
$$;

-- Para a campanha recorrente (o avulso já pedido sai no próximo ciclo).
create function public.stop_x_campaign(p_actor uuid, p_tenant uuid, p_company uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  update public.x_campaigns set status = 'encerrada', next_run_at = null, ended_at = now(), ended_by = p_actor
   where tenant_id = p_tenant and company_id = p_company and status = 'ativa' and frequency <> 'uma_vez';
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;

-- Tweets publicados sobre a empresa (membro da empresa lê; o texto já é público no X).
create function public.company_x_posts(p_actor uuid, p_tenant uuid, p_company uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member', 'viewer']);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'text', p.text, 'publishedAt', p.published_at, 'xPostId', p.x_post_id)
      order by p.published_at desc)
    from (select id, text, published_at, x_post_id from app_private.social_posts
           where automation = 'tweets_negocios' and status = 'publicado'
             and data ->> 'tenant_id' = p_tenant::text and data ->> 'company_id' = p_company::text
           order by published_at desc limit 20) p), '[]'::jsonb);
end;
$$;

revoke all on function public.start_x_campaign(uuid, uuid, uuid, text, smallint, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.stop_x_campaign(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.company_x_posts(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_x_campaign(uuid, uuid, uuid, text, smallint, text, timestamptz, text) to service_role;
grant execute on function public.stop_x_campaign(uuid, uuid, uuid) to service_role;
grant execute on function public.company_x_posts(uuid, uuid, uuid) to service_role;
