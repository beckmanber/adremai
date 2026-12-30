-- B4 (D32) para as economias do onboarding, fases 1 e 2 (ADR 0033 e 0036): avaliação real aprovada pelo
-- fundador em 28/11/2026 ("passou no nosso teste"), onboarding "Nivela" (fictícia), docs/evals/criacao-2026-11-28T1453.json:
-- 6/6 agentes aprovados, nenhuma síntese refeita, site aprovado nos testes da E2B e publicado; IA US$ 1,79.
-- Vale só para estas versões e estes hashes (instruções, critérios no prompt, modelo da síntese e da crítica, esforço),
-- que são o padrão sem variáveis CREATION_ECONOMIA_*. As versões de 14/11 (migração 038) continuam liberadas, para
-- voltar atrás com CREATION_ECONOMIA=0.
insert into app_private.agents_released (agent_id, agent_version, prompt_hash, evidence) values
  ('estrategista', '0.2.1+req.em', '15d888193640dd2bad96e73df693e43706db16efa097b1bc7822b114de2be3c0',
    'docs/evals/criacao-2026-11-28T1453.json: aprovada na 1ª síntese; aprovação do fundador em 28/11/2026'),
  ('pesquisador_mercado', '0.3.0+req.em', '39807231b7ec947163643144cbaf842a89b23fe9dc75a31901a16c11b3ce25ef',
    'docs/evals/criacao-2026-11-28T1453.json: aprovada na 1ª síntese, 1 rodada de pesquisa; aprovação do fundador em 28/11/2026'),
  ('criador_nomes', '0.2.1+req.haiku.em', '1648f4f0afe2004b14572199999c718d7b8b13ad0f9a6b5a01ea0ae28cfdd254',
    'docs/evals/criacao-2026-11-28T1453.json: aprovada na 1ª síntese (Haiku 5.5); aprovação do fundador em 28/11/2026'),
  ('designer_marca', '0.4.2+req.haiku.em', '5c9262f1487f52d2774f85f74bc9995ed2ba26a090c0b85e2417af0dd7fb3917',
    'docs/evals/criacao-2026-11-28T1453.json: aprovada na 1ª síntese (Haiku 5.5); aprovação do fundador em 28/11/2026'),
  ('redator', '0.3.2+req.haiku.em', 'e6629a9b837879aaa2a80497a88260bb5faabb25f361675649a69141120ea1c0',
    'docs/evals/criacao-2026-11-28T1453.json: 3 partes aprovadas sem refazer (Haiku 5.5); aprovação do fundador em 28/11/2026'),
  ('diretor_site', '0.2.7+critica-haiku.em', 'f348bdd49f28ab9982baa5260decf1b7a46e910ae336893859609d490943cd2d',
    'docs/evals/criacao-2026-11-28T1453.json: site aprovado nos testes da E2B e publicado; crítica visual (Haiku) reprovada com correção feita; aprovação do fundador em 28/11/2026')
on conflict do nothing;
