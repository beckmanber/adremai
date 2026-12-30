-- D42 (04/11/2026, segunda revisão): o fundador criou o portfólio empresarial e gerou o token pelo painel do app
-- (login unificado). O token pode ser de dois tipos, detectados na conexão:
--  - 'instagram': token de usuário do Instagram (graph.instagram.com), válido por 60 dias e renovável
--    (refresh_access_token, depois de 24 h). Sem Página.
--  - 'facebook': token de Página ou de usuário do sistema (graph.facebook.com), com a Página ligada à conta.
-- A tabela continua com no máximo uma conta (id = 1) e o token segue cifrado (AES-256-GCM).

alter table app_private.ig_account drop constraint ig_account_facebook_page;
alter table app_private.ig_account drop constraint if exists ig_account_login_check;
alter table app_private.ig_account add constraint ig_account_login_check check (login in ('facebook', 'instagram'));
-- Pelo Facebook, a publicação usa a Página ligada; pelo Instagram, não há Página.
alter table app_private.ig_account add constraint ig_account_facebook_page check (login <> 'facebook' or page_id is not null);
