import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Perfil de movimento e de som de um vídeo renderizado (D42, revisão de ritmo de 04/11/2026).
// Mede quanto a imagem muda a cada quarto de segundo (diferença média entre quadros em tons de cinza,
// 108×192) e onde os sons começam (envelope do áudio). Serve para comparar versões e como critério
// automático: trecho longo sem mudança visível = tela parada.

export type MotionProfile = {
  fps: number;
  /** Diferença média (0–255) entre cada quadro e o anterior. */
  diffs: number[];
  /** Trechos parados (diferença abaixo do limiar por pelo menos `minSeconds`). */
  still: { start: number; end: number }[];
  /** Fração do vídeo em trechos parados. */
  stillRatio: number;
  /** Maior trecho parado, em segundos. */
  longestStill: number;
};

const W = 108;
const H = 192;
const FPS = 4;

async function ffmpeg(args: string[]) {
  const { RenderInternals } = await import("@remotion/renderer");
  await RenderInternals.callFf({ bin: "ffmpeg", args, indent: false, logLevel: "error", binariesDirectory: null, cancelSignal: undefined });
}

/**
 * `threshold`: diferença média abaixo da qual o quadro conta como "sem mudança visível" (calibrado em
 * 04/11/2026: texto parado com granulação e deriva leve fica abaixo de ~0,6; uma palavra entrando, acima de 1).
 */
export async function motionProfile(video: string, opts: { threshold?: number; minSeconds?: number } = {}): Promise<MotionProfile> {
  const threshold = opts.threshold ?? 0.6;
  const minSeconds = opts.minSeconds ?? 1.5;
  const dir = await mkdtemp(join(tmpdir(), "movimento-"));
  try {
    await ffmpeg(["-hide_banner", "-loglevel", "error", "-y", "-i", resolve(video), "-vf", `scale=${W}:${H}`, "-r", String(FPS), "-pix_fmt", "gray", "-c:v", "rawvideo", "-f", "image2", join(dir, "f%05d.raw")]);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".raw")).sort();
    const diffs: number[] = [];
    let prev: Buffer | null = null;
    for (const f of files) {
      const cur = await readFile(join(dir, f));
      if (prev) {
        let s = 0;
        for (let i = 0; i < cur.length; i++) s += Math.abs(cur[i] - prev[i]);
        diffs.push(s / cur.length);
      }
      prev = cur;
    }
    const still: { start: number; end: number }[] = [];
    let run = -1;
    diffs.forEach((d, i) => {
      if (d < threshold) {
        if (run < 0) run = i;
      } else if (run >= 0) {
        if ((i - run) / FPS >= minSeconds) still.push({ start: run / FPS, end: i / FPS });
        run = -1;
      }
    });
    if (run >= 0 && (diffs.length - run) / FPS >= minSeconds) still.push({ start: run / FPS, end: diffs.length / FPS });
    const total = diffs.length / FPS;
    const stillSeconds = still.reduce((a, s) => a + s.end - s.start, 0);
    return { fps: FPS, diffs, still, stillRatio: total ? stillSeconds / total : 0, longestStill: Math.max(0, ...still.map((s) => s.end - s.start)) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Inícios de som (ataques no envelope RMS de 10 ms), em segundos: para conferir a sincronia com os acontecimentos. */
export async function audioOnsets(video: string, opts: { ratio?: number; minGap?: number } = {}): Promise<number[]> {
  const dir = await mkdtemp(join(tmpdir(), "audio-"));
  try {
    const wav = join(dir, "a.wav");
    await ffmpeg(["-hide_banner", "-loglevel", "error", "-y", "-i", resolve(video), "-vn", "-ac", "1", "-ar", "8000", "-c:a", "pcm_s16le", wav]);
    const buf = await readFile(wav);
    const data = buf.subarray(44);
    const win = 80; // 10 ms a 8 kHz
    const rms: number[] = [];
    for (let i = 0; i + win * 2 <= data.length; i += win * 2) {
      let s = 0;
      for (let k = 0; k < win; k++) {
        const v = data.readInt16LE(i + k * 2);
        s += v * v;
      }
      rms.push(Math.sqrt(s / win));
    }
    const ratio = opts.ratio ?? 2.5;
    const minGap = opts.minGap ?? 0.12;
    const out: number[] = [];
    for (let i = 5; i < rms.length; i++) {
      const before = (rms[i - 5] + rms[i - 4] + rms[i - 3]) / 3 + 30;
      const t = i / 100;
      if (rms[i] > before * ratio && (!out.length || t - out[out.length - 1] > minGap)) out.push(t);
    }
    return out;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
