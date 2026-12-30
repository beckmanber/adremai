-- Storage privado de artefatos: caminho obrigatório "<tenant_id>/<company_id>/...".
-- Leitura por membership; escrita somente pelo backend (service_role).

insert into storage.buckets (id, name, public)
values ('artifacts', 'artifacts', false)
on conflict (id) do nothing;

create policy artifacts_tenant_read on storage.objects for select to authenticated
using (
  bucket_id = 'artifacts'
  and (storage.foldername(name))[1] in (
    select m.tenant_id::text from public.memberships m where m.user_id = (select auth.uid())
  )
);
