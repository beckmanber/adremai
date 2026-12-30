-- Estúdio (redesign de 25/11/2026): imagens e vídeos da empresa, compostos no navegador a partir do nome e da ideia
-- da empresa (ou da descrição do fundador), sem chamada de modelo e sem custo. O arquivo fica no banco, em
-- app_private (fora da API REST), apagado em cascata com a empresa e na exclusão de conta. Sem publicação: nenhuma
-- integração disponível hoje publica mídia de cliente (o X do cliente é texto na conta do Adremai, D43).

create table public.studio_pieces (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.workspaces (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  format text not null check (format in ('imagem', 'video')),
  title text not null check (char_length(title) between 1 and 250),
  direction text not null check (direction in ('automatica', 'descrita')),
  status text not null default 'processando' check (status in ('processando', 'pronta', 'falhou')),
  mime text check (mime in ('image/png', 'video/webm', 'video/mp4')),
  bytes int check (bytes between 1 and 4194304),
  created_by uuid,
  created_at timestamptz not null default now(),
  ready_at timestamptz
);
create index studio_pieces_company on public.studio_pieces (company_id, created_at desc);
alter table public.studio_pieces enable row level security;
revoke all on public.studio_pieces from public, anon, authenticated;
grant select on public.studio_pieces to authenticated;
create policy studio_pieces_read on public.studio_pieces for select to authenticated using ((select app_private.is_member(tenant_id)));

create table app_private.studio_files (
  piece_id uuid primary key references public.studio_pieces (id) on delete cascade,
  data bytea not null check (octet_length(data) between 1 and 4194304)
);
alter table app_private.studio_files enable row level security;
revoke all on app_private.studio_files from public, anon, authenticated;

-- Começa uma peça (titular). Teto por empresa: 40 peças guardadas (as que falharam não contam).
create function public.begin_studio_piece(p_actor uuid, p_tenant uuid, p_company uuid, p_format text, p_title text, p_direction text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  perform 1 from public.companies where tenant_id = p_tenant and id = p_company and archived_at is null for update;
  if not found then raise exception 'company_not_found' using errcode = 'P0002'; end if;
  -- Peça abandonada no meio do envio (aba fechada) deixa de contar depois de 10 minutos.
  update public.studio_pieces set status = 'falhou' where company_id = p_company and status = 'processando' and created_at < now() - interval '10 minutes';
  if (select count(*) from public.studio_pieces where company_id = p_company and status <> 'falhou') >= 40 then
    raise exception 'studio_full' using errcode = 'P0001';
  end if;
  insert into public.studio_pieces (tenant_id, company_id, format, title, direction, created_by)
  values (p_tenant, p_company, p_format, left(trim(p_title), 250), p_direction, p_actor) returning id into v_id;
  return v_id;
end;
$$;

-- Arquivo conferido pelo servidor (tipo pelos bytes, tamanho). Só a peça em processamento, da mesma empresa.
create function public.finish_studio_piece(p_actor uuid, p_tenant uuid, p_company uuid, p_piece uuid, p_mime text, p_data bytea)
returns void language plpgsql security definer set search_path = '' as $$
declare v_format text;
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  select format into v_format from public.studio_pieces where tenant_id = p_tenant and company_id = p_company and id = p_piece and status = 'processando' for update;
  if not found then raise exception 'studio_piece_not_processing' using errcode = 'P0001'; end if;
  if (v_format = 'imagem') <> (p_mime = 'image/png') then raise exception 'studio_type_mismatch' using errcode = '22023'; end if;
  insert into app_private.studio_files (piece_id, data) values (p_piece, p_data);
  update public.studio_pieces set status = 'pronta', mime = p_mime, bytes = octet_length(p_data), ready_at = now() where id = p_piece;
end;
$$;

create function public.fail_studio_piece(p_actor uuid, p_tenant uuid, p_company uuid, p_piece uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  update public.studio_pieces set status = 'falhou' where tenant_id = p_tenant and company_id = p_company and id = p_piece and status = 'processando';
end;
$$;

create function public.delete_studio_piece(p_actor uuid, p_tenant uuid, p_company uuid, p_piece uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner']);
  delete from public.studio_pieces where tenant_id = p_tenant and company_id = p_company and id = p_piece;
  return found;
end;
$$;

-- Bytes de uma peça pronta, para membros da empresa (o servidor confere a membership antes).
create function public.studio_file(p_actor uuid, p_tenant uuid, p_company uuid, p_piece uuid)
returns table (mime text, data bytea) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_role(p_tenant, p_actor, array['owner', 'member', 'viewer']);
  return query select p.mime, f.data from public.studio_pieces p join app_private.studio_files f on f.piece_id = p.id
    where p.tenant_id = p_tenant and p.company_id = p_company and p.id = p_piece and p.status = 'pronta';
end;
$$;

revoke all on function public.begin_studio_piece(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.finish_studio_piece(uuid, uuid, uuid, uuid, text, bytea) from public, anon, authenticated;
revoke all on function public.fail_studio_piece(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.delete_studio_piece(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.studio_file(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.begin_studio_piece(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.finish_studio_piece(uuid, uuid, uuid, uuid, text, bytea) to service_role;
grant execute on function public.fail_studio_piece(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.delete_studio_piece(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.studio_file(uuid, uuid, uuid, uuid) to service_role;
