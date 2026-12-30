import { createHash } from "node:crypto";
import { open, readFile, stat } from "node:fs/promises";
import type { Gate } from "../agents/quality";

// Conferência do arquivo final contra a especificação de Reels da Meta (conferida em 04/11/2026):
// MP4, moov no início, H.264/HEVC, AAC, 23–60 fps, até 1920 px, até 300 MB, 3 s a 15 min, 9:16.
// Mais o que o roteiro prometeu: duração da linha do tempo e 1080×1920.

export type VideoFacts = {
  width: number;
  height: number;
  fps: number;
  durationInSeconds: number | null;
  codec: string;
  audioCodec: string | null;
  pixelFormat: string | null;
  bytes: number;
  moovFirst: boolean;
  sha256: string;
};

/** Ordem dos átomos de topo do MP4: "moov" precisa vir antes de "mdat" (faststart). */
export async function moovBeforeMdat(path: string): Promise<boolean> {
  const fh = await open(path, "r");
  try {
    const size = (await fh.stat()).size;
    let offset = 0;
    const head = Buffer.alloc(16);
    while (offset + 8 <= size) {
      await fh.read(head, 0, 16, offset);
      let boxSize = head.readUInt32BE(0);
      const type = head.toString("latin1", 4, 8);
      if (type === "moov") return true;
      if (type === "mdat") return false;
      if (boxSize === 1) boxSize = Number(head.readBigUInt64BE(8));
      if (boxSize < 8) return false;
      offset += boxSize;
    }
    return false;
  } finally {
    await fh.close();
  }
}

async function sha256File(path: string) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export type ProbeFn = (path: string) => Promise<Pick<VideoFacts, "width" | "height" | "fps" | "durationInSeconds" | "codec" | "audioCodec" | "pixelFormat">>;

export async function videoFacts(path: string, probe: ProbeFn): Promise<VideoFacts> {
  const [meta, st, moovFirst, sha256] = await Promise.all([probe(path), stat(path), moovBeforeMdat(path), sha256File(path)]);
  return { ...meta, bytes: st.size, moovFirst, sha256 };
}

export function checkVideo(f: VideoFacts, expectedSeconds: number): { passed: boolean; gates: Gate[] } {
  const gates: Gate[] = [];
  const add = (id: string, passed: boolean, detail: string) => gates.push({ id, hard: true, passed, detail });
  add("formato_9x16", f.width === 1080 && f.height === 1920, `${f.width}×${f.height}`);
  add("codec_video", f.codec === "h264" || f.codec === "h265", f.codec);
  add("pixel_420", f.pixelFormat === null || f.pixelFormat === "yuv420p" || f.pixelFormat === "yuvj420p", String(f.pixelFormat));
  add("audio_aac", f.audioCodec === "aac", String(f.audioCodec));
  add("fps_23_60", f.fps >= 23 && f.fps <= 60, String(f.fps));
  add("moov_no_inicio", f.moovFirst, f.moovFirst ? "faststart" : "moov depois do mdat");
  add("tamanho_max_300mb", f.bytes > 0 && f.bytes <= 300 * 1024 * 1024, `${(f.bytes / 1024 / 1024).toFixed(1)} MB`);
  const d = f.durationInSeconds ?? 0;
  add("duracao_3s_15min", d >= 3 && d <= 900, `${d.toFixed(2)} s`);
  add("duracao_da_linha_do_tempo", Math.abs(d - expectedSeconds) <= 0.6, `${d.toFixed(2)} s (esperado ${expectedSeconds.toFixed(2)} s)`);
  return { passed: gates.every((g) => g.passed), gates };
}

/** Capa: JPEG (a Meta pede JPEG, até 8 MB). Confere a assinatura do arquivo e o tamanho. */
export async function checkCover(path: string): Promise<{ passed: boolean; gates: Gate[]; bytes: number }> {
  const buf = await readFile(path);
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const gates: Gate[] = [
    { id: "capa_jpeg", hard: true, passed: jpeg, detail: jpeg ? "JPEG" : "não é JPEG" },
    { id: "capa_ate_8mb", hard: true, passed: buf.length <= 8 * 1024 * 1024, detail: `${(buf.length / 1024).toFixed(0)} KB` },
  ];
  return { passed: gates.every((g) => g.passed), gates, bytes: buf.length };
}
