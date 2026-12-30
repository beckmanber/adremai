// Sintetiza a música ambiente dos Reels (sem samples nem trilhas de terceiros, sem questão de licença).
// Tom de dó maior, o mesmo das notas dos efeitos (note-1..7 = dó pentatônica), para trilha e efeitos soarem
// juntos. Quatro camas de 72 s (calma e dinâmica, duas progressões cada) e um acorde final que resolve na
// assinatura. Saída determinística: videos/public/music/*.m4a (AAC estéreo, codificado pelo ffmpeg do Remotion).
// Uso: node videos/scripts/make-music.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const RATE = 44100;
const OUT = join(import.meta.dirname, "..", "public", "music");
const TMP = join(OUT, ".tmp");

const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const TAU = 2 * Math.PI;

function noise(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/** Passa-baixa de um polo. */
function lowpass() {
  let y = 0;
  return (x, cutoff) => {
    y += (1 - Math.exp((-TAU * cutoff) / RATE)) * (x - y);
    return y;
  };
}

/** Reverberação simples (Schroeder: 4 pentes em paralelo + 2 passa-tudo), uma por canal. */
function reverb(spread = 0) {
  const combs = [1557, 1617, 1491, 1422].map((d) => ({ buf: new Float32Array(d + spread), i: 0, lp: 0 }));
  const alls = [225, 556].map((d) => ({ buf: new Float32Array(d + spread), i: 0 }));
  return (x) => {
    let y = 0;
    for (const c of combs) {
      const out = c.buf[c.i];
      c.lp = out * 0.7 + c.lp * 0.3;
      c.buf[c.i] = x + c.lp * 0.82;
      c.i = (c.i + 1) % c.buf.length;
      y += out;
    }
    y *= 0.25;
    for (const a of alls) {
      const b = a.buf[a.i];
      const out = -y + b;
      a.buf[a.i] = y + b * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      y = out;
    }
    return y;
  };
}

/** Atraso estéreo cruzado (ping-pong). */
function pingPong(seconds, feedback) {
  const n = Math.round(seconds * RATE);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  let i = 0;
  return (x) => {
    const outL = l[i];
    const outR = r[i];
    l[i] = x + outR * feedback;
    r[i] = outL * feedback;
    i = (i + 1) % n;
    return [outL, outR];
  };
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// Acordes (MIDI): raiz grave + vozes do pad. Notas da melodia vêm da pentatônica de dó.
const CHORDS = {
  C: { root: 36, pad: [55, 62, 64, 67] }, // C (add9)
  Am: { root: 45, pad: [52, 60, 64, 67] }, // Am7
  F: { root: 41, pad: [53, 57, 60, 64] }, // Fmaj7
  G: { root: 43, pad: [55, 62, 67, 69] }, // G6/9 (sus)
};
const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
const nearChord = (chord) => PENTA.filter((n) => chord.pad.some((p) => (p - n) % 12 === 0) || n % 12 === 2 || n % 12 === 9);

/**
 * Uma cama de música. `calm`: pad largo, baixo contínuo e notas soltas de "piano de feltro".
 * Dinâmica: pulso de baixo, arpejo em colcheias com eco, bumbo e chimbal leves (entram no 3º compasso).
 */
function bed({ seconds, bpm, progression, barsPerChord, calm, seed }) {
  const n = Math.round(seconds * RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const beat = 60 / bpm;
  const bar = beat * 4;
  const chordAt = (t) => CHORDS[progression[Math.floor(t / (bar * barsPerChord)) % progression.length]];
  const rnd = noise(seed);

  // Pad: 4 vozes × 3 osciladores desafinados; troca de acorde com transição de 0,9 s.
  const lpL = lowpass();
  const lpL2 = lowpass();
  const lpR = lowpass();
  const lpR2 = lowpass();
  const phases = new Float64Array(2 * 4 * 3 * 2);
  const revL = reverb(0);
  const revR = reverb(23);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const pos = t / (bar * barsPerChord);
    const k = Math.floor(pos);
    const x = (pos - k) * bar * barsPerChord;
    const fade = smooth(x / 0.9);
    const cur = CHORDS[progression[k % progression.length]];
    const prev = CHORDS[progression[(k - 1 + progression.length) % progression.length]];
    let sl = 0;
    let sr = 0;
    for (const [which, chord, gain] of [[0, cur, k === 0 ? 1 : fade], [1, prev, k === 0 ? 0 : 1 - fade]]) {
      if (gain <= 0) continue;
      chord.pad.forEach((note, v) => {
        const f = midi(note);
        [-0.0042, 0, 0.0042].forEach((det, d) => {
          const idx = ((which * 4 + v) * 3 + d) * 2;
          const vib = 1 + det + 0.0011 * Math.sin(TAU * (0.21 + v * 0.07) * t + d);
          phases[idx] += (TAU * f * vib) / RATE;
          const p = phases[idx];
          const w = Math.sin(p) + 0.45 * Math.sin(2 * p) + 0.22 * Math.sin(3 * p) + 0.1 * Math.sin(4 * p);
          const pan = (v - 1.5) / 3 + (d - 1) * 0.15;
          sl += w * gain * (0.5 - pan * 0.5);
          sr += w * gain * (0.5 + pan * 0.5);
        });
      });
    }
    const cutoff = (calm ? 900 : 1200) + 500 * Math.sin(TAU * t / (bar * 4)) + 200 * Math.sin(TAU * t / 7.3);
    const padL = lpL2(lpL(sl, cutoff), cutoff * 1.4) * 0.05;
    const padR = lpR2(lpR(sr, cutoff), cutoff * 1.4) * 0.05;
    const wetL = revL(padL);
    const wetR = revR(padR);
    L[i] += padL * 0.75 + wetL * 0.5;
    R[i] += padR * 0.75 + wetR * 0.5;
  }

  // Baixo: raiz senoidal; na dinâmica, pulsa em colcheias e abre espaço para o bumbo.
  let bp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const chord = chordAt(t);
    bp += (TAU * midi(chord.root)) / RATE;
    const inBeat = (t % beat) / beat;
    const env = calm ? 0.75 + 0.25 * Math.sin(TAU * t / bar) : (1 - Math.exp(-((t % (beat / 2)) / 0.01))) * (0.55 + 0.45 * Math.exp(-((t % (beat / 2)) / 0.18))) * (0.35 + 0.65 * smooth(inBeat / 0.35));
    const s = (Math.sin(bp) + 0.25 * Math.sin(2 * bp)) * env * (calm ? 0.13 : 0.15);
    L[i] += s;
    R[i] += s;
  }

  // Melodia: notas da pentatônica perto do acorde, com eco cruzado e reverberação.
  const echo = pingPong(beat * 0.75, 0.38);
  const revM = reverb(51);
  const events = [];
  const step = calm ? beat * 2 : beat / 2;
  const startAt = calm ? bar : bar * 2;
  for (let t = startAt, s = 0; t < seconds - 2; t += step, s++) {
    if (calm && rnd() < 0.25) continue;
    const pool = nearChord(chordAt(t));
    const pattern = calm ? Math.floor((rnd() * 0.5 + 0.5) * pool.length) : [0, 2, 1, 3, 2, 1, 3, 4][s % 8];
    const note = pool[Math.min(pool.length - 1, pattern % pool.length)] + (calm ? 0 : 12 * (s % 16 >= 12 ? 1 : 0));
    events.push({ t, f: midi(note), vel: (calm ? 0.55 : 0.4) * (0.75 + 0.25 * rnd()) * (s % 4 === 0 ? 1.15 : 1), decay: calm ? 1.1 : 0.32 });
  }
  const mel = new Float32Array(n);
  for (const e of events) {
    const i0 = Math.round(e.t * RATE);
    const len = Math.min(n - i0, Math.round(e.decay * 5 * RATE));
    for (let j = 0; j < len; j++) {
      const tt = j / RATE;
      const env = (1 - Math.exp(-tt / 0.004)) * Math.exp(-tt / e.decay);
      const p = TAU * e.f * tt;
      mel[i0 + j] += (Math.sin(p) + 0.35 * Math.sin(2 * p) * Math.exp(-tt / 0.15) + 0.12 * Math.sin(3 * p) * Math.exp(-tt / 0.06)) * env * e.vel;
    }
  }
  const lpM = lowpass();
  for (let i = 0; i < n; i++) {
    const dry = lpM(mel[i], calm ? 2600 : 3800) * 0.12;
    const [eL, eR] = echo(dry);
    const wet = revM(dry + (eL + eR) * 0.5);
    L[i] += dry * 0.9 + eL * 0.35 + wet * 0.4;
    R[i] += dry * 0.9 + eR * 0.35 + wet * 0.4;
  }

  // Percussão leve (só na dinâmica, a partir do 3º compasso): bumbo nos tempos 1 e 3, chimbal nos contratempos.
  if (!calm) {
    const hn = noise(seed + 9);
    const lpH = lowpass();
    for (let t = bar * 2; t < seconds - 1; t += beat) {
      const b = Math.round(t / beat) % 4;
      const i0 = Math.round(t * RATE);
      if (b === 0 || b === 2) {
        let ph = 0;
        for (let j = 0; j < 0.5 * RATE && i0 + j < n; j++) {
          const tt = j / RATE;
          ph += (TAU * (46 + 60 * Math.exp(-tt / 0.03))) / RATE;
          const s = Math.sin(ph) * Math.exp(-tt / 0.22) * 0.22;
          L[i0 + j] += s;
          R[i0 + j] += s;
        }
      }
      const h0 = Math.round((t + beat / 2) * RATE);
      for (let j = 0; j < 0.06 * RATE && h0 + j < n; j++) {
        const x = hn();
        const s = (x - lpH(x, 7000)) * Math.exp(-(j / RATE) / 0.022) * 0.05;
        L[h0 + j] += s * 0.8;
        R[h0 + j] += s;
      }
    }
  }

  // Entrada de 1,5 s e saída de 3 s (o vídeo também controla o volume).
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const g = smooth(t / 1.5) * smooth((seconds - t) / 3);
    L[i] *= g;
    R[i] *= g;
  }
  return [L, R];
}

