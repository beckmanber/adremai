# Site com captação de pedidos (tipo T1, gerado pela Adremai)

- `npm start`: inicia o servidor (variáveis: `PORT`, `DATA_DIR`, `ADMIN_SETUP_TOKEN` para o primeiro acesso ao painel, `APP_SECRET`, `HTTPS=1` atrás de proxy HTTPS).
- `npm test`: testes do app (node:test).
- `npm run verify`: verificações funcionais e de conformidade contra um servidor em execução (`BASE_URL`).

Sem dependências externas: Node.js ≥ 22.5 com SQLite embutido. Configuração e conteúdo em `config/`; matriz de dados em `config/data-matrix.json`, da qual a política de privacidade é gerada. Documentos jurídicos são **rascunhos** até revisão profissional. Procedimento de incidente: `INCIDENTES.md`.
