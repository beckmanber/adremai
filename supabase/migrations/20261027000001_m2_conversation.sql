-- Adremai M2 — conversa, decisões, entregas versionadas e manifesto de prontidão.
-- Mesmo padrão do M1: escrita somente por funções server-only (service_role),
-- com o ator derivado da sessão pelo backend; leitura por RLS via membership.

-- ---------------------------------------------------------------------------
-- Conversa (uma por empresa) e mensagens append-only
-- ---------------------------------------------------------------------------

create table public.conversation_threads (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade
);

create table public.messages (
  tenant_id uuid not null,
  thread_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  role text not null check (role in ('fundador', 'cofundadora', 'sistema')),
  author_id uuid references auth.users (id),
  kind text not null default 'texto' check (kind in ('texto', 'status', 'decisao', 'alerta')),
  body text not null check (char_length(body) between 1 and 8000),
  refs jsonb not null default '{}'::jsonb,
  -- Conteúdo de agente simulado nunca conta como entrega real (AC18).
  simulated boolean not null default false,
  -- Idempotência: reenvio do navegador ou retry de worker não duplica mensagem.
  dedupe_key text check (char_length(dedupe_key) between 1 and 200),
  run_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (thread_id, dedupe_key),
  foreign key (tenant_id, thread_id) references public.conversation_threads (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  check (role <> 'fundador' or (author_id is not null and not simulated))
);
create index messages_thread_seq_idx on public.messages (tenant_id, thread_id, seq);

create trigger messages_append_only before update or delete on public.messages
  for each row execute function app_private.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Decisões versionadas (contexto da empresa)
-- ---------------------------------------------------------------------------

create table public.decision_records (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  topic text not null check (topic in ('ideia', 'publico', 'oferta', 'nome', 'direcao_visual', 'voz')),
  version int not null check (version > 0),
  value text not null check (char_length(value) between 1 and 2000),
  rationale text check (char_length(rationale) <= 4000),
  decided_by_kind text not null check (decided_by_kind in ('fundador', 'cofundadora_delegada')),
  decided_by uuid references auth.users (id),
  mandate_id uuid,
  run_id uuid,
  status text not null default 'vigente' check (status in ('vigente', 'substituida')),
  superseded_at timestamptz,
  source_message_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, topic, version),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, mandate_id) references public.mandates (tenant_id, id),
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  foreign key (tenant_id, source_message_id) references public.messages (tenant_id, id),
  check ((decided_by_kind = 'fundador') = (decided_by is not null)),
  check (decided_by_kind <> 'cofundadora_delegada' or (mandate_id is not null and run_id is not null))
);
create unique index decision_records_one_current_idx on public.decision_records (company_id, topic) where status = 'vigente';

-- ---------------------------------------------------------------------------
-- Entregas versionadas e dependências (§8, AC26)
-- ---------------------------------------------------------------------------

create table public.artifacts (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'lancamento', 'aquisicao')),
  version int not null check (version > 0),
  title text not null check (char_length(title) between 1 and 200),
  summary text not null check (char_length(summary) between 1 and 4000),
  content jsonb not null default '{}'::jsonb,
  status text not null default 'valido' check (status in ('valido', 'obsoleto')),
  obsolete_reason jsonb,
  simulated boolean not null,
  run_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id, kind, version),
  -- Retry do mesmo passo devolve a mesma entrega (AC12).
  unique (run_id, kind),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade,
  foreign key (tenant_id, run_id) references public.runs (tenant_id, id),
  check ((status = 'obsoleto') = (obsolete_reason is not null))
);
create index artifacts_company_idx on public.artifacts (tenant_id, company_id, kind, version desc);

