-- D41 (02/11/2026): agente de site. Entrega nova "design" (plano, revisão e site em HTML/CSS restritos,
-- ou o registro de que o design próprio não passou nos critérios e o site usa o tema padrão). Só aditiva.
alter table public.artifacts drop constraint artifacts_kind_check;
alter table public.artifacts add constraint artifacts_kind_check check (kind in (
  'estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'lancamento', 'aquisicao', 'roadmap', 'perfil', 'missao', 'design'));
