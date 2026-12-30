-- D30 (ADR 0012): backoffice do operador separado do workspace dos clientes.
--
-- Operadores da plataforma ficam numa tabela do schema privado: nenhum papel de cliente
-- (anon, authenticated) lê ou escreve nela, não há função pública de concessão e agentes
-- não têm ferramenta para isso (catálogo fechado, D24). Conceder é ato manual de quem
-- administra o banco (scripts/operator.mjs), registrado em audit_events pelo script.

create table app_private.platform_operators (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now(),
  note text check (char_length(note) <= 200)
);
revoke all on app_private.platform_operators from public, anon, authenticated;
