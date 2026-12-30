-- Perfil do fundador (configurações, aba Perfil): só o nome, mostrado no menu da conta.
-- Minimização: nada além do que a tela usa. Leitura pelo próprio usuário (RLS); escrita só pelo
-- servidor, pela função abaixo. Some com a conta (on delete cascade).

create table public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (full_name is null or char_length(full_name) between 1 and 120),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
grant select on public.user_profiles to authenticated;
create policy user_profiles_read on public.user_profiles for select to authenticated using (user_id = (select auth.uid()));

-- Grava o nome do próprio ator (p_actor vem da sessão verificada no servidor). Nome vazio apaga.
create function public.set_user_profile(p_actor uuid, p_full_name text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text := nullif(btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g')), '');
begin
  if p_actor is null then raise exception 'invalid_actor' using errcode = '22023'; end if;
  if v_name ~ '[[:cntrl:]]' then raise exception 'invalid_name' using errcode = '22023'; end if;
  insert into public.user_profiles (user_id, full_name, updated_at) values (p_actor, v_name, now())
  on conflict (user_id) do update set full_name = excluded.full_name, updated_at = now();
end;
$$;
revoke all on function public.set_user_profile(uuid, text) from public, anon, authenticated;
grant execute on function public.set_user_profile(uuid, text) to service_role;
