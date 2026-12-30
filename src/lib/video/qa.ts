import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Gate } from "../agents/quality";
import { probeVideo } from "../content/render";
import type { OverflowReport } from "./brand";

// QA DETERMINÍSTICO do MP4 (design de 11/12/2026), sobre o arquivo que saiu da sandbox. Mesmos critérios dos
// Reels do Adremai: nada parado acima de 1,5 s (tblend + signalstats, YAVG < 0,05 em 270×480), −14 LUFS e pico
// verdadeiro ≤ −1,5 dBTP. Todos os gates são duros: reprovado não é entregue.

const run = promisify(execFile);

export const QA_LIMITS = { minSeconds: 5, maxSeconds: 40, durationTolerance: 0.2, blackYmax: 40, width: 1080, height: 1920, fps: 30, maxStaticSeconds: 1.5, staticYavg: 0.05, maxBlackSeconds: 0.5,
  lufsMin: -15, lufsMax: -13, maxTruePeak: -1.5 } as const;

export type VideoQaReport = {
  passed: boolean;
  gates: Gate[];
  metrics: { seconds: number; width: number; height: number; fps: number; lufs: number | null; truePeak: number | null; longestStaticSeconds: number; blackSeconds: number };
};

async function ffmpegStderr(args: string[]): Promise<string> {
  const r = await run("ffmpeg", ["-hide_banner", "-nostats", ...args], { maxBuffer: 64 * 1024 * 1024 });
  return `${r.stdout}\n${r.stderr}`;
}

/** Maior sequência de quadros praticamente iguais ao anterior, em segundos. */
export async function longestStatic(path: string, fps: number): Promise<number> {
  const out = await ffmpegStderr(["-i", path, "-an", "-vf", "scale=270:480,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"]);
  let run_ = 0;
  let best = 0;
  for (const m of out.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)) {
    run_ = Number(m[1]) < QA_LIMITS.staticYavg ? run_ + 1 : 0;
    best = Math.max(best, run_);
  }
  // tblend compara pares: n quadros iguais geram n−1 diferenças nulas; +1 devolve a duração em quadros.
  return best === 0 ? 0 : (best + 1) / fps;
}

/** Maior trecho de quadros pretos: preto de verdade E uniforme (YMAX baixo). Fundo escuro de marca com algo na tela não conta. */
async function longestBlack(path: string, fps: number): Promise<number> {
  const out = await ffmpegStderr(["-i", path, "-an", "-vf", "scale=270:480,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-", "-f", "null", "-"]);
  let run_ = 0;
  let best = 0;
  for (const m of out.matchAll(/lavfi\.signalstats\.YMAX=([\d.]+)/g)) {
    run_ = Number(m[1]) <= QA_LIMITS.blackYmax ? run_ + 1 : 0;
    best = Math.max(best, run_);
  }
  return best / fps;
}

async function loudness(path: string): Promise<{ lufs: number | null; truePeak: number | null }> {
  const out = await ffmpegStderr(["-i", path, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const summary = out.slice(out.lastIndexOf("Summary:"));
  const i = /I:\s+(-?[\d.]+|-inf)\s+LUFS/.exec(summary);
  const p = /True peak:\s+Peak:\s+(-?[\d.]+|-inf)\s+dBFS/.exec(summary);
  const num = (s: string | undefined) => (s === undefined || s === "-inf" ? null : Number(s));
  return { lufs: num(i?.[1]), truePeak: num(p?.[1]) };
}

/** `expectedSeconds`: duração da timeline; vídeo truncado ou esticado reprova. */
export async function qaVideo(mp4Path: string, overflow: OverflowReport, expectedSeconds: number): Promise<VideoQaReport> {
  const L = QA_LIMITS;
  const meta = await probeVideo(mp4Path);
  const seconds = meta.durationInSeconds ?? 0;
  const fps = meta.fps ?? 0;
  const hasAudio = !!meta.audioCodec;
  const [staticS, blackS, loud] = await Promise.all([longestStatic(mp4Path, fps || L.fps), longestBlack(mp4Path, fps || L.fps), hasAudio ? loudness(mp4Path) : Promise.resolve({ lufs: null, truePeak: null })]);
  const gate = (id: string, passed: boolean, detail: string): Gate => ({ id, hard: true, passed, detail });
  const gates: Gate[] = [
    gate("duracao", seconds >= L.minSeconds && seconds <= L.maxSeconds && Math.abs(seconds - expectedSeconds) <= L.durationTolerance,
      `${seconds.toFixed(2)} s (esperado ${expectedSeconds} s, entre ${L.minSeconds} e ${L.maxSeconds})`),
    gate("formato", meta.width === L.width && meta.height === L.height && Math.round(fps) === L.fps, `${meta.width}×${meta.height} a ${fps} fps`),
    gate("parado", staticS < L.maxStaticSeconds, `maior trecho parado: ${staticS.toFixed(2)} s`),
    gate("preto", blackS <= L.maxBlackSeconds, `maior trecho preto: ${blackS.toFixed(2)} s`),
    gate("audio_presente", hasAudio, hasAudio ? `áudio ${meta.audioCodec}` : "sem faixa de áudio"),
    gate("volume", loud.lufs !== null && loud.lufs >= L.lufsMin && loud.lufs <= L.lufsMax, `${loud.lufs ?? "—"} LUFS (−14 ±1)`),
    gate("pico", loud.truePeak !== null && loud.truePeak <= L.maxTruePeak, `pico verdadeiro ${loud.truePeak ?? "—"} dBTP (máx. ${L.maxTruePeak})`),
    gate("estouro_texto", overflow.length === 0, overflow.length ? `${overflow.length} estouro(s): ${overflow.slice(0, 3).map((o) => `${o.element}@${o.frame}`).join(", ")}` : "nenhum"),
  ];
  return { passed: gates.every((g) => g.passed), gates,
    metrics: { seconds, width: meta.width, height: meta.height, fps, lufs: loud.lufs, truePeak: loud.truePeak, longestStaticSeconds: staticS, blackSeconds: blackS } };
}
