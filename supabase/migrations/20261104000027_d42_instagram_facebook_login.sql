-- D42 (04/11/2026, revisão): a conta do Instagram da marca passa a ser autenticada pelo Facebook Login
-- (Instagram API com login do Facebook, graph.facebook.com). O login do Instagram não pode ser configurado
-- em apps novos e o Unified Login com usuário do sistema exige portfólio empresarial, indisponível para o
-- fundador. Guardamos o token da PÁGINA ligada à conta profissional (sem data de expiração segundo a Meta),
-- cifrado como antes, mais o que é preciso para identificar a conta e monitorar a validade.

alter table app_private.ig_account
  add column login text not null default 'facebook' check (login = 'facebook'),
  add column page_id text check (page_id ~ '^\d{5,30}$'),
  add column page_name text check (char_length(page_name) <= 120),
  -- Validade informada pelo debug_token da Meta: expiração do token (null = não expira) e do acesso aos dados.
  add column data_access_expires_at timestamptz,
  add column scopes text[] not null default '{}',
  add column checked_at timestamptz;

-- Publicar pelo login do Facebook exige a Página ligada à conta (a tabela está vazia: nenhuma conta foi conectada antes).
alter table app_private.ig_account add constraint ig_account_facebook_page check (page_id is not null);
