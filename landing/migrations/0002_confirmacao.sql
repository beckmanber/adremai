-- Registro do e-mail de confirmação: id devolvido pelo Resend e quando saiu. Nulo = ainda não enviado.
ALTER TABLE inscricoes ADD COLUMN confirmacao_id TEXT;
ALTER TABLE inscricoes ADD COLUMN confirmacao_em TEXT;
