-- Lista de pré-lançamento do Adremai. Só o necessário: e-mail, quando entrou,
-- de onde veio e qual versão do aviso de uso o visitante viu. Sem IP, sem user agent.
CREATE TABLE IF NOT EXISTS inscricoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) BETWEEN 6 AND 254),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  origem TEXT NOT NULL CHECK (origem IN ('dialogo', 'pagina')),
  aviso_versao TEXT NOT NULL
);
