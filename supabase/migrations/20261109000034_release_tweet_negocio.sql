-- D32 cumprido para o redator de tweets sobre empresas (09/11/2026): avaliação real aprovada
-- (docs/evals/RELATORIO-TWEET-NEGOCIO-2026-11-09.md) e ordem do fundador. Vale só para esta versão e este hash.
insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence)
values ('redator_tweet_negocio', '0.1.0', 'd1f7dad00d96824afc522c369f4e7f2efdb3ca318927d5833f35eacfa30f4dd2',
  'docs/evals/RELATORIO-TWEET-NEGOCIO-2026-11-09.md: 6/6 aprovados, Sonnet 5.5, tweet-negocio-20261109T2336.json')
on conflict do nothing;
