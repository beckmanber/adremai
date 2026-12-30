-- D40 (02/11/2026, ADR 0018): documentos editoriais. Entregas novas montadas pelo código na fase de
-- revisão a partir das entregas aceitas: Perfil da empresa e Missão. Só aditiva.
alter table public.artifacts drop constraint artifacts_kind_check;
alter table public.artifacts add constraint artifacts_kind_check check (kind in (
  'estrategia', 'pesquisa', 'nome', 'marca', 'voz_textos', 'produto', 'lancamento', 'aquisicao', 'roadmap', 'perfil', 'missao'));
