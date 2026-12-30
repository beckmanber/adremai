import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import type { GatewayDeps } from "../ai/gateway";
import { BRAND_VERSION, carouselCoverFor, coverThemeFor } from "./brand";
import { captionText, type CheckReport } from "./checks";
import { EDITOR_VERSION, generateScript, nextPillar, type GenerateResult, type SimulatedScript } from "./generator";
import { checkCover, checkVideo, videoFacts, type ProbeFn } from "./media";
import { synthesize, type NarrationConfig } from "./narration";
import { ReelScriptSchema } from "./script";
import { scriptToSlides } from "./carousel";
import { rotationOf, type CarouselRenderInput, type RenderInput, type RenderOutput } from "./render";
import { fingerprintOf } from "./repetition";
import { decide } from "./schedule";
import { BUCKET, type MediaStore } from "./storage";
import { ensureItem, event, expireMissed, getSettings, history, LANES, scheduleOf, transition, type ContentItem } from "./store";

// Orquestração diária (D42): a rotina de minuto (tick) decide o que fazer; a geração antecipada e a
// publicação rodam como tarefas separadas no worker. Nada aqui publica fora do horário nem recupera
// horário perdido: a operação sempre segue para o próximo.

/** Aviso na legenda quando o Reel usa voz sintética (clonada do fundador, com o consentimento dele). */
export const AI_VOICE_NOTICE = "Narração com voz sintética (IA).";

export type TickActions = {
  /** Data do próximo Reel (manhã). */
  slot: string;
  /** Conteúdos a gerar e a publicar agora. */
  generateAll: string[];
  publishAll: string[];
  reconcile: string[];
  expired: string[];
  reason?: string;
};

/** Decide (sem chamar modelo, sem renderizar) o que a rotina deve disparar agora. */
export async function tick(pool: pg.Pool, now = new Date(), opts: { igConnected: boolean }): Promise<TickActions> {
  const s = await getSettings(pool);
  const sched = scheduleOf(s);
  const expired = await expireMissed(pool, now, s.graceMinutes);
  const d = decide(now, sched);
  const out: TickActions = { slot: d.slot.date, generateAll: [], publishAll: [], reconcile: [], expired };
  if (s.status === "pausada") return { ...out, reason: "pausada" };

  // Publicação interrompida ou com efeito desconhecido: reconciliar antes de qualquer outra coisa.
  const { rows: stuck } = await pool.query(
    `select id from app_private.content_items where status in ('publicando', 'efeito_desconhecido') and updated_at < $1::timestamptz - interval '5 minutes'`, [now]);
  out.reconcile = stuck.map((r) => r.id);

  // Dois horários por dia: Reel de manhã (publishTime) e carrossel à noite (eveningTime). Um conteúdo já
  // "pronto" (preparado no computador do fundador, sem custo de API) só é publicado; o que ainda estiver
  // "planejado" quando abrir a janela de geração é gerado pela API (plano B).
  for (const lane of LANES) {
    const ld = lane.slot === "manha" ? d : decide(now, { ...sched, publishTime: s.eveningTime });
    if (!ld.generate) continue;
    const { item } = await ensureItem(pool, ld.slot.date, ld.slot.scheduledAt, lane.slot, lane.formato);
    // Sem conta conectada, "ativa" não gera pela API: o post não sairia (05/11/2026: 4 dias gerando sem publicar).
    if (item.status === "planejado") {
      if (s.status === "ativa" && !opts.igConnected) out.reason = "conta_do_instagram_nao_conectada";
      else out.generateAll.push(item.id);
    }
    if (s.status === "ativa" && ld.publishWindow && item.status === "pronto" && !item.simulated) {
      if (opts.igConnected) out.publishAll.push(item.id);
      else out.reason = "conta_do_instagram_nao_conectada";
    }
  }
  return out;
}

export type GenerationDeps = {
  pool: pg.Pool;
  gateway: GatewayDeps;
  /** Execução da camada de controle (verba, mandato): criada por item. */
  workerId: string;
  render: (input: RenderInput) => Promise<RenderOutput>;
  /** Carrossel: slides JPEG 4:5 (Still "Carrossel"). */
  renderCarousel?: (input: CarouselRenderInput) => Promise<{ slidePaths: string[]; renderSeconds: number }>;
  probe: ProbeFn;
  store: MediaStore;
  serveUrl: string;
  narration: NarrationConfig | null;
  simulated?: SimulatedScript;
  now?: () => Date;
  log?: (msg: string, detail?: Record<string, unknown>) => void;
};

