import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    globalSetup: ["./tests/support/global-setup.ts"],
    include: ["tests/**/*.test.ts"],
    exclude: ["**/node_modules/**", ...(process.env.CAMPAIGN_MEDIA === "1" ? [] : ["tests/unit/youtube-*.test.ts"])],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // No banco real compartilhado, arquivos em série (estado global: conta de plataforma, outbox).
    fileParallelism: !process.env.TEST_DATABASE_URL,
  },
});
