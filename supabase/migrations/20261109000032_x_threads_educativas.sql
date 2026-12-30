-- Threads educativas no X (fundador, 09/11/2026): até 5 threads por dia sobre IA e construção de negócios.
-- O diário de build in public e o Boletim Meteorológico Inútil param (pausados; o código do boletim sai do worker).
-- Cada tweet da thread é um post em social_posts (chave `thread:<chave>:<posição>`), com as mesmas travas.
alter table app_private.social_automations drop constraint social_automations_id_check;
alter table app_private.social_automations add constraint social_automations_id_check
  check (id in ('diario_dev', 'boletim_clima', 'threads_educativas'));

insert into app_private.social_automations (id, status, note) values
  ('threads_educativas', 'ativa', 'Threads educativas sobre IA (fundador, 09/11/2026): até 5 por dia, tweets encadeados na própria thread.')
on conflict (id) do nothing;

update app_private.social_automations
   set status = 'pausada', note = 'Desligado pelo fundador em 09/11/2026: o X passa a ter threads educativas.', updated_at = now(), updated_by = 'migracao:20261109000032'
 where id in ('diario_dev', 'boletim_clima');