/** Gera roteiro, voz (se houver), vídeo e capa; confere; envia ao Storage; deixa "pronto" ou registra o motivo. */
export async function runGeneration(deps: GenerationDeps, itemId: string): Promise<{ status: string; reason?: string }> {
  const { pool } = deps;
  const log = deps.log ?? (() => {});
  const s = await getSettings(pool);
  if (!s.tenantId || !s.companyId || !s.mandateId || !s.ownerUserId) return { status: "ignorado", reason: "workspace_da_marca_nao_configurado" };
  const item = await transition(pool, itemId, ["planejado"], { status: "gerando", attempts: 1, error: null });
  if (!item) return { status: "ignorado", reason: "nao_planejado" };
  await event(pool, itemId, "geracao_iniciada", {});

  // Execução da camada de controle: verba e mandato conferidos a cada chamada de modelo.
  const { rows: [{ enqueue_run: runId }] } = await pool.query("select public.enqueue_run($1, $2, $3, $4, 'operating', $5)",
    [s.ownerUserId, s.tenantId, s.companyId, s.mandateId, `conteudo:${item.slot_date}:${randomUUID().slice(0, 8)}`]);
  const { rows: [{ claim_run: claim }] } = await pool.query("select public.claim_run($1, $2, $3, 1800)", [s.tenantId, runId, deps.workerId]);
  if (!claim?.claimed) {
    await transition(pool, itemId, ["gerando"], { status: "falhou_geracao", error: "execução não reivindicada" });
    return { status: "falhou_geracao", reason: "claim" };
  }
  await transition(pool, itemId, ["gerando"], { run_id: runId });
  const ctx = { tenantId: s.tenantId, runId, workerId: deps.workerId };
  const finish = (to: "succeeded" | "failed" | "budget_blocked", detail: Record<string, unknown>) =>
    pool.query("select public.finish_run($1, $2, $3, $4, $5)", [s.tenantId, runId, deps.workerId, to, JSON.stringify(detail)]).catch(() => {});

  const hist = await history(pool);
  // Refazer depois de falha no RENDER: o roteiro já aprovado (mesma versão do editor, não simulado) é reaproveitado,
  // sem pagar a IA de novo. Qualquer outro caso gera do zero.
  const prev = item as ContentItem & { agent_version?: string | null; prompt_sha256?: string | null };
  const prevChecks = (prev.checks as { roteiro?: { passed?: boolean } } | null)?.roteiro;
  const reuse = prev.script && !prev.simulated && prevChecks?.passed === true && prev.agent_version === EDITOR_VERSION ? ReelScriptSchema.safeParse(prev.script) : null;
  const pillar = reuse?.success ? (reuse.data.pilar as ReturnType<typeof nextPillar>) : nextPillar(hist);
  const gen: GenerateResult = reuse?.success
    ? { status: "aceito", script: reuse.data, checks: prevChecks as CheckReport, registry: [], costMicros: 0n, modelCalls: 0, simulated: false, promptSha256: prev.prompt_sha256 ?? "" }
    : await generateScript(deps.gateway, ctx, { pillar, date: item.slot_date.toString().slice(0, 10), history: hist, research: s.research, narration: item.formato === "reel" && s.narration && deps.narration !== null, formato: item.formato },
      { itemCapMicros: s.itemCapMicros, simulated: deps.simulated });
  const base = {
    pillar, agent_version: EDITOR_VERSION, prompt_sha256: gen.promptSha256, brand_version: BRAND_VERSION, simulated: gen.simulated,
    script: gen.script, checks: { roteiro: gen.checks },
    sources: reuse?.success ? prev.sources : gen.registry.map((r) => ({ id: r.id, url: r.url, title: r.title, pageAge: r.pageAge, retrievedAt: r.retrievedAt, evidence: r.evidence.slice(0, 3) })),
    // Custo acumulado do conteúdo (a tentativa anterior já pagou o roteiro).
    cost_micros: reuse?.success ? BigInt(prev.cost_micros ?? 0) : gen.costMicros,
  };
  if (reuse?.success) await event(pool, itemId, "roteiro_reaproveitado", { versao: EDITOR_VERSION });
  await event(pool, itemId, "roteiro", { status: gen.status, chamadas: gen.modelCalls, custo_micros: gen.costMicros.toString(), simulado: gen.simulated, pesquisa: gen.researchStats ?? null });
  if (gen.status !== "aceito" || !gen.script) {
    const to = gen.status === "bloqueado_verba" ? "bloqueado_verba" : gen.status === "reprovado" ? "reprovado" : "falhou_geracao";
    const reason = gen.error ?? gen.checks?.gates.filter((g) => !g.passed && g.hard).map((g) => `${g.id}: ${g.detail ?? ""}`).join("; ") ?? "sem detalhe";
    await transition(pool, itemId, ["gerando"], { ...base, status: to, error: reason.slice(0, 2000) });
    await finish(to === "bloqueado_verba" ? "budget_blocked" : "failed", { reason: to });
    return { status: to, reason };
  }

  const dir = await mkdtemp(join(tmpdir(), "reel-"));
  try {
    if (item.formato === "carrossel") {
      if (!deps.renderCarousel) throw new Error("renderizador de carrossel ausente");
      log("renderizando carrossel", { itemId });
      const out = await deps.renderCarousel({ serveUrl: deps.serveUrl, outDir: dir, slides: scriptToSlides(gen.script), capa: carouselCoverFor(String(item.slot_date)) });
      const covers = await Promise.all(out.slidePaths.map((p) => checkCover(p)));
      const checks = { roteiro: gen.checks, slides: covers };
      const bad = covers.flatMap((c, i) => c.gates.filter((g) => !g.passed).map((g) => `slide ${i + 1} ${g.id}: ${g.detail}`));
      if (bad.length) {
        await transition(pool, itemId, ["gerando"], { ...base, checks, render_seconds: out.renderSeconds, status: "falhou_geracao", error: `slides reprovados: ${bad.join("; ")}` });
        await finish("failed", { reason: "slides" });
        return { status: "falhou_geracao", reason: bad.join("; ") };
      }
      await deps.store.ensureBucket();
      const prefix = `itens/${item.slot_date}/${itemId}`;
      const slides: string[] = [];
      for (const [i, p] of out.slidePaths.entries()) {
        await deps.store.upload(`${prefix}/slide-${i + 1}.jpg`, p, "image/jpeg");
        slides.push(`${prefix}/slide-${i + 1}.jpg`);
      }
      const done = await transition(pool, itemId, ["gerando"], {
        ...base, checks, render_seconds: out.renderSeconds, files: { bucket: BUCKET, slides }, caption: captionText(gen.script),
        fingerprint: fingerprintOf(gen.script, item.slot_date.toString().slice(0, 10), "carrossel"), status: "pronto",
      });
      await finish("succeeded", { item: itemId });
      if (!done) return { status: "ignorado", reason: "estado_mudou_durante_a_geracao" };
      await event(pool, itemId, "pronto", { formato: "carrossel", slides: slides.length, render_s: Math.round(out.renderSeconds) });
      return { status: "pronto" };
    }
    // Voz (opcional) → vídeo e capa → conferência do arquivo → Storage privado.
    let narration: RenderInput["narration"] = null;
    if (deps.narration && s.narration) {
      const track = await synthesize(deps.narration, gen.script, join(dir, "voz.mp3"));
      if (track) {
        const audioPath = `itens/${item.slot_date}/${itemId}/voz.mp3`;
        await deps.store.upload(audioPath, track.audioPath, "audio/mpeg");
        narration = { src: await deps.store.signedUrl(audioPath), sceneSeconds: track.sceneSeconds, segments: track.segments, cues: track.cues, words: track.words };
        await event(pool, itemId, "voz", { caracteres: track.characters });
      }
    }
    log("renderizando", { itemId });
    const out = await deps.render({ serveUrl: deps.serveUrl, outDir: dir, script: gen.script, seed: itemId, narration, coverTheme: coverThemeFor(String(item.slot_date), item.slot), rotacao: rotationOf(item.slot_date.toString().slice(0, 10)) });
    const facts = await videoFacts(out.videoPath, deps.probe);
    const video = checkVideo(facts, out.expectedSeconds);
    const cover = await checkCover(out.coverPath);
    const checks = { roteiro: gen.checks, video, capa: cover };
    if (!video.passed || !cover.passed) {
      const reason = [...video.gates, ...cover.gates].filter((g) => !g.passed).map((g) => `${g.id}: ${g.detail}`).join("; ");
      await transition(pool, itemId, ["gerando"], { ...base, checks, video: facts, render_seconds: out.renderSeconds, status: "falhou_geracao", error: `vídeo reprovado: ${reason}` });
      await finish("failed", { reason: "video" });
      return { status: "falhou_geracao", reason };
    }
    await deps.store.ensureBucket();
    const prefix = `itens/${item.slot_date}/${itemId}`;
    await deps.store.upload(`${prefix}/reel.mp4`, out.videoPath, "video/mp4");
    await deps.store.upload(`${prefix}/capa.jpg`, out.coverPath, "image/jpeg");
    const files = { bucket: BUCKET, video: `${prefix}/reel.mp4`, cover: `${prefix}/capa.jpg`, videoBytes: facts.bytes, videoSha256: facts.sha256, coverBytes: cover.bytes };
    // Política da Meta para áudio realista feito com IA: com narração sintética, a legenda avisa (lacuna registrada em docs/compliance).
    const caption = narration ? `${captionText(gen.script)}\n\n${AI_VOICE_NOTICE}` : captionText(gen.script);
    const done = await transition(pool, itemId, ["gerando"], {
      ...base, checks, video: facts, render_seconds: out.renderSeconds, files, caption, fingerprint: fingerprintOf(gen.script, item.slot_date.toString().slice(0, 10), "reel"), status: "pronto",
    });
    await finish("succeeded", { item: itemId });
    if (!done) return { status: "ignorado", reason: "estado_mudou_durante_a_geracao" };
    await event(pool, itemId, "pronto", { duracao: facts.durationInSeconds, mb: +(facts.bytes / 1048576).toFixed(1), render_s: Math.round(out.renderSeconds) });
    return { status: "pronto" };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 2000);
    await transition(pool, itemId, ["gerando"], { ...base, status: "falhou_geracao", error: msg });
    await finish("failed", { reason: "render" });
    return { status: "falhou_geracao", reason: msg };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
