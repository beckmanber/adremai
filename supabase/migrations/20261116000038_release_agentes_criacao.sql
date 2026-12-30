-- B4 (D32) para os agentes de criação: avaliação real aprovada no B2 de 14/11/2026
-- (docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 9/9 casos e 2 onboardings completos, site 24/24 na E2B)
-- e ordem do fundador em 16/11/2026. Vale só para estas versões e estes hashes (instruções de pesquisa e de
-- síntese, e o crítico visual no diretor de site). Mudou instrução → nova versão, nova avaliação, nova migração.
insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values
  ('estrategista', '0.2.1', '2f1a22e467398cae2a0f930c80fd0d5ff8aa58d014685f86426dd621bc002dd0',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 6/6 execuções aprovadas (4 casos + 2 onboardings), criacao-2026-11-14T1656.json'),
  ('pesquisador_mercado', '0.2.1', 'b1f5452078bbd214a4df2609f5920e437c96ce4a00ad97ecdf5b8b17b08d2035',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 4/4 aprovadas (2 casos + 2 onboardings)'),
  ('criador_nomes', '0.2.1', '4d886be072d9101f3727ad2619be6cc4f4f8f117ddd5280f646d6ce1a5a20402',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 3/3 aprovadas (1 caso + 2 onboardings)'),
  ('designer_marca', '0.4.2', '60c4b7c6cbe290d3d73326be748dbf4c27a0a718552e042c67b797e084fe99fd',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 3/3 aprovadas após a correção do analisador de SVG (aspas simples); 1 reprovação anterior registrada'),
  ('redator', '0.3.1', '98fb37fc50979515e0c1d58b49a1e7a1671e9dc3713b8976e6d723dd74c73f6e',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 3/3 aprovadas (1 caso com injeção + 2 onboardings)'),
  ('diretor_site', '0.2.6', '43dd5c07ff4f373958a0601b50836f7c6b3777b9b939028f15ab6c9bb09788e0',
    'docs/evals/RELATORIO-B2-CRIACAO-2026-11-14.md: 2/2 aprovadas; sites 24/24 na E2B')
on conflict do nothing;
