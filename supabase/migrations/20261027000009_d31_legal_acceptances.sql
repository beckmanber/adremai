-- D31: aceite dos Termos de Uso e ciência da Política de Privacidade, por versão.
-- Prova de contratação (CDC, Marco Civil) e de transparência (LGPD art. 9º). Append-only:
-- uma nova versão gera um novo aceite; nada é apagado ou reescrito.

create table public.legal_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  document text not null check (document in ('termos', 'privacidade', 'uso-aceitavel', 'tratamento-de-dados')),
  version text not null check (version ~ '^[0-9]+\.[0-9]+$'),
  context text not null check (context in ('inicio_empresa')),
  accepted_at timestamptz not null default now(),
  unique (user_id, document, version)
);
create trigger legal_acceptances_append_only before update or delete on public.legal_acceptances
  for each row execute function app_private.forbid_mutation();

alter table public.legal_acceptances enable row level security;
revoke all on public.legal_acceptances from anon, authenticated;
grant select on public.legal_acceptances to authenticated;
create policy legal_acceptances_read on public.legal_acceptances for select to authenticated using (user_id = (select auth.uid()));

-- Registra o aceite das versões apresentadas; repetir a mesma versão não duplica.
create function public.record_legal_acceptance(p_actor uuid, p_items jsonb, p_context text)
returns int language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'invalid_acceptance' using errcode = '22023'; end if;
  insert into public.legal_acceptances (user_id, document, version, context)
  select p_actor, x->>'document', x->>'version', p_context from jsonb_array_elements(p_items) x
  on conflict (user_id, document, version) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.record_legal_acceptance(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_legal_acceptance(uuid, jsonb, text) to service_role;
