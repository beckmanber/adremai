-- D42 (04/11/2026, terceira revisão): no portfólio do fundador, a conta do Instagram é ativo direto do
-- portfólio, atribuído ao usuário do sistema, SEM Página do Facebook. O token do usuário do sistema
-- (graph.facebook.com, sem expiração) alcança a conta por `assigned_instagram_accounts` e publica nela.
-- A Página deixa de ser obrigatória também no login do Facebook.

alter table app_private.ig_account drop constraint ig_account_facebook_page;
