import { existsSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { defaultGateway } from "../ai/providers";
import { PgControlDb } from "../control/db";
import { openInstagram } from "../integrations/instagram/account";
import type { GenerationDeps } from "./pipeline";
import { narrationConfig } from "./narration";
import { probeVideo, renderCarousel, renderReel } from "./render";
import { SAMPLE_SCRIPT } from "./sample";
import { SIGNED_URL_SECONDS, supabaseMediaStore } from "./storage";
import type { PublishDeps } from "./publish";
import { getSettings } from "./store";

// Montagem das dependências no worker (Trigger.dev ou laboratório local). IA real só com
// ADREMAI_CONTENT_MODE=real (separado do modo geral do app, como o laboratório de agentes), chave e
// teto global de IA real no banco; sem isso, o roteiro é o de referência marcado como SIMULADO, que
// nunca é publicado.

function contentMode(env: NodeJS.ProcessEnv = process.env) {
  return env.ADREMAI_CONTENT_MODE === "real" ? "real" : "mock";
}

/** Bundle das composições: pasta gerada no deploy (videos/build) ou a entrada local do Remotion. */
export async function serveUrl(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  if (env.CONTENT_REMOTION_SERVE_URL) return env.CONTENT_REMOTION_SERVE_URL;
  const built = join(process.cwd(), "videos", "build");
  if (existsSync(join(built, "index.html"))) return built;
  // Desenvolvimento: empacota na hora (webpack); no worker de produção o bundle vem pronto no deploy.
  const { bundle } = await import("@remotion/bundler");
  return bundle({ entryPoint: join(process.cwd(), "videos", "src", "index.ts"), publicDir: join(process.cwd(), "videos", "public") });
}

export async function generationDeps(pool: pg.Pool, workerId: string, env: NodeJS.ProcessEnv = process.env): Promise<GenerationDeps> {
  const gw = defaultGateway({ ...env, ADREMAI_PROVIDER_MODE: contentMode(env) });
  return {
    pool,
    gateway: { ...gw, db: new PgControlDb(pool) },
    workerId,
    render: renderReel,
    renderCarousel,
    probe: probeVideo,
    store: supabaseMediaStore(env),
    serveUrl: await serveUrl(env),
    narration: narrationConfig(env),
    // Simulação: roteiro de referência no pilar pedido (nunca publicado: item fica marcado como simulado).
    simulated: (input) => ({ ...SAMPLE_SCRIPT, pilar: input.pillar }),
  };
}

export async function publishDeps(pool: pg.Pool, env: NodeJS.ProcessEnv = process.env): Promise<PublishDeps | null> {
  const ig = await openInstagram(pool, env);
  if (!ig) return null;
  const store = supabaseMediaStore(env);
  const grace = (await getSettings(pool)).graceMinutes;
  return {
    pool,
    ig: ig.port,
    signedUrls: async (item) => item.formato === "carrossel"
      ? { imageUrls: await Promise.all((item.files.slides ?? []).map((p) => store.signedUrl(p, SIGNED_URL_SECONDS))) }
      : {
        videoUrl: await store.signedUrl(item.files.video!, SIGNED_URL_SECONDS),
        coverUrl: item.files.cover ? await store.signedUrl(item.files.cover, SIGNED_URL_SECONDS) : undefined,
      },
    deadline: (item) => new Date(new Date(item.scheduled_at).getTime() + grace * 60_000),
  };
}
