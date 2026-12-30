-- Revisão de segurança (29/10/2026): limite de taxa compartilhado entre instâncias.
-- O limite em memória do processo não vale com várias instâncias (Vercel cria uma por requisição
-- concorrente): cada uma tinha o próprio contador. Aqui o contador fica no banco, numa janela fixa
-- por chave, com incremento atômico (insert ... on conflict). Só o servidor chama; usuário não lê
-- nem escreve a tabela.

create table app_private.rate_limits (
  key text not null check (char_length(key) between 1 and 200),
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
revoke all on app_private.rate_limits from public, anon, authenticated;

-- Conta um acesso na janela atual e diz se passou do limite. A chave já inclui o tamanho da janela
-- (o servidor monta `usuario:rota:segundos`), então janelas diferentes não se misturam.
create function public.hit_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz; v_hits int;
begin
  if p_key is null or char_length(p_key) not between 1 and 200 then raise exception 'invalid_rate_key' using errcode = '22023'; end if;
  if p_limit not between 1 and 100000 or p_window_seconds not between 1 and 86400 then
    raise exception 'invalid_rate_limit' using errcode = '22023';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into app_private.rate_limits as r (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  -- Limpeza oportunista das janelas vencidas (a maior janela é de um dia).
  if random() < 0.01 then
    delete from app_private.rate_limits where window_start < now() - interval '2 days';
  end if;
  return v_hits > p_limit;
end;
$$;

revoke all on function public.hit_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, int, int) to service_role;
