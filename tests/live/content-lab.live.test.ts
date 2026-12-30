import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { captionText, checkScript } from "@/lib/content/checks";
import { checkCover, checkVideo, videoFacts } from "@/lib/content/media";
import { narrationConfig, synthesize } from "@/lib/content/narration";
import { AI_VOICE_NOTICE, runGeneration } from "@/lib/content/pipeline";
import { probeVideo, renderCarousel, renderReel, rotationOf, type RenderInput } from "@/lib/content/render";
import { ReelScriptSchema } from "@/lib/content/script";
import { supabaseMediaStore } from "@/lib/content/storage";
import { SAMPLE_SCRIPT, SAMPLE_SCRIPT_2 } from "@/lib/content/sample";
import { audioOnsets, motionProfile } from "@/lib/content/motion";
import { buildTimeline } from "@/lib/content/timeline";
import { currentSlot, slotFor } from "@/lib/content/schedule";
import { anticipate, ensureItem, event, getItem, getSettings, history, scheduleOf, transition } from "@/lib/content/store";
import { BRAND, carouselCoverFor, COVER_THEMES, coverThemeFor, type CoverTheme } from "@/lib/content/brand";

/** Cor da capa do dia preparado (rodízio do feed); sem CONTENT_PREPARE, papel. */
/** CONTENT_COVER_THEME troca a cor quando o post sai fora do rodízio (ex.: espaço perdido publicado depois). */
const prepTheme = () => {
  const forced = process.env.CONTENT_COVER_THEME;
  if (forced && ([...COVER_THEMES, "vice"] as readonly string[]).includes(forced)) return forced as CoverTheme;
  const [d, s] = (process.env.CONTENT_PREPARE ?? "").split(":");
  return d && (s === "manha" || s === "noite") ? coverThemeFor(d, s) : "entrega";
};
import { scriptToSlides } from "@/lib/content/carousel";
import { fingerprintOf } from "@/lib/content/repetition";
import { BUCKET } from "@/lib/content/storage";
import type { ReelScript } from "@/lib/content/script";
import { generationDeps, publishDeps, serveUrl } from "@/lib/content/worker";
import { publishItem } from "@/lib/content/publish";
import { openInstagram, recheckBlockedAccount } from "@/lib/integrations/instagram/account";
import { getPool } from "@/lib/server/db";

// Laboratório do Instagram autônomo (D42). Só roda com CONTENT_LAB=1 (npm run content:lab).
// 1) Render REAL do roteiro de referência com o mesmo código do worker, conferido contra a especificação.
// 2) Com CONTENT_LAB_FULL=1: execução completa da geração no banco configurado (Storage incluso), no modo
//    de ADREMAI_CONTENT_MODE (simulado por padrão; real só com teto de IA autorizado).
const on = process.env.CONTENT_LAB === "1";
const OUT = join(process.cwd(), "videos", "out", "instagram");

/**
 * CONTENT_PREPARE=AAAA-MM-DD:manha|noite: o post feito aqui (limite do Claude Code, sem custo de API) entra na
 * rotina como "pronto" no horário certo; a nuvem só publica. Substitui o que estiver planejado, pronto, falho ou perdido.
 */
async function prepare(formato: "reel" | "carrossel", dir: string, caption: string, paths: string[], script: ReelScript | null) {
  const spec = process.env.CONTENT_PREPARE;
  if (!spec) return;
  const [date, slot] = spec.split(":") as [string, "manha" | "noite"];
  expect(slot === "manha" ? formato === "reel" : formato === "carrossel").toBe(true);
  const pool = getPool();
  const s = await getSettings(pool);
  const at = slotFor(date, { ...scheduleOf(s), publishTime: slot === "noite" ? s.eveningTime : s.publishTime }).scheduledAt;
  const { item } = await ensureItem(pool, date, at, slot, formato);
  const store = supabaseMediaStore();
  await store.ensureBucket();
  const prefix = `itens/${date}/${item.id}/local`;
  const names = formato === "reel" ? ["reel.mp4", "capa.jpg"] : paths.map((_, i) => `slide-${i + 1}.jpg`);
  for (const [i, p] of paths.entries()) await store.upload(`${prefix}/${names[i]}`, p, names[i].endsWith(".mp4") ? "video/mp4" : "image/jpeg");
  const files = formato === "reel" ? { bucket: BUCKET, video: `${prefix}/reel.mp4`, cover: `${prefix}/capa.jpg` } : { bucket: BUCKET, slides: names.map((n) => `${prefix}/${n}`) };
  const done = await transition(pool, item.id, ["planejado", "pronto", "reprovado", "falhou_geracao", "bloqueado_verba", "perdido"], {
    status: "pronto", caption, files, simulated: false, agent_version: "local:claude-code", error: null,
    ...(script ? { script, pillar: script.pilar, fingerprint: fingerprintOf(script, date, formato) } : {}),
  });
  expect(done?.status).toBe("pronto");
  await event(pool, item.id, "preparado_localmente", { formato, slot, pasta: basename(dir) });
  await writeFile(join(dir, "preparado.json"), JSON.stringify({ item: item.id, data: date, slot, horario: at.toISOString() }, null, 2));
}

