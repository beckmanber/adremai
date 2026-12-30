-- Limite de envios por caixa de entrada (20/11/2026, teste de ataque à landing).
-- Antes, cada grafia contava sozinha: vitima+1@gmail.com, v.itima@gmail.com… recebiam 3 pedidos cada,
-- e um atacante podia lotar a caixa de alguém com e-mails do Adremai. email_canonico é a caixa real
-- (sem "+etiqueta"; no Gmail, sem pontos e googlemail = gmail). Serve só para limitar envios.
ALTER TABLE inscricoes ADD COLUMN email_canonico TEXT;

-- Preenche as linhas já existentes com a mesma regra de caixaCanonica() em src/worker.js.
UPDATE inscricoes SET email_canonico = (
  WITH p AS (
    SELECT substr(email, 1, instr(email, '@') - 1) AS local_bruto,
           replace(substr(email, instr(email, '@') + 1), 'googlemail.com', 'gmail.com') AS dominio
  ), q AS (
    SELECT CASE WHEN instr(local_bruto, '+') > 0 THEN substr(local_bruto, 1, instr(local_bruto, '+') - 1) ELSE local_bruto END AS local_sem_tag,
           dominio
    FROM p
  )
  SELECT CASE WHEN dominio = 'gmail.com' THEN replace(local_sem_tag, '.', '') ELSE local_sem_tag END || '@' || dominio FROM q
);

CREATE INDEX inscricoes_caixa ON inscricoes (email_canonico);
