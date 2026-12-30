// Ponto de entrada do app T1. Configuração em config/; dados em DATA_DIR (SQLite).
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./lib/app.mjs";
import { loadConfig } from "./lib/config.mjs";

const dir = dirname(fileURLToPath(import.meta.url));
const { site, matrix, design } = loadConfig(dir);
const dataDir = process.env.DATA_DIR ?? join(dir, "data");
mkdirSync(dataDir, { recursive: true });

const app = createApp({
  dir, site, matrix, design,
  dbPath: join(dataDir, "app.db"),
  setupToken: process.env.ADMIN_SETUP_TOKEN || null,
  https: process.env.HTTPS === "1",
  secret: process.env.APP_SECRET || randomBytes(32).toString("hex"),
});

app.purge();
setInterval(() => app.purge(), 3600_000).unref();

const port = Number(process.env.PORT ?? 3000);
const server = createServer(app.handler);
// Conexões lentas ou abusivas (slowloris, muitos cabeçalhos, conexão eterna) não seguram o servidor.
Object.assign(server, { headersTimeout: 10_000, requestTimeout: 20_000, keepAliveTimeout: 5_000, maxHeadersCount: 80, maxRequestsPerSocket: 200 });
server.on("clientError", (_err, socket) => { if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); else socket.destroy(); });
server.listen(port, () => console.log(`app ouvindo na porta ${port}`));