describe.skipIf(!on)("content:lab", () => {
  for (const [name, script] of (process.env.CONTENT_LAB_SCRIPT || process.env.CONTENT_LAB_CAROUSEL ? [] : [["referencia", SAMPLE_SCRIPT], ["referencia-2", SAMPLE_SCRIPT_2]] as const)) {
    it(`render real do roteiro ${name}: MP4 9:16, capa JPEG, legenda, movimento e som conferidos`, async () => {
      const dir = join(OUT, name);
      await mkdir(dir, { recursive: true });
      const url = await serveUrl();
      const out = await renderReel({ serveUrl: url, outDir: dir, script, seed: name, narration: null, onProgress: () => {} });
      const facts = await videoFacts(out.videoPath, probeVideo);
      const video = checkVideo(facts, out.expectedSeconds);
      const cover = await checkCover(out.coverPath);
      const motion = await motionProfile(out.videoPath);
      const sons = await audioOnsets(out.videoPath);
      const tl = buildTimeline(script, undefined, name);
      await writeFile(join(dir, "legenda.txt"), captionText(script));
      await writeFile(join(dir, "conferencia.json"), JSON.stringify({
        facts, video, cover, renderSeconds: out.renderSeconds,
        movimento: { parado: motion.stillRatio, maiorParado: motion.longestStill, trechos: motion.still },
        sons, cenas: tl.scenes.map((s) => ({ tipo: s.scene.tipo, variante: s.variant, inicio: s.start, duracao: s.duration, transicao: s.transition, beats: s.at })),
      }, null, 2));
      expect(video.passed).toBe(true);
      expect(cover.passed).toBe(true);
    }, 1_800_000);
  }

  // 3) Com CONTENT_LAB_SCRIPT=<arquivo.json>: roteiro escrito à mão (sem custo de modelo), com os mesmos critérios
  //    editoriais, narração real no ElevenLabs (se a chave existir) e a mesma conferência do arquivo. Não publica.
  it.skipIf(!process.env.CONTENT_LAB_SCRIPT)("roteiro escrito à mão, com narração, critérios e conferência", async () => {
    const file = process.env.CONTENT_LAB_SCRIPT!;
    const name = basename(file, ".json");
    const dir = join(OUT, name);
    await mkdir(dir, { recursive: true });
    const script = ReelScriptSchema.parse(JSON.parse(await readFile(file, "utf8")));
    const pool = getPool();
    // Ao preparar de novo o mesmo dia, o conteúdo anterior desse dia não conta como repetição.
    const prepDate = process.env.CONTENT_PREPARE?.split(":")[0];
    // CONTENT_LAB_FONTES=<arquivo.json>: registro de fontes (Source[], URL e trecho literal lido na página) para
    // roteiro com números de notícia; o critério `numeros_com_fonte` confere cada número contra os trechos.
    const registry = process.env.CONTENT_LAB_FONTES ? JSON.parse(await readFile(process.env.CONTENT_LAB_FONTES, "utf8")) : [];
    const report = checkScript({ script, pillar: script.pilar, history: (await history(pool)).filter((h) => h.data !== prepDate), registry });
    await writeFile(join(dir, "criterios.json"), JSON.stringify(report, null, 2));
    expect(report.gates.filter((g) => g.hard && !g.passed)).toEqual([]);
    const cfg = narrationConfig();
    let narration: RenderInput["narration"] = null;
    let characters = 0;
    if (cfg) {
      // CONTENT_LAB_REUSE_VOICE=1: refaz só o vídeo com a gravação já feita deste roteiro (voz.mp3 da pasta e os
      // tempos de videos/public/ultimo-roteiro.json), sem nova chamada ao ElevenLabs. Vale se a fala não mudou.
      let track = null as Awaited<ReturnType<typeof synthesize>>;
      if (process.env.CONTENT_LAB_REUSE_VOICE === "1") {
        const last = JSON.parse(await readFile(join(process.cwd(), "videos", "public", "ultimo-roteiro.json"), "utf8")) as { seed: string; script: ReelScript; narration: NonNullable<RenderInput["narration"]> };
        expect(last.seed).toBe(name);
        expect(last.script.cenas.map((c) => c.narracao ?? "")).toEqual(script.cenas.map((c) => c.narracao ?? ""));
        const n = last.narration;
        track = { audioPath: join(dir, "voz.mp3"), sceneSeconds: n.sceneSeconds, segments: n.segments, cues: n.cues, words: n.words ?? [], characters: script.cenas.map((c) => c.narracao ?? "").join(" ... ").length };
      } else track = await synthesize(cfg, script, join(dir, "voz.mp3"));
      if (track) {
        // A voz vai ao Storage privado (como na rotina) e o render a lê por URL assinada.
        const store = supabaseMediaStore();
        await store.ensureBucket();
        const path = `laboratorio/${name}/voz.mp3`;
        await store.upload(path, track.audioPath, "audio/mpeg");
        narration = { src: await store.signedUrl(path, 7200), sceneSeconds: track.sceneSeconds, segments: track.segments, cues: track.cues, words: track.words };
        characters = track.characters;
      }
    }
    const out = await renderReel({ serveUrl: await serveUrl(), outDir: dir, script, seed: name, narration, coverTheme: prepTheme(), rotacao: process.env.CONTENT_LAB_ROTACAO ? Number(process.env.CONTENT_LAB_ROTACAO) : rotationOf(process.env.CONTENT_PREPARE?.split(":")[0] ?? new Date().toISOString()), onProgress: () => {} });
    const facts = await videoFacts(out.videoPath, probeVideo);
    const video = checkVideo(facts, out.expectedSeconds);
    const cover = await checkCover(out.coverPath);
    const motion = await motionProfile(out.videoPath);
    const sons = await audioOnsets(out.videoPath);
    await writeFile(join(dir, "legenda.txt"), narration ? `${captionText(script)}\n\n${AI_VOICE_NOTICE}` : captionText(script));
    await writeFile(join(process.cwd(), "videos", "public", "ultimo-roteiro.json"), JSON.stringify({ script, seed: name, narration }));
    await writeFile(join(dir, "conferencia.json"), JSON.stringify({
      facts, video, cover, renderSeconds: out.renderSeconds, narracao: narration ? { caracteres: characters, voz: cfg?.voiceId, modelo: cfg?.modelId } : null,
      movimento: { parado: motion.stillRatio, maiorParado: motion.longestStill, trechos: motion.still }, sons,
    }, null, 2));
    expect(video.passed).toBe(true);
    expect(cover.passed).toBe(true);
    await prepare("reel", dir, narration ? `${captionText(script)}\n\n${AI_VOICE_NOTICE}` : captionText(script), [out.videoPath, out.coverPath], script);
  }, 1_800_000);

  // 4) Com CONTENT_LAB_CAROUSEL=<arquivo.json> ({slides, legenda} ou um roteiro com "cenas"): carrossel 4:5 feito
  //    aqui, sem custo de modelo. Com CONTENT_PREPARE=AAAA-MM-DD:noite, entra na rotina já "pronto".
  it.skipIf(!process.env.CONTENT_LAB_CAROUSEL)("carrossel escrito à mão, conferido e (opcional) preparado para a rotina", async () => {
    const file = process.env.CONTENT_LAB_CAROUSEL!;
    const name = basename(file, ".json");
    const dir = join(OUT, name);
    await mkdir(dir, { recursive: true });
    const doc = JSON.parse(await readFile(file, "utf8"));
    const script = doc.cenas ? ReelScriptSchema.parse(doc) : null;
    if (script) {
      const prepDate = process.env.CONTENT_PREPARE?.split(":")[0];
      const report = checkScript({ script, pillar: script.pilar, history: (await history(getPool())).filter((h) => h.data !== prepDate), registry: [], formato: "carrossel" });
      await writeFile(join(dir, "criterios.json"), JSON.stringify(report, null, 2));
      expect(report.gates.filter((g) => g.hard && !g.passed)).toEqual([]);
    }
    const slides = script ? scriptToSlides(script) : doc.slides;
    const caption: string = script ? captionText(script) : doc.legenda;
    for (const term of BRAND.voice.offTone) expect(caption.toLowerCase()).not.toContain(term.toLowerCase());
    const capa = Number(doc.capa) || carouselCoverFor(process.env.CONTENT_PREPARE?.split(":")[0] ?? new Date().toISOString());
    const out = await renderCarousel({ serveUrl: await serveUrl(), outDir: dir, slides, capa });
    const covers = await Promise.all(out.slidePaths.map((p) => checkCover(p)));
    await writeFile(join(dir, "legenda.txt"), caption);
    expect(covers.every((c) => c.passed)).toBe(true);
    await prepare("carrossel", dir, caption, out.slidePaths, script);
  }, 1_800_000);

  // 4b) Com CONTENT_LAB_PRONTO=<pasta> (reel.mp4, capa.jpg e legenda.txt): Reel já renderizado fora da rotina (padrão
  //     editorial cinético, videos/scripts/<reel>/render.mjs). Confere arquivo e capa contra a especificação da Meta
  //     e a legenda contra o tom; com CONTENT_PREPARE=AAAA-MM-DD:manha, entra na rotina como "pronto". Não publica.
  it.skipIf(!process.env.CONTENT_LAB_PRONTO)("Reel pronto da pasta, conferido e (opcional) preparado", async () => {
    const dir = process.env.CONTENT_LAB_PRONTO!;
    const video = join(dir, "reel.mp4");
    const capa = join(dir, "capa.jpg");
    const caption = (await readFile(join(dir, "legenda.txt"), "utf8")).trim();
    for (const term of BRAND.voice.offTone) expect(caption.toLowerCase()).not.toContain(term.toLowerCase());
    expect(caption).toContain(AI_VOICE_NOTICE);
    expect(caption).not.toMatch(/#\w/);
    const facts = await videoFacts(video, probeVideo);
    const v = checkVideo(facts, facts.durationInSeconds ?? 0);
    const c = await checkCover(capa);
    await writeFile(join(dir, "conferencia.json"), JSON.stringify({ facts, video: v, capa: c }, null, 2));
    expect(v.gates.filter((g) => !g.passed)).toEqual([]);
    expect(c.passed).toBe(true);
    await prepare("reel", dir, caption, [video, capa], null);
  }, 600_000);

  // 5) Com CONTENT_PUBLISH_NOW=AAAA-MM-DD:manha|noite: publica AGORA, fora do horário, um conteúdo pronto ou perdido
  //    (só por ordem do fundador). Antes, reconfere a conta se estiver marcada como bloqueada.
  it.skipIf(!process.env.CONTENT_PUBLISH_NOW)("publicar agora, por ordem do fundador", async () => {
    const [date, slot] = process.env.CONTENT_PUBLISH_NOW!.split(":");
    const pool = getPool();
    const blocked = await openInstagram(pool, process.env, { evenIfBlocked: true });
    if (blocked?.account.status === "token_invalido") console.log(JSON.stringify({ reconferencia: await recheckBlockedAccount(pool, blocked.port, new Date(), 0) }));
    const { rows: [row] } = await pool.query("select id from app_private.content_items where slot_date = $1 and slot = $2", [date, slot]);
    expect(row, `sem conteúdo em ${date} ${slot}`).toBeTruthy();
    expect(await anticipate(pool, row.id, new Date()), "nada a publicar: precisa estar pronto ou perdido, com mídia, não simulado").toBeTruthy();
    const deps = await publishDeps(pool);
    expect(deps, "conta do Instagram não conectada").toBeTruthy();
    const r = await publishItem(deps!, row.id);
    console.log(JSON.stringify(r));
    expect(r.status).toBe("publicado");
  }, 600_000);

  // 6) Com CONTENT_STORIES=videos/out/stories/<pasta>: publica AGORA os stories da pasta (NN-*.jpg, em ordem;
  //    as capas dos destaques ficam de fora), só por ordem do fundador. Selo de IA em todos. Idempotente pelo
  //    manifesto `publicados.json` da pasta: o que já saiu não sai de novo. Para no primeiro erro; efeito
  //    desconhecido (timeout no publish) não é repetido: conferir no perfil antes de rodar de novo.
  it.skipIf(!process.env.CONTENT_STORIES)("publicar stories, por ordem do fundador", async () => {
    const dir = process.env.CONTENT_STORIES!;
    const pool = getPool();
    const opened = await openInstagram(pool);
    expect(opened, "conta do Instagram não conectada").toBeTruthy();
    const { port } = opened!;
    const store = supabaseMediaStore();
    await store.ensureBucket();
    const manifestPath = join(dir, "publicados.json");
    const done: Record<string, string> = JSON.parse(await readFile(manifestPath, "utf8").catch(() => "{}"));
    const files = (await readdir(dir)).filter((f) => /^\d{2}-.+\.jpg$/.test(f)).sort();
    for (const f of files) {
      if (done[f]) continue;
      const path = `stories/${basename(dir)}/${f}`;
      await store.upload(path, join(dir, f), "image/jpeg");
      const { containerId } = await port.createStoryContainer({ imageUrl: await store.signedUrl(path), aiGenerated: true });
      for (let k = 0; k < 40; k++) {
        const st = await port.containerStatus(containerId);
        if (st.status === "FINISHED") break;
        if (st.status === "ERROR" || st.status === "EXPIRED") throw new Error(`${f}: contêiner ${st.status} ${st.detail ?? ""}`);
        await new Promise((r) => setTimeout(r, 3000));
      }
      const { mediaId } = await port.publish(containerId);
      done[f] = mediaId;
      await writeFile(manifestPath, JSON.stringify(done, null, 2));
      await event(pool, null, "story_publicado", { arquivo: f, media_id: mediaId });
      const m = await port.media(mediaId).catch(() => null);
      console.log(JSON.stringify({ arquivo: f, media_id: mediaId, tipo: m?.productType ?? null }));
    }
    expect(Object.keys(done).length).toBe(files.length);
  }, 1_800_000);

  it.skipIf(process.env.CONTENT_LAB_FULL !== "1")("execução completa da geração no banco configurado", async () => {
    const pool = getPool();
    const s = await getSettings(pool);
    const slot = process.env.CONTENT_LAB_DATE ? { date: process.env.CONTENT_LAB_DATE, scheduledAt: currentSlot(new Date(`${process.env.CONTENT_LAB_DATE}T12:00:00Z`), scheduleOf(s)).scheduledAt } : currentSlot(new Date(), scheduleOf(s));
    const { item } = await ensureItem(pool, slot.date, slot.scheduledAt);
    const deps = await generationDeps(pool, "content-lab");
    const r = await runGeneration(deps, item.id);
    const done = (await getItem(pool, item.id))!;
    console.log(JSON.stringify({ resultado: r, estado: done.status, simulado: done.simulated, custo_micros: done.cost_micros, arquivos: done.files, erro: done.error }));
    // Cópia local para revisão (o original fica no Storage privado).
    if (done.status === "pronto") {
      const dir = join(OUT, slot.date);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "legenda.txt"), done.caption ?? "");
      await writeFile(join(dir, "roteiro.json"), JSON.stringify(done.script, null, 2));
      // Para revisar no Studio (composição "ReelUltimoGerado"), com a mesma semente do render.
      await writeFile(join(process.cwd(), "videos", "public", "ultimo-roteiro.json"), JSON.stringify({ script: done.script, seed: done.id }));
      const fetchFile = async (path: string) => Buffer.from(await (await fetch(await deps.store.signedUrl(path, 300))).arrayBuffer());
      if (done.files.video) await writeFile(join(dir, "reel.mp4"), await fetchFile(done.files.video));
      if (done.files.cover) await writeFile(join(dir, "capa.jpg"), await fetchFile(done.files.cover));
    }
    expect(["pronto", "bloqueado_verba", "reprovado"]).toContain(done.status);
  }, 1_800_000);
});
