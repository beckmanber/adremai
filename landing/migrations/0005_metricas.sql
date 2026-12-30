-- Métricas agregadas da landing (docs/seo/analytics.md). Sem dado pessoal: nada de IP, e-mail,
-- agente do navegador ou endereço de origem completo. Uma linha por dia, evento, caminho e canal.
-- Eventos: visita, lista_pedido, lista_confirmada. Canal: categoria fechada (src/seo.js, CANAIS).
CREATE TABLE IF NOT EXISTS metricas_diarias (
  dia TEXT NOT NULL,
  evento TEXT NOT NULL CHECK (evento IN ('visita', 'lista_pedido', 'lista_confirmada')),
  caminho TEXT NOT NULL CHECK (length(caminho) <= 121),
  canal TEXT NOT NULL CHECK (canal IN ('busca_google', 'busca_outros', 'ia', 'social', 'interno', 'direto', 'campanha', 'outro')),
  total INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, evento, caminho, canal)
);
