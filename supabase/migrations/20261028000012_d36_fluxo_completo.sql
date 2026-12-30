-- D36 (28/10/2026): fluxo completo até a primeira entrega acessível com o mínimo de intervenção.
-- O fundador autoriza no início (escopo e teto); com isso, o escopo montado das entregas é aceito
-- e construído automaticamente, e a prévia privada é aberta quando os testes passam. Sem essa
-- autorização ('build.auto' no escopo do mandato de criação), nada muda: o aceite continua manual.
-- Publicação pública, domínio, e-mail e qualquer efeito externo continuam exigindo autorização própria.

-- Entrega nova: roadmap por resultados (montado pelo código a partir das entregas).
alter table public.artifacts drop constraint artifacts_kind_check;
alter table public.artifacts add constraint artifacts_kind_check check (kind in (
  'estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'lancamento', 'aquisicao', 'roadmap'));

-- Aceite automático do escopo pela execução da fase de produto do fluxo de criação. A autoridade
-- vem do mandato de criação concedido pelo titular, com 'build.auto' e o teto da construção.
create function public.auto_accept_build_spec(p_tenant uuid, p_run uuid, p_worker text, p_spec uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; m public.mandates%rowtype; s public.build_specs%rowtype; v_cap bigint; a jsonb; v_run uuid;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' or r.phase <> 'building' then raise exception 'run_not_pipeline_building' using errcode = '42501'; end if;
  select * into m from public.mandates where tenant_id = p_tenant and id = r.mandate_id;
  if not ((m.scope -> 'tools') ? 'build.auto') then return jsonb_build_object('status', 'manual'); end if;
  select * into s from public.build_specs where tenant_id = p_tenant and id = p_spec and company_id = r.company_id;
  if not found then raise exception 'spec_not_found' using errcode = 'P0002'; end if;
  if s.status <> 'proposto' then return jsonb_build_object('status', 'ja_aceito'); end if;
  v_cap := coalesce((m.scope ->> 'build_cap_micros')::bigint, 0);
  if v_cap < 0 or v_cap > 2000000 then raise exception 'build_cap_out_of_range' using errcode = '22023'; end if;
  -- Lacunas fora do T1 continuam listadas no escopo e na apresentação; o início autorizou construir o que é possível.
  a := public.accept_build_spec(m.granted_by, p_tenant, p_spec, true, 'USD', v_cap, least(m.valid_until, now() + interval '7 days'));
  v_run := public.enqueue_build_run(m.granted_by, p_tenant, r.company_id, (a ->> 'mandate_id')::uuid, 'building', 'auto-construir:' || p_spec, null);
  perform app_private.audit(p_tenant, p_worker, 'build.auto_accept', 'ok', jsonb_build_object('spec_id', p_spec, 'run_id', v_run, 'cap_micros', v_cap));
  return jsonb_build_object('status', 'aceito', 'build_run_id', v_run, 'mandate_id', a ->> 'mandate_id');
end;
$$;

-- Prévia automática quando a construção passou nos testes (mesma autorização do início).
create function public.auto_request_preview(p_tenant uuid, p_run uuid, p_worker text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; m public.mandates%rowtype; b public.builds%rowtype; bm public.mandates%rowtype; v_run uuid;
begin
  r := app_private.run_held(p_tenant, p_run, p_worker);
  if r.purpose <> 'pipeline' or r.phase <> 'reviewing' then raise exception 'run_not_pipeline_reviewing' using errcode = '42501'; end if;
  select * into m from public.mandates where tenant_id = p_tenant and id = r.mandate_id;
  if not ((m.scope -> 'tools') ? 'build.auto') then return jsonb_build_object('status', 'manual'); end if;
  select * into b from public.builds where tenant_id = p_tenant and company_id = r.company_id order by version desc limit 1;
  if not found or b.status <> 'aprovado_nos_testes' then return jsonb_build_object('status', 'sem_build_aprovado'); end if;
  if exists (select 1 from public.previews p where p.build_id = b.id and p.status = 'ativa' and p.expires_at > now()) then
    return jsonb_build_object('status', 'previa_ativa');
  end if;
  select * into bm from public.mandates where tenant_id = p_tenant and company_id = r.company_id and purpose = 'build' and status = 'active'
    and valid_until > now() order by granted_at desc limit 1;
  if not found then return jsonb_build_object('status', 'sem_mandato_de_construcao'); end if;
  v_run := public.enqueue_build_run(m.granted_by, p_tenant, r.company_id, bm.id, 'reviewing', 'auto-previa:' || b.id, jsonb_build_object('buildId', b.id));
  return jsonb_build_object('status', 'pedida', 'run_id', v_run, 'build_id', b.id);
end;
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('auto_accept_build_spec', 'auto_request_preview')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- Mandato de laboratório (D33) agora também pode autorizar construir e abrir a prévia (build.auto),
-- com teto próprio da construção na sandbox (até US$ 2).
drop function public.grant_lab_creation_mandate(uuid, uuid, uuid, jsonb, bigint, timestamptz);
create function public.grant_lab_creation_mandate(p_actor uuid, p_tenant uuid, p_company uuid, p_tools jsonb, p_cap_micros bigint,
  p_valid_until timestamptz, p_build_cap_micros bigint default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform app_private.require_synthetic(p_tenant, p_company);
  if jsonb_typeof(p_tools) <> 'array' or exists (select 1 from jsonb_array_elements_text(p_tools) t
      where t not in ('model.generate', 'research.web_search', 'research.web_fetch', 'decision.delegate', 'build.auto')) then
    raise exception 'lab_tool_not_allowed' using errcode = '42501';
  end if;
  if p_cap_micros < 0 or p_cap_micros > 20000000 then raise exception 'lab_cap_out_of_range' using errcode = '22023'; end if;
  if p_build_cap_micros < 0 or p_build_cap_micros > 2000000 then raise exception 'build_cap_out_of_range' using errcode = '22023'; end if;
  if p_valid_until > now() + interval '2 days' then raise exception 'lab_validity_out_of_range' using errcode = '22023'; end if;
  v := public.grant_mandate(p_actor, p_tenant, p_company, 'autonomo', null,
    jsonb_build_object('phases', '["discovery","research","naming","branding","copy","building","reviewing"]'::jsonb, 'tools', p_tools,
      'laboratorio', true, 'build_cap_micros', p_build_cap_micros),
    'USD', p_cap_micros, p_valid_until);
  perform app_private.audit(p_tenant, p_actor::text, 'mandate.lab_creation', 'ok', jsonb_build_object('mandate_id', v, 'company_id', p_company,
    'cap_micros', p_cap_micros, 'build_cap_micros', p_build_cap_micros));
  return v;
end;
$$;
revoke all on function public.grant_lab_creation_mandate(uuid, uuid, uuid, jsonb, bigint, timestamptz, bigint) from public, anon, authenticated;
grant execute on function public.grant_lab_creation_mandate(uuid, uuid, uuid, jsonb, bigint, timestamptz, bigint) to service_role;
