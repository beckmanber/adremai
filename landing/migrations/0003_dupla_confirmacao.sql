-- Dupla confirmação (18/11/2026). A tabela estava vazia em produção quando esta migração foi escrita
-- (conferido antes de aplicar), por isso é recriada em vez de alterada.
-- Só entra na lista quem clica no link do e-mail. Quem sai é apagado (DELETE), sem guardar o endereço.
-- Pendente não confirmado é apagado em 7 dias pela rotina diária do Worker.
DROP TABLE IF EXISTS inscricoes;

CREATE TABLE inscricoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) BETWEEN 6 AND 254),
  estado TEXT NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'confirmado')),
  origem TEXT NOT NULL CHECK (origem IN ('dialogo', 'pagina')),
  aviso_versao TEXT NOT NULL,                 -- texto ao lado do campo, na inscrição
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Pedido de confirmação: só o hash SHA-256 do link fica guardado.
  token_hash TEXT UNIQUE,
  token_expira_em TEXT,
  pedidos INTEGER NOT NULL DEFAULT 1 CHECK (pedidos BETWEEN 1 AND 3),
  ultimo_pedido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  pedido_email_id TEXT,                       -- id do Resend do último pedido enviado
  -- Confirmação: quando e com qual texto de consentimento (inclui a transferência internacional).
  confirmado_em TEXT,
  consentimento_versao TEXT,
  boas_vindas_id TEXT,
  CHECK ((estado = 'confirmado') = (confirmado_em IS NOT NULL))
);

CREATE INDEX inscricoes_pendentes ON inscricoes (estado, ultimo_pedido_em);
