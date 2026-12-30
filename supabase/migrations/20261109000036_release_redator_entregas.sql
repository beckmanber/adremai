-- D32 cumprido para o redator de entregas (09/11/2026, D44): avaliação real aprovada
-- (docs/evals/RELATORIO-REDATOR-ENTREGAS-2026-11-09.md) e ordem do fundador. Vale só para esta versão e este hash.
insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence)
values ('redator_entregas', '0.1.0', '1836d22815db7c1f762fa6c0fd0928ba2f2238ead86d4f85379006b6f10527e8',
  'docs/evals/RELATORIO-REDATOR-ENTREGAS-2026-11-09.md: 6/6 aprovadas, Sonnet 5.5, redator-entregas-20261109T2348.json')
on conflict do nothing;
