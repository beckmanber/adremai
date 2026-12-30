-- D42 (05/11/2026, pedido do fundador): todo dia um Reel de manhã (07h–09h) e um carrossel à noite (18h–20h),
-- America/Sao_Paulo. Cada dia passa a ter dois conteúdos (slot "manha" e "noite"), cada um com o seu formato.
-- O conteúdo pode ser preparado no computador do fundador (Claude Code, sem custo de API) e entrar aqui
-- já "pronto"; se não estiver pronto na janela de geração, a rotina gera pela API paga (plano B).

alter table app_private.content_items
  add column slot text not null default 'manha' check (slot in ('manha', 'noite')),
  add column formato text not null default 'reel' check (formato in ('reel', 'carrossel'));
alter table app_private.content_items drop constraint content_items_slot_date_key;
alter table app_private.content_items add constraint content_items_dia_horario unique (slot_date, slot);

alter table app_private.content_settings
  add column evening_time time not null default '19:00';
-- Janelas pedidas: manhã 07h–09h (publica às 08:00) e noite 18h–20h (publica às 19:00).
update app_private.content_settings set publish_time = '08:00', lead_hours = 4 where id = 1;
