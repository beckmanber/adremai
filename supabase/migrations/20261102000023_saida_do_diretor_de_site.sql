-- D41 (02/11/2026): o diretor de site devolve plano, revisão e o site inteiro (HTML + CSS) numa resposta,
-- com raciocínio adaptativo contando como saída. O limite de sanidade sobe de 32 mil para 64 mil tokens;
-- o gasto continua limitado pela reserva do pior caso e pelos tetos (agente, mandato, conta, global).
alter table public.agent_runs drop constraint agent_runs_max_output_tokens_check;
alter table public.agent_runs add constraint agent_runs_max_output_tokens_check check (max_output_tokens between 1 and 64000);
