-- Endereço dos sites (redesign de 25/11/2026, D45/ADR 0026, ADR 0030). Cada empresa recebe um subdomínio estável
-- no domínio dos sites (configurado por ambiente no servidor: SITES_BASE_DOMAIN; adremai.site é o pretendido e
-- ainda não foi comprado). O banco guarda só o rótulo (slug); o domínio-base fica fora do banco.
--
-- Domínio próprio é dos planos pagos (app_private.has_paid_plan, que o marco D substitui; hoje todos são gratuitos).
-- O endereço vigente só muda depois de o provedor de hospedagem confirmar propriedade, DNS e certificado. Na troca, o
-- domínio anterior continua até o novo ficar pronto; ao remover, volta o endereço padrão. Um nome só é liberado para
-- outra conta depois de o provedor confirmar a desassociação ('removendo' segura o nome).

create table public.company_sites (
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid primary key references public.companies (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$'),
  -- Concorrência otimista da tela de domínio: cada mudança soma 1.
  domain_revision int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.company_sites enable row level security;
revoke all on public.company_sites from public, anon, authenticated;
grant select on public.company_sites to authenticated;
create policy company_sites_read on public.company_sites for select to authenticated using ((select app_private.is_member(tenant_id)));

create table public.site_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  hostname text not null check (char_length(hostname) <= 253 and hostname = lower(hostname)),
  zone text not null check (hostname = zone or hostname like '%.' || zone),
  -- registrando: gravado antes de chamar o provedor (falha deixa reconciliável); pendente: aguardando DNS/TLS;
  -- ativo: endereço principal; removendo: desassociação pedida ao provedor; removido/falhou: nome liberado.
  status text not null default 'registrando' check (status in ('registrando', 'pendente', 'ativo', 'removendo', 'removido', 'falhou')),
  provider text not null check (provider ~ '^[a-z0-9_-]{2,30}$'),
  provider_ref text check (char_length(provider_ref) <= 200),
  ownership_ok boolean not null default false,
  dns_ok boolean not null default false,
  tls_ok boolean not null default false,
  -- Registros que o provedor pede para ESTE host: [{purpose, type, name, value, ttl}] (nomes relativos à zona).
  records jsonb not null default '[]'::jsonb check (jsonb_typeof(records) = 'array'),
  last_error text check (char_length(last_error) <= 300),
  checked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  removed_at timestamptz
);
-- Um host vale para uma empresa só, em qualquer conta, até o provedor confirmar a desassociação.
create unique index site_domains_host_taken on public.site_domains (hostname) where status in ('registrando', 'pendente', 'ativo', 'removendo');
create unique index site_domains_one_active on public.site_domains (company_id) where status = 'ativo';
create unique index site_domains_one_pending on public.site_domains (company_id) where status in ('registrando', 'pendente');
alter table public.site_domains enable row level security;
revoke all on public.site_domains from public, anon, authenticated;
grant select on public.site_domains to authenticated;
create policy site_domains_read on public.site_domains for select to authenticated using ((select app_private.is_member(tenant_id)));

-- Rótulo a partir do nome: minúsculas, sem acento, só letras, números e hífen, até 50 caracteres.
create function app_private.site_slugify(p text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(trim(both '-' from left(regexp_replace(lower(translate(coalesce(p, ''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy')), '[^a-z0-9]+', '-', 'g'), 50)), ''), 'empresa');
$$;

-- Nomes que nunca viram site de cliente (infraestrutura, marca, áreas da plataforma).
create function app_private.site_slug_reserved(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p = any (array['www', 'app', 'api', 'admin', 'adremai', 'mail', 'email', 'smtp', 'imap', 'pop', 'mx', 'ns1', 'ns2',
    'previa', 'preview', 'static', 'cdn', 'assets', 'status', 'suporte', 'ajuda', 'help', 'blog', 'docs', 'login', 'entrar',
    'painel', 'dashboard', 'operacao', 'root', 'ftp', 'test', 'teste', 'staging', 'dev', 'demo', 'empresa', 'nova-empresa',
    'minha-ideia', 'sites', 'site', 'auth', 'conta', 'legal', 'privacidade', 'termos', 'seguranca', 'abuse', 'postmaster']);
$$;

-- Nome atual para o rótulo: decisão vigente de nome (não simulada) ou, se o fundador informou, o nome de trabalho.
-- Empresa sem nome definido ainda não ganha endereço ("Nova empresa" viraria um rótulo sem sentido).
create function app_private.site_slug_source(p_tenant uuid, p_company uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.value from public.decision_records d where d.tenant_id = p_tenant and d.company_id = p_company and d.topic = 'nome'
       and d.status = 'vigente' and not exists (select 1 from public.artifacts a where a.run_id = d.run_id and a.simulated) limit 1),
    (select c.working_name from public.companies c where c.tenant_id = p_tenant and c.id = p_company
       and c.working_name not in ('Nova empresa', 'Minha ideia') and c.entry_mode <> 'dado'));
$$;

-- Garante o rótulo da empresa. Estável: uma vez atribuído, não muda (nem ao renomear). Colisão vira -2, -3...
-- Devolve null enquanto a empresa não tem nome.
create function app_private.ensure_site_slug(p_tenant uuid, p_company uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_slug text; v_base text; v_src text; n int := 1;
begin
  select slug into v_slug from public.company_sites where company_id = p_company and tenant_id = p_tenant;
  if found then return v_slug; end if;
  v_src := app_private.site_slug_source(p_tenant, p_company);
  if v_src is null then return null; end if;
  v_base := left(app_private.site_slugify(v_src), 45);
  v_base := trim(both '-' from v_base);
  if v_base = '' then v_base := 'empresa'; end if;
  perform pg_advisory_xact_lock(hashtext('site-slug:' || v_base));
  loop
    v_slug := case when n = 1 then v_base else v_base || '-' || n end;
    if not app_private.site_slug_reserved(v_slug) and not exists (select 1 from public.company_sites where slug = v_slug) then
      insert into public.company_sites (tenant_id, company_id, slug) values (p_tenant, p_company, v_slug)
        on conflict (company_id) do nothing;
      select slug into v_slug from public.company_sites where company_id = p_company;
      return v_slug;
    end if;
    n := n + 1;
    if n > 500 then raise exception 'site_slug_exhausted' using errcode = 'P0001'; end if;
  end loop;
end;
$$;

-- Leitura para a tela (qualquer membro): rótulo (atribuído na primeira leitura), domínio ativo e pendente,
-- revisão e se o TITULAR tem plano com domínio próprio.
create function public.site_domain_state(p_actor uuid, p_tenant uuid, p_company uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_slug text; v_rev int; v_owner uuid; a public.site_domains%rowtype; p public.site_domains%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member', 'viewer']);
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  v_slug := app_private.ensure_site_slug(p_tenant, p_company);
  select domain_revision into v_rev from public.company_sites where company_id = p_company;
  select m.user_id into v_owner from public.memberships m where m.tenant_id = p_tenant and m.role = 'owner' order by m.created_at limit 1;
  select * into a from public.site_domains where tenant_id = p_tenant and company_id = p_company and status = 'ativo';
  select * into p from public.site_domains where tenant_id = p_tenant and company_id = p_company and status in ('registrando', 'pendente');
  return jsonb_build_object('slug', v_slug, 'revision', coalesce(v_rev, 0),
    'paid', coalesce(app_private.has_paid_plan(v_owner), false),
    'active', case when a.id is null then null else jsonb_build_object('id', a.id, 'hostname', a.hostname, 'zone', a.zone, 'provider', a.provider, 'providerRef', a.provider_ref) end,
    'pending', case when p.id is null then null else jsonb_build_object('id', p.id, 'hostname', p.hostname, 'zone', p.zone, 'status', p.status,
      'provider', p.provider, 'providerRef', p.provider_ref, 'records', p.records, 'ownership', p.ownership_ok, 'dns', p.dns_ok, 'tls', p.tls_ok,
      'error', p.last_error, 'checkedAt', p.checked_at) end,
    'removing', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'hostname', r.hostname, 'provider', r.provider, 'providerRef', r.provider_ref))
      from public.site_domains r where r.tenant_id = p_tenant and r.company_id = p_company and r.status = 'removendo'), '[]'::jsonb));
end;
$$;

-- Confere a revisão e soma 1 (com a linha da empresa travada).
create function app_private.bump_domain_revision(p_tenant uuid, p_company uuid, p_revision int)
returns void language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  select domain_revision into v from public.company_sites where tenant_id = p_tenant and company_id = p_company for update;
  if not found then raise exception 'site_slug_missing' using errcode = 'P0001'; end if;
  if p_revision is distinct from v then raise exception 'domain_revision_conflict' using errcode = 'P0001'; end if;
  update public.company_sites set domain_revision = v + 1 where company_id = p_company;
end;
$$;

-- Começa a conexão de um domínio próprio (titular, plano pago). Grava 'registrando' ANTES de chamar o provedor.
-- O host já chega normalizado e validado pelo servidor; aqui ficam as regras que não podem falhar abertas.
create function public.begin_site_domain(p_actor uuid, p_tenant uuid, p_company uuid, p_host text, p_zone text, p_provider text,
  p_revision int, p_reserved_suffixes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; s text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company and archived_at is null;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  if not coalesce(app_private.has_paid_plan(p_actor), false) then raise exception 'domain_requires_paid_plan' using errcode = '42501'; end if;
  if p_host is null or p_host !~ '^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$' or char_length(p_host) > 253 then
    raise exception 'domain_invalid' using errcode = '22023';
  end if;
  if p_zone is null or not (p_host = p_zone or p_host like '%.' || p_zone) or position('.' in p_zone) = 0 then
    raise exception 'domain_zone_mismatch' using errcode = '22023';
  end if;
  foreach s in array coalesce(p_reserved_suffixes, '{}') loop
    if p_host = s or p_host like '%.' || s then raise exception 'domain_reserved' using errcode = '22023'; end if;
  end loop;
  perform app_private.ensure_site_slug(p_tenant, p_company);
  perform app_private.bump_domain_revision(p_tenant, p_company, p_revision);
  if exists (select 1 from public.site_domains where company_id = p_company and status in ('registrando', 'pendente')) then
    raise exception 'domain_pending_exists' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.site_domains where company_id = p_company and status = 'ativo' and hostname = p_host) then
    raise exception 'domain_already_here' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.site_domains where hostname = p_host and status in ('registrando', 'pendente', 'ativo', 'removendo')) then
    raise exception 'domain_taken' using errcode = '23505';
  end if;
  insert into public.site_domains (tenant_id, company_id, hostname, zone, provider, created_by)
  values (p_tenant, p_company, p_host, p_zone, p_provider, p_actor) returning id into v_id;
  perform app_private.audit(p_tenant, p_actor::text, 'site_domain.add', 'requested', jsonb_build_object('company_id', p_company, 'domain_id', v_id, 'hostname', p_host));
  return v_id;
end;
$$;

-- Resposta do provedor ao registrar (ok: pendente com os registros; falha: nome liberado).
create function public.record_site_domain_registration(p_tenant uuid, p_company uuid, p_domain uuid, p_ok boolean, p_ref text, p_records jsonb, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.site_domains set status = case when p_ok then 'pendente' else 'falhou' end, provider_ref = p_ref,
    records = coalesce(p_records, '[]'::jsonb), last_error = left(p_error, 300), checked_at = now()
   where tenant_id = p_tenant and company_id = p_company and id = p_domain and status = 'registrando';
  if not found then raise exception 'domain_not_registering' using errcode = 'P0001'; end if;
  perform app_private.audit(p_tenant, 'sistema', 'site_domain.register', case when p_ok then 'ok' else 'failed' end, jsonb_build_object('domain_id', p_domain));
end;
$$;

-- Resultado de uma verificação no provedor. Só promove com propriedade, DNS e certificado confirmados; o ativo anterior
-- vai para 'removendo' (o servidor pede a desassociação ao provedor em seguida) e o endereço novo passa a valer.
-- Devolve a lista de domínios a desassociar.
create function public.record_site_domain_check(p_actor uuid, p_tenant uuid, p_company uuid, p_domain uuid,
  p_ownership boolean, p_dns boolean, p_tls boolean, p_records jsonb, p_error text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.site_domains%rowtype; v_old jsonb := '[]'::jsonb;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select * into d from public.site_domains where tenant_id = p_tenant and company_id = p_company and id = p_domain for update;
  if not found or d.status <> 'pendente' then raise exception 'domain_not_pending' using errcode = 'P0001'; end if;
  update public.site_domains set ownership_ok = coalesce(p_ownership, false), dns_ok = coalesce(p_dns, false), tls_ok = coalesce(p_tls, false),
    records = coalesce(p_records, records), last_error = left(p_error, 300), checked_at = now() where id = d.id;
  if coalesce(p_ownership, false) and coalesce(p_dns, false) and coalesce(p_tls, false) then
    if not coalesce(app_private.has_paid_plan(p_actor), false) then raise exception 'domain_requires_paid_plan' using errcode = '42501'; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'hostname', o.hostname, 'provider', o.provider, 'providerRef', o.provider_ref)), '[]'::jsonb)
      into v_old from public.site_domains o where o.company_id = p_company and o.status = 'ativo';
    update public.site_domains set status = 'removendo' where company_id = p_company and status = 'ativo';
    update public.site_domains set status = 'ativo', activated_at = now(), last_error = null where id = d.id;
    update public.company_sites set domain_revision = domain_revision + 1 where company_id = p_company;
    perform app_private.audit(p_tenant, p_actor::text, 'site_domain.activate', 'ok', jsonb_build_object('domain_id', d.id, 'hostname', d.hostname));
  end if;
  return jsonb_build_object('promoted', coalesce(p_ownership, false) and coalesce(p_dns, false) and coalesce(p_tls, false), 'detach', v_old);
end;
$$;

-- Cancelar a conexão pendente ou remover o domínio ativo: vai para 'removendo' e o servidor pede a desassociação.
-- Com o ativo removido, o endereço volta ao padrão na hora (o domínio deixa de ser o principal).
create function public.begin_site_domain_detach(p_actor uuid, p_tenant uuid, p_company uuid, p_kind text, p_revision int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if p_kind not in ('cancel', 'remove') then raise exception 'domain_action_invalid' using errcode = '22023'; end if;
  perform app_private.bump_domain_revision(p_tenant, p_company, p_revision);
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'hostname', d.hostname, 'provider', d.provider, 'providerRef', d.provider_ref)), '[]'::jsonb)
    into v from public.site_domains d where d.tenant_id = p_tenant and d.company_id = p_company
     and d.status = any (case when p_kind = 'cancel' then array['registrando', 'pendente'] else array['ativo'] end);
  if jsonb_array_length(v) = 0 then raise exception 'domain_nothing_to_detach' using errcode = 'P0001'; end if;
  update public.site_domains set status = 'removendo' where tenant_id = p_tenant and company_id = p_company
     and status = any (case when p_kind = 'cancel' then array['registrando', 'pendente'] else array['ativo'] end);
  perform app_private.audit(p_tenant, p_actor::text, 'site_domain.' || p_kind, 'requested', jsonb_build_object('company_id', p_company, 'domains', v));
  return v;
end;
$$;

-- Provedor confirmou a desassociação: o nome fica livre para outra conta.
create function public.finish_site_domain_detach(p_tenant uuid, p_company uuid, p_domain uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.site_domains set status = 'removido', removed_at = now()
   where tenant_id = p_tenant and company_id = p_company and id = p_domain and status = 'removendo';
  if found then
    perform app_private.audit(p_tenant, 'sistema', 'site_domain.detach', 'ok', jsonb_build_object('domain_id', p_domain));
  end if;
end;
$$;

-- Empresas existentes com nome definido recebem o rótulo agora (as demais, na primeira leitura depois de nomeadas).
do $$
declare c record;
begin
  for c in select tenant_id, id from public.companies order by created_at loop
    perform app_private.ensure_site_slug(c.tenant_id, c.id);
  end loop;
end;
$$;

revoke all on function app_private.site_slugify(text) from public, anon, authenticated;
revoke all on function app_private.site_slug_reserved(text) from public, anon, authenticated;
revoke all on function app_private.site_slug_source(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.ensure_site_slug(uuid, uuid) from public, anon, authenticated;
revoke all on function app_private.bump_domain_revision(uuid, uuid, int) from public, anon, authenticated;
revoke all on function public.site_domain_state(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.begin_site_domain(uuid, uuid, uuid, text, text, text, int, text[]) from public, anon, authenticated;
revoke all on function public.record_site_domain_registration(uuid, uuid, uuid, boolean, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.record_site_domain_check(uuid, uuid, uuid, uuid, boolean, boolean, boolean, jsonb, text) from public, anon, authenticated;
revoke all on function public.begin_site_domain_detach(uuid, uuid, uuid, text, int) from public, anon, authenticated;
revoke all on function public.finish_site_domain_detach(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.site_domain_state(uuid, uuid, uuid) to service_role;
grant execute on function public.begin_site_domain(uuid, uuid, uuid, text, text, text, int, text[]) to service_role;
grant execute on function public.record_site_domain_registration(uuid, uuid, uuid, boolean, text, jsonb, text) to service_role;
grant execute on function public.record_site_domain_check(uuid, uuid, uuid, uuid, boolean, boolean, boolean, jsonb, text) to service_role;
grant execute on function public.begin_site_domain_detach(uuid, uuid, uuid, text, int) to service_role;
grant execute on function public.finish_site_domain_detach(uuid, uuid, uuid) to service_role;