create table public.artifact_dependencies (
  tenant_id uuid not null,
  id bigint generated always as identity primary key,
  artifact_id uuid not null,
  depends_on_decision uuid,
  depends_on_artifact uuid,
  foreign key (tenant_id, artifact_id) references public.artifacts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, depends_on_decision) references public.decision_records (tenant_id, id),
  foreign key (tenant_id, depends_on_artifact) references public.artifacts (tenant_id, id),
  check (num_nonnulls(depends_on_decision, depends_on_artifact) = 1),
  unique (artifact_id, depends_on_decision),
  unique (artifact_id, depends_on_artifact)
);
create index artifact_dependencies_decision_idx on public.artifact_dependencies (tenant_id, depends_on_decision);
create index artifact_dependencies_artifact_idx on public.artifact_dependencies (tenant_id, depends_on_artifact);

-- ---------------------------------------------------------------------------
-- Manifesto de prontidão (§4.1, AC27)
-- ---------------------------------------------------------------------------

create table public.readiness_manifests (
  tenant_id uuid not null,
  company_id uuid not null,
  id uuid primary key default gen_random_uuid(),
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (company_id),
  foreign key (tenant_id, company_id) references public.companies (tenant_id, id) on delete cascade
);

create table public.readiness_items (
  tenant_id uuid not null,
  manifest_id uuid not null,
  key text not null check (key in (
    'estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'lancamento', 'aquisicao')),
  position int not null,
  label text not null,
  essential boolean not null default true,
  state text not null default 'pendente' check (state in (
    'pendente', 'em_producao', 'em_revisao', 'aprovado', 'bloqueado', 'nao_aplicavel')),
  justification text check (char_length(justification) <= 1000),
  artifact_id uuid,
  evidence jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (manifest_id, key),
  foreign key (tenant_id, manifest_id) references public.readiness_manifests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, artifact_id) references public.artifacts (tenant_id, id),
  check (state <> 'nao_aplicavel' or char_length(coalesce(justification, '')) >= 10),
  check (state <> 'bloqueado' or justification is not null),
  -- Pacote mínimo do §4.1: estes itens não podem ser dispensados.
  check (state <> 'nao_aplicavel' or key not in ('estrategia', 'nome', 'marca', 'voz_textos', 'produto'))
);

-- ---------------------------------------------------------------------------
-- Funções internas
-- ---------------------------------------------------------------------------

-- Tipos de entrega diretamente afetados por cada tópico de decisão.
create function app_private.topic_dependent_kinds(p_topic text) returns text[]
language sql immutable as $$
  select case p_topic
    when 'ideia' then array['estrategia']
    when 'publico' then array['estrategia', 'aquisicao']
    when 'oferta' then array['estrategia', 'voz_textos', 'produto', 'aquisicao']
    when 'nome' then array['marca', 'voz_textos']
    when 'direcao_visual' then array['marca']
    when 'voz' then array['voz_textos']
    else array[]::text[]
  end;
$$;

-- Invalida as entregas afetadas por uma decisão nova e, transitivamente, tudo o que
-- depende delas. Itens do manifesto ligados a entregas obsoletas voltam a pendente.
create function app_private.invalidate_for_decision(p_tenant uuid, p_company uuid, p_topic text, p_previous uuid, p_new uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_out jsonb;
begin
  with recursive roots as (
    select a.id from public.artifacts a
    where a.tenant_id = p_tenant and a.company_id = p_company and a.status = 'valido'
      and a.kind = any (app_private.topic_dependent_kinds(p_topic))
    union
    select d.artifact_id from public.artifact_dependencies d
    where p_previous is not null and d.tenant_id = p_tenant and d.depends_on_decision = p_previous
  ), affected as (
    select id from roots
    union
    select d.artifact_id from public.artifact_dependencies d
    join affected f on d.depends_on_artifact = f.id
    where d.tenant_id = p_tenant
  ), upd as (
    update public.artifacts a
    set status = 'obsoleto',
        obsolete_reason = jsonb_build_object('topic', p_topic, 'decision_id', p_new, 'at', now())
    where a.tenant_id = p_tenant and a.company_id = p_company and a.status = 'valido'
      and a.id in (select id from affected)
    returning a.id, a.kind, a.version
  )
  select coalesce(jsonb_agg(jsonb_build_object('artifact_id', id, 'kind', kind, 'version', version) order by kind), '[]'::jsonb)
  into v_out from upd;

  update public.readiness_items i
  set state = 'pendente', updated_at = now(),
      evidence = i.evidence || jsonb_build_object('invalidado_por', jsonb_build_object('topic', p_topic, 'decision_id', p_new))
  from public.readiness_manifests m
  where m.id = i.manifest_id and m.tenant_id = p_tenant and m.company_id = p_company
    and i.artifact_id in (select (x ->> 'artifact_id')::uuid from jsonb_array_elements(v_out) x)
    and i.state <> 'nao_aplicavel';
  if jsonb_array_length(v_out) > 0 then
    update public.readiness_manifests set version = version + 1, updated_at = now()
    where tenant_id = p_tenant and company_id = p_company;
  end if;
  return v_out;
end;
$$;

create function app_private.insert_decision(
  p_tenant uuid, p_company uuid, p_topic text, p_value text, p_rationale text,
  p_kind text, p_actor uuid, p_mandate uuid, p_run uuid, p_source_message uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare prev public.decision_records%rowtype; v_id uuid; v_version int; v_invalidated jsonb;
begin
  -- Serializa decisões da mesma empresa.
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  select * into prev from public.decision_records
  where tenant_id = p_tenant and company_id = p_company and topic = p_topic and status = 'vigente';
  if found and prev.decided_by_kind = 'fundador' and p_kind = 'cofundadora_delegada' then
    -- Decisão do fundador prevalece: a cofundadora não a substitui por delegação.
    raise exception 'founder_decision_prevails' using errcode = '42501';
  end if;
  if found and prev.value = p_value then
    return jsonb_build_object('decision_id', prev.id, 'version', prev.version, 'unchanged', true, 'invalidated', '[]'::jsonb);
  end if;
  if found then
    update public.decision_records set status = 'substituida', superseded_at = now() where id = prev.id;
  end if;
  select coalesce(max(version), 0) + 1 into v_version from public.decision_records
  where tenant_id = p_tenant and company_id = p_company and topic = p_topic;
  insert into public.decision_records (tenant_id, company_id, topic, version, value, rationale, decided_by_kind,
    decided_by, mandate_id, run_id, source_message_id)
  values (p_tenant, p_company, p_topic, v_version, p_value, p_rationale, p_kind, p_actor, p_mandate, p_run, p_source_message)
  returning id into v_id;
  v_invalidated := app_private.invalidate_for_decision(p_tenant, p_company, p_topic, prev.id, v_id);
  perform app_private.audit(p_tenant, coalesce(p_actor::text, 'run:' || p_run::text), 'decision.record', 'ok',
    jsonb_build_object('decision_id', v_id, 'topic', p_topic, 'version', v_version, 'kind', p_kind,
      'invalidated', v_invalidated));
  return jsonb_build_object('decision_id', v_id, 'version', v_version, 'unchanged', false, 'invalidated', v_invalidated);
end;
$$;

-- ---------------------------------------------------------------------------
-- Funções de servidor
-- ---------------------------------------------------------------------------

-- Cria (ou devolve) a conversa e o manifesto da empresa. Idempotente.
create function public.start_conversation(p_actor uuid, p_tenant uuid, p_company uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_thread uuid; v_manifest uuid; v_created boolean := false;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.companies where tenant_id = p_tenant and id = p_company) then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  select id into v_thread from public.conversation_threads where tenant_id = p_tenant and company_id = p_company;
  if not found then
    insert into public.conversation_threads (tenant_id, company_id) values (p_tenant, p_company)
    on conflict (company_id) do nothing returning id into v_thread;
    if v_thread is null then
      select id into v_thread from public.conversation_threads where tenant_id = p_tenant and company_id = p_company;
    else
      v_created := true;
    end if;
  end if;
  select id into v_manifest from public.readiness_manifests where tenant_id = p_tenant and company_id = p_company;
  if not found then
    insert into public.readiness_manifests (tenant_id, company_id) values (p_tenant, p_company)
    on conflict (company_id) do nothing returning id into v_manifest;
    if v_manifest is not null then
      insert into public.readiness_items (tenant_id, manifest_id, key, position, label) values
        (p_tenant, v_manifest, 'estrategia', 1, 'Estratégia'),
        (p_tenant, v_manifest, 'pesquisa', 2, 'Pesquisa de mercado'),
        (p_tenant, v_manifest, 'nome', 3, 'Nome e triagem'),
        (p_tenant, v_manifest, 'marca', 4, 'Identidade visual'),
        (p_tenant, v_manifest, 'voz_textos', 5, 'Voz e textos'),
        (p_tenant, v_manifest, 'produto', 6, 'Produto ou site funcional'),
        (p_tenant, v_manifest, 'lancamento', 7, 'Lançamento e operação'),
        (p_tenant, v_manifest, 'aquisicao', 8, 'Aquisição');
    else
      select id into v_manifest from public.readiness_manifests where tenant_id = p_tenant and company_id = p_company;
    end if;
  end if;
  if v_created then
    perform app_private.audit(p_tenant, p_actor::text, 'conversation.start', 'ok',
      jsonb_build_object('company_id', p_company, 'thread_id', v_thread));
  end if;
  return jsonb_build_object('thread_id', v_thread, 'manifest_id', v_manifest, 'created', v_created);
end;
$$;

-- Mensagem do fundador. O ator vem da sessão (backend), nunca do corpo da requisição.
create function public.post_founder_message(p_actor uuid, p_tenant uuid, p_thread uuid, p_body text, p_dedupe text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_seq bigint;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.conversation_threads where tenant_id = p_tenant and id = p_thread) then
    raise exception 'thread_not_found' using errcode = 'P0002';
  end if;
  select id, seq into v_id, v_seq from public.messages where thread_id = p_thread and dedupe_key = p_dedupe;
  if found then return jsonb_build_object('message_id', v_id, 'seq', v_seq, 'replayed', true); end if;
  insert into public.messages (tenant_id, thread_id, role, author_id, kind, body, dedupe_key)
  values (p_tenant, p_thread, 'fundador', p_actor, 'texto', p_body, p_dedupe)
  returning id, seq into v_id, v_seq;
  return jsonb_build_object('message_id', v_id, 'seq', v_seq, 'replayed', false);
end;
$$;

-- Mensagem de sistema gerada pelo backend em nome de uma ação do fundador.
create function public.post_system_message(p_actor uuid, p_tenant uuid, p_thread uuid, p_kind text, p_body text,
  p_refs jsonb, p_simulated boolean, p_dedupe text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member']);
  if not exists (select 1 from public.conversation_threads where tenant_id = p_tenant and id = p_thread) then
    raise exception 'thread_not_found' using errcode = 'P0002';
  end if;
  insert into public.messages (tenant_id, thread_id, role, kind, body, refs, simulated, dedupe_key)
  values (p_tenant, p_thread, 'sistema', p_kind, p_body, coalesce(p_refs, '{}'::jsonb), p_simulated, p_dedupe)
  on conflict (thread_id, dedupe_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.messages where thread_id = p_thread and dedupe_key = p_dedupe;
  end if;
  return jsonb_build_object('message_id', v_id);
end;
$$;

-- Mensagem da cofundadora durante uma execução: a autoridade vem da run (lease válido).
create function public.post_agent_message(p_tenant uuid, p_run uuid, p_worker text, p_kind text, p_body text,
  p_refs jsonb, p_simulated boolean, p_dedupe text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_thread uuid; v_id uuid;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found or r.state <> 'running' or r.lease_owner is distinct from p_worker or r.lease_expires_at <= now() then
    raise exception 'run_not_held' using errcode = '42501';
  end if;
  select id into v_thread from public.conversation_threads where tenant_id = p_tenant and company_id = r.company_id;
  if not found then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  insert into public.messages (tenant_id, thread_id, role, kind, body, refs, simulated, dedupe_key, run_id)
  values (p_tenant, v_thread, 'cofundadora', p_kind, p_body, coalesce(p_refs, '{}'::jsonb), p_simulated, p_dedupe, p_run)
  on conflict (thread_id, dedupe_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.messages where thread_id = v_thread and dedupe_key = p_dedupe;
  end if;
  return jsonb_build_object('message_id', v_id);
end;
$$;

-- Decisão do fundador (owner). Substitui a vigente e invalida dependentes (AC26).
create function public.record_founder_decision(p_actor uuid, p_tenant uuid, p_company uuid, p_topic text,
  p_value text, p_rationale text, p_source_message uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  return app_private.insert_decision(p_tenant, p_company, p_topic, p_value, p_rationale,
    'fundador', p_actor, null, null, p_source_message);
end;
$$;

-- Decisão interna delegada à cofundadora. Exige run em execução e a ferramenta
-- 'decision.delegate' no escopo do mandato (o fundador escolheu delegar).
create function public.record_delegated_decision(p_tenant uuid, p_run uuid, p_worker text, p_topic text,
  p_value text, p_rationale text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_auth jsonb; r public.runs%rowtype;
begin
  v_auth := public.authorize_step(p_tenant, p_run, p_worker, 'decision.delegate', null);
  if not (v_auth ->> 'allowed')::boolean then
    return jsonb_build_object('denied', true, 'reason', v_auth ->> 'reason');
  end if;
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  return app_private.insert_decision(p_tenant, r.company_id, p_topic, p_value, p_rationale,
    'cofundadora_delegada', null, r.mandate_id, p_run, null);
end;
$$;

-- Registra uma entrega produzida por uma execução. Não aceita construir sobre
-- decisão substituída ou entrega obsoleta. Idempotente por (run, tipo).
create function public.record_artifact(p_tenant uuid, p_run uuid, p_worker text, p_kind text, p_title text,
  p_summary text, p_content jsonb, p_simulated boolean, p_decisions uuid[], p_artifacts uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype; v_id uuid; v_version int; v_bad int;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run;
  if not found or r.state <> 'running' or r.lease_owner is distinct from p_worker or r.lease_expires_at <= now() then
    raise exception 'run_not_held' using errcode = '42501';
  end if;
  select id, version into v_id, v_version from public.artifacts where run_id = p_run and kind = p_kind;
  if found then return jsonb_build_object('artifact_id', v_id, 'version', v_version, 'replayed', true); end if;

  select count(*) into v_bad from unnest(coalesce(p_decisions, array[]::uuid[])) d(id)
  where not exists (select 1 from public.decision_records x
    where x.tenant_id = p_tenant and x.company_id = r.company_id and x.id = d.id and x.status = 'vigente');
  if v_bad > 0 then raise exception 'dependency_not_current' using errcode = 'P0001'; end if;
  select count(*) into v_bad from unnest(coalesce(p_artifacts, array[]::uuid[])) d(id)
  where not exists (select 1 from public.artifacts x
    where x.tenant_id = p_tenant and x.company_id = r.company_id and x.id = d.id and x.status = 'valido');
  if v_bad > 0 then raise exception 'dependency_not_current' using errcode = 'P0001'; end if;

  perform 1 from public.companies where tenant_id = p_tenant and id = r.company_id for update;
  select coalesce(max(version), 0) + 1 into v_version from public.artifacts
  where tenant_id = p_tenant and company_id = r.company_id and kind = p_kind;
  insert into public.artifacts (tenant_id, company_id, kind, version, title, summary, content, simulated, run_id)
  values (p_tenant, r.company_id, p_kind, v_version, p_title, p_summary, coalesce(p_content, '{}'::jsonb), p_simulated, p_run)
  returning id into v_id;
  insert into public.artifact_dependencies (tenant_id, artifact_id, depends_on_decision)
  select p_tenant, v_id, d from unnest(coalesce(p_decisions, array[]::uuid[])) d;
  insert into public.artifact_dependencies (tenant_id, artifact_id, depends_on_artifact)
  select p_tenant, v_id, a from unnest(coalesce(p_artifacts, array[]::uuid[])) a;

  update public.readiness_items i set state = 'em_revisao', artifact_id = v_id, updated_at = now(),
    evidence = jsonb_build_object('artifact_version', v_version, 'simulated', p_simulated)
  from public.readiness_manifests m
  where m.id = i.manifest_id and m.tenant_id = p_tenant and m.company_id = r.company_id
    and i.key = p_kind and i.state <> 'nao_aplicavel';
  update public.readiness_manifests set version = version + 1, updated_at = now()
  where tenant_id = p_tenant and company_id = r.company_id;
  return jsonb_build_object('artifact_id', v_id, 'version', v_version, 'replayed', false);
end;
$$;

-- Fundador aprova a entrega em revisão, reabre ou declara não aplicável (com justificativa).
create function public.set_readiness_item(p_actor uuid, p_tenant uuid, p_company uuid, p_key text,
  p_state text, p_justification text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.readiness_items%rowtype; m uuid; a public.artifacts%rowtype;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if p_state not in ('aprovado', 'pendente', 'nao_aplicavel') then
    raise exception 'state_not_settable' using errcode = 'P0001';
  end if;
  select id into m from public.readiness_manifests where tenant_id = p_tenant and company_id = p_company;
  if not found then raise exception 'manifest_not_found' using errcode = 'P0002'; end if;
  select * into i from public.readiness_items where manifest_id = m and key = p_key for update;
  if not found then raise exception 'item_not_found' using errcode = 'P0002'; end if;
  if p_state = 'aprovado' then
    select * into a from public.artifacts where tenant_id = p_tenant and id = i.artifact_id;
    if not found or i.state <> 'em_revisao' then raise exception 'nothing_to_approve' using errcode = 'P0001'; end if;
    if a.status <> 'valido' then raise exception 'artifact_obsolete' using errcode = 'P0001'; end if;
  end if;
  update public.readiness_items set state = p_state,
    justification = case when p_state = 'nao_aplicavel' then p_justification else justification end,
    evidence = evidence || jsonb_build_object('decidido_por', p_actor, 'decidido_em', now()),
    updated_at = now()
  where manifest_id = m and key = p_key;
  update public.readiness_manifests set version = version + 1, updated_at = now() where id = m;
  perform app_private.audit(p_tenant, p_actor::text, 'readiness.set', 'ok',
    jsonb_build_object('company_id', p_company, 'key', p_key, 'state', p_state));
  return jsonb_build_object('key', p_key, 'state', p_state);
end;
$$;

-- Avaliação dos gates (§4.1). Security invoker: para usuários autenticados, a RLS
-- garante que só a própria empresa é visível; empresa alheia aparece como inexistente.
create function public.readiness_report(p_company uuid, p_gate text)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare v_tenant uuid; v_blockers jsonb := '[]'::jsonb; it record; v_scope text[];
begin
  if p_gate not in ('pronto_para_revisao', 'pronto_para_lancar', 'publicado_e_validado') then
    raise exception 'unknown_gate' using errcode = 'P0001';
  end if;
  select c.tenant_id into v_tenant from public.companies c where c.id = p_company;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  v_scope := case when p_gate = 'pronto_para_revisao'
    then array['estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'aquisicao']
    else array['estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'aquisicao', 'lancamento'] end;

  for it in
    select i.key, i.state, i.essential, a.status as artifact_status, a.simulated
    from public.readiness_items i
    join public.readiness_manifests m on m.id = i.manifest_id
    left join public.artifacts a on a.tenant_id = i.tenant_id and a.id = i.artifact_id
    where m.company_id = p_company and i.essential and i.key = any (v_scope)
    order by i.position
  loop
    if it.state = 'nao_aplicavel' then continue; end if;
    if it.state in ('pendente', 'em_producao', 'bloqueado') then
      v_blockers := v_blockers || jsonb_build_object('key', it.key, 'reason', it.state);
    elsif it.artifact_status is distinct from 'valido' then
      v_blockers := v_blockers || jsonb_build_object('key', it.key, 'reason', 'entrega_obsoleta_ou_ausente');
    elsif it.simulated then
      v_blockers := v_blockers || jsonb_build_object('key', it.key, 'reason', 'entrega_simulada');
    elsif p_gate <> 'pronto_para_revisao' and it.state <> 'aprovado' then
      v_blockers := v_blockers || jsonb_build_object('key', it.key, 'reason', 'aguardando_aprovacao_do_fundador');
    end if;
  end loop;

  if p_gate in ('pronto_para_lancar', 'publicado_e_validado') and not exists (
    select 1 from public.approvals ap where ap.company_id = p_company and ap.action = 'publish_release'
      and ap.status in ('approved', 'consumed')) then
    v_blockers := v_blockers || jsonb_build_object('key', 'lancamento', 'reason', 'autorizacao_de_lancamento_ausente');
  end if;
  if p_gate = 'publicado_e_validado' and not exists (
    select 1 from public.readiness_items i join public.readiness_manifests m on m.id = i.manifest_id
    where m.company_id = p_company and i.key = 'lancamento' and i.evidence ? 'verificado_em') then
    v_blockers := v_blockers || jsonb_build_object('key', 'lancamento', 'reason', 'publicacao_nao_verificada');
  end if;
  return jsonb_build_object('gate', p_gate, 'satisfied', jsonb_array_length(v_blockers) = 0, 'blockers', v_blockers);
end;
$$;

-- Tentativa de declarar um estado de prontidão (AC27): avalia o gate e audita.
create function public.claim_readiness(p_actor uuid, p_tenant uuid, p_company uuid, p_gate text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_report jsonb;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  if not exists (select 1 from public.companies where tenant_id = p_tenant and id = p_company) then
    raise exception 'company_not_found' using errcode = 'P0002';
  end if;
  v_report := public.readiness_report(p_company, p_gate);
  perform app_private.audit(p_tenant, p_actor::text, 'readiness.claim',
    case when (v_report ->> 'satisfied')::boolean then 'ok' else 'denied' end,
    jsonb_build_object('company_id', p_company) || v_report);
  return v_report;
end;
$$;

-- Cancelamento pedido para uma execução sem worker ativo (na fila, pausada ou com
-- lease expirado): ninguém chegaria a finalizá-la. Conclui em 'cancelled'.
create function public.finalize_abandoned_cancel(p_tenant uuid, p_run uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.runs%rowtype;
begin
  select * into r from public.runs where tenant_id = p_tenant and id = p_run for update;
  if not found or r.state <> 'cancel_requested' then return false; end if;
  if r.lease_owner is not null and r.lease_expires_at > now() then return false; end if;
  perform app_private.transition(p_tenant, p_run, r.version, 'cancelled', 'system:cancel_finalizer',
    jsonb_build_object('reason', 'no_active_worker'));
  return true;
end;
$$;

-- Negações que abortam com exceção (ex.: membership ausente) são auditadas aqui
-- pelo backend, numa transação separada da operação negada.
create function public.audit_denied(p_actor uuid, p_tenant uuid, p_action text, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events (tenant_id, actor, action, outcome, detail)
  select p_tenant, p_actor::text, p_action, 'denied', coalesce(p_detail, '{}'::jsonb)
  where p_tenant is null or exists (select 1 from public.workspaces w where w.id = p_tenant);
$$;

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['conversation_threads', 'messages', 'decision_records', 'artifacts',
    'artifact_dependencies', 'readiness_manifests', 'readiness_items']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select app_private.is_member(tenant_id)))',
      t || '_read', t);
  end loop;
end;
$$;

-- readiness_report é security invoker: precisa ler companies/approvals via RLS.
grant select on public.approvals to authenticated;
revoke all on function public.readiness_report(uuid, text) from public, anon;
grant execute on function public.readiness_report(uuid, text) to authenticated, service_role;

revoke all on all functions in schema app_private from public;
grant execute on function app_private.is_member(uuid) to authenticated;

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in ('start_conversation', 'post_founder_message', 'post_system_message', 'post_agent_message',
        'record_founder_decision', 'record_delegated_decision', 'record_artifact', 'set_readiness_item',
        'claim_readiness', 'audit_denied', 'finalize_abandoned_cancel')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;