/** Acorde final (dó com nona) que floresce na assinatura: pad + nota aguda + cauda de reverberação. */
function ending(seconds) {
  const n = Math.round(seconds * RATE);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const notes = [36, 48, 55, 62, 64, 67, 72];
  const revL = reverb(0);
  const revR = reverb(31);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let s = 0;
    notes.forEach((m, v) => {
      const p = TAU * midi(m) * t * (1 + 0.0009 * Math.sin(TAU * 0.3 * t + v));
      s += (Math.sin(p) + 0.3 * Math.sin(2 * p) * Math.exp(-t / 0.8)) * (v === 0 ? 0.9 : 0.5);
    });
    const env = (1 - Math.exp(-t / 0.05)) * Math.exp(-t / 1.6) * smooth((seconds - t) / 0.4);
    const bell = Math.sin(TAU * midi(84) * t) * Math.exp(-t / 0.9) * (1 - Math.exp(-t / 0.003)) * 0.35;
    const dry = (s * 0.06 + bell * 0.2) * env;
    L[i] = dry + revL(dry) * 0.6;
    R[i] = dry + revR(dry) * 0.6;
  }
  return [L, R];
}

function finish([L, R], peakDb) {
  let peak = 0;
  for (let i = 0; i < L.length; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = peak ? 10 ** (peakDb / 20) / peak : 0;
  for (let i = 0; i < L.length; i++) {
    L[i] = Math.tanh(L[i] * g * 1.1) / 1.1;
    R[i] = Math.tanh(R[i] * g * 1.1) / 1.1;
  }
  return [L, R];
}

function wav(path, [L, R]) {
  const data = Buffer.alloc(L.length * 4);
  for (let i = 0; i < L.length; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 4, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

/** WAV → AAC (m4a) com o ffmpeg que vem com o Remotion (sem instalar nada). */
function encode(name, stereo) {
  const src = join(TMP, `${name}.wav`);
  wav(src, stereo);
  const req = createRequire(import.meta.url);
  const dir = dirname(req.resolve(`@remotion/compositor-${process.platform}-${process.arch}/package.json`));
  execFileSync(join(dir, "ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-c:a", "aac", "-b:a", "112k", "-movflags", "+faststart", "-f", "mp4", join(OUT, `${name}.m4a`)], {
    env: { ...process.env, DYLD_LIBRARY_PATH: dir, LD_LIBRARY_PATH: dir },
  });
  console.log(`${name}.m4a: ${(stereo[0].length / RATE).toFixed(1)} s`);
}

mkdirSync(TMP, { recursive: true });
const SECONDS = 72;
encode("calma-a", finish(bed({ seconds: SECONDS, bpm: 84, progression: ["C", "Am", "F", "G"], barsPerChord: 2, calm: true, seed: 11 }), -3));
encode("calma-b", finish(bed({ seconds: SECONDS, bpm: 80, progression: ["F", "C", "Am", "G"], barsPerChord: 2, calm: true, seed: 23 }), -3));
encode("dinamica-a", finish(bed({ seconds: SECONDS, bpm: 100, progression: ["Am", "F", "C", "G"], barsPerChord: 1, calm: false, seed: 37 }), -3));
encode("dinamica-b", finish(bed({ seconds: SECONDS, bpm: 104, progression: ["F", "G", "Am", "C"], barsPerChord: 1, calm: false, seed: 41 }), -3));
encode("final", finish(ending(4.5), -4));
rmSync(TMP, { recursive: true, force: true });
