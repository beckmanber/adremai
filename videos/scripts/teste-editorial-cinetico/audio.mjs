// Áudio do Reel no editorial cinético (08/12/2026): faixa de voz (trechos da narração, posicionados pelo montar.mjs),
// trilha eletrônica quente sintetizada aqui (sem samples de terceiros), poucos efeitos secos e a mixagem final.
// Tudo é guiado por videos/src/testes/editorial-cinetico/timeline.json, então a trilha cai na grade dos cortes.
// Uso: node videos/scripts/teste-editorial-cinetico/audio.mjs
// Saída: videos/public/teste-editorial-cinetico/{voz.wav, trilha.wav, mix.wav}
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const TL = JSON.parse(readFileSync(join(ROOT, "videos/src/testes/editorial-cinetico/timeline.json"), "utf8"));
const OUT = join(ROOT, "videos/public/teste-editorial-cinetico");
// Narração: trechos gerados por make-narration.mjs (voz Marcelo Costa) e acelerados por montar.mjs.
const NARR = join(ROOT, "videos/public/teste-editorial-cinetico/narracao");
const SFX = join(ROOT, "videos/public/sfx");
mkdirSync(OUT, { recursive: true });

const RATE = 44100;
const DUR = TL.duration;
const N = Math.round(DUR * RATE);
const TAU = 2 * Math.PI;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ff = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);

// ---------- leitura/escrita de PCM ----------
function readPcm(file, offsetSec = 0, durSec) {
  const args = ["-hide_banner", "-loglevel", "error", "-ss", String(offsetSec)];
  if (durSec) args.push("-t", String(durSec));
  args.push("-i", file, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-");
  const b = execFileSync("ffmpeg", args, { maxBuffer: 1 << 30 });
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
function wav(path, L, R = L) {
  const data = Buffer.alloc(L.length * 4);
  for (let i = 0; i < L.length; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 4, 28);
  h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}

// ---------- 1. voz ----------
const voice = new Float32Array(N);
const voiced = new Float32Array(N); // 1 onde há fala (para o ducking)
for (const c of TL.clips) {
  const [a, b] = c.src;
  const x = readPcm(join(NARR, c.file), a, b - a);
  const i0 = Math.round(c.at * RATE);
  const fade = Math.round(0.012 * RATE); // micro-fade nas pontas para não estalar
  for (let j = 0; j < x.length && i0 + j < N; j++) {
    const g = Math.min(1, j / fade, (x.length - 1 - j) / fade);
    voice[i0 + j] += x[j] * g;
    voiced[i0 + j] = 1;
  }
}

// ---------- 2. trilha (120 BPM, ré menor quente) ----------
function noise(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 0xffffffff) * 2 - 1; };
}
function lowpass() { let y = 0; return (x, fc) => (y += (1 - Math.exp((-TAU * fc) / RATE)) * (x - y)); }
function reverb(spread = 0) {
  const combs = [1557, 1617, 1491, 1422].map((d) => ({ buf: new Float32Array(d + spread), i: 0, lp: 0 }));
  const alls = [225, 556].map((d) => ({ buf: new Float32Array(d + spread), i: 0 }));
  return (x) => {
    let y = 0;
    for (const c of combs) { const o = c.buf[c.i]; c.lp = o * 0.6 + c.lp * 0.4; c.buf[c.i] = x + c.lp * 0.8; c.i = (c.i + 1) % c.buf.length; y += o; }
    y *= 0.25;
    for (const a of alls) { const b = a.buf[a.i]; const o = -y + b; a.buf[a.i] = y + b * 0.5; a.i = (a.i + 1) % a.buf.length; y = o; }
    return y;
  };
}
function pingPong(sec, fb) {
  const n = Math.round(sec * RATE); const l = new Float32Array(n); const r = new Float32Array(n); let i = 0;
  return (x) => { const oL = l[i], oR = r[i]; l[i] = x + oR * fb; r[i] = oL * fb; i = (i + 1) % n; return [oL, oR]; };
}

const BEAT = 60 / TL.bpm;
const BAR = BEAT * 4;
const S = TL.sections;
const inSec = (t, [a, b]) => t >= a && t < b;
// Acordes a cada 2 compassos (4 s): Dm9 → B♭maj7 → Fmaj9 → C6/9. raiz grave + vozes do piano elétrico.
const CH = [
  { root: 38, v: [53, 57, 60, 64] },
  { root: 34, v: [50, 53, 57, 62] },
  { root: 41, v: [57, 60, 64, 67] },
  { root: 36, v: [55, 57, 62, 64] },
];
const chordAt = (t) => CH[Math.floor(Math.max(0, t) / (BAR * 2)) % CH.length];
const FINAL = { root: 41, v: [53, 57, 60, 64, 67, 72] }; // Fmaj9 aberto: resolução da assinatura

const ML = new Float32Array(N), MR = new Float32Array(N);
const kickEnv = new Float32Array(N); // para o "pump" do baixo
const add = (i, l, r = l) => { if (i >= 0 && i < N) { ML[i] += l; MR[i] += r; } };

// Pad quente (sempre presente, bem baixo; abre o filtro com a energia da seção)
{
  const ph = new Float64Array(6 * 3);
  const lpL = lowpass(), lpR = lowpass(), rvL = reverb(0), rvR = reverb(29);
  for (let i = 0; i < N; i++) {
    const t = i / RATE;
    const ch = t >= S.final[0] ? FINAL : chordAt(t);
    let l = 0, r = 0;
    ch.v.forEach((m, v) => [-0.004, 0, 0.0045].forEach((d, k) => {
      const idx = v * 3 + k; ph[idx] += (TAU * midi(m - 12) * (1 + d)) / RATE;
      const p = ph[idx]; const w = Math.sin(p) + 0.4 * Math.sin(2 * p) + 0.18 * Math.sin(3 * p);
      const pan = (v / Math.max(1, ch.v.length - 1) - 0.5) * 0.8 + (k - 1) * 0.15;
      l += w * (0.5 - pan * 0.5); r += w * (0.5 + pan * 0.5);
    }));
    const energy = inSec(t, S.cheio) ? 1 : inSec(t, S.conversa) ? 0.55 : t < S.hit ? 0.35 : 0.7;
    const fc = 500 + 900 * energy;
    const gl = lpL(l, fc) * 0.018, gr = lpR(r, fc) * 0.018;
    ML[i] += gl * 0.8 + rvL(gl) * 0.6; MR[i] += gr * 0.8 + rvR(gr) * 0.6;
  }
}

// Piano elétrico (FM): acordes sincopados (tempo 1 e "2-e"), mais leve na conversa.
function ep(t0, notes, vel, decay = 1.1) {
  for (const [v, m] of notes.entries()) {
    const f = midi(m); const i0 = Math.round(t0 * RATE); const len = Math.round(decay * 4 * RATE);
    const pan = (v / Math.max(1, notes.length - 1) - 0.5) * 0.6;
    for (let j = 0; j < len; j++) {
      const tt = j / RATE;
      const idx = 1.6 * Math.exp(-tt / 0.35) + 0.25;
      const mod = Math.sin(TAU * f * tt) * idx;
      const tine = Math.sin(TAU * f * 14 * tt) * Math.exp(-tt / 0.012) * 0.12;
      const env = (1 - Math.exp(-tt / 0.004)) * Math.exp(-tt / decay) * (1 + 0.05 * Math.sin(TAU * 4.5 * tt));
      const s = (Math.sin(TAU * f * tt + mod) + tine) * env * vel;
      add(i0 + j, s * (0.5 - pan * 0.5), s * (0.5 + pan * 0.5));
    }
  }
}
for (let t = 0; t < S.pausa[0]; t += BAR) {
  const ch = chordAt(t);
  const conv = inSec(t, S.conversa);
  const intro = t < S.hit;
  const vel = intro ? 0.028 : conv ? 0.034 : 0.04;
  ep(t, ch.v, vel, conv ? 1.6 : 1.0);
  if (!intro && !conv) ep(t + BEAT * 1.5, ch.v.slice(1), vel * 0.7, 0.5);
  if (conv && Math.round(t / BAR) % 2 === 1) ep(t + BEAT * 2.5, ch.v.slice(2), vel * 0.6, 0.9);
}
// Acorde do "Não." e acorde final da assinatura
ep(S.hit, [50, 57, 60, 64, 69], 0.05, 1.4);
ep(S.final[0], FINAL.v, 0.05, 2.6);

// Baixo: sub com leve saturação; colcheias nas seções com bumbo, notas longas na conversa.
{
  let p = 0;
  for (let i = Math.round(S.a[0] * RATE); i < Math.round(S.pausa[0] * RATE); i++) {
    const t = i / RATE;
    const ch = chordAt(t);
    p += (TAU * midi(ch.root)) / RATE;
    const conv = inSec(t, S.conversa);
    const step = conv ? BAR : BEAT / 2;
    const ph = (t % step) / step;
    const env = conv ? 0.7 * (1 - Math.exp(-(t % step) / 0.02)) * (0.5 + 0.5 * Math.exp(-(t % step) / 1.2)) : (1 - Math.exp(-(t % step) / 0.006)) * Math.exp(-(t % step) / 0.22) * (ph < 0.9 ? 1 : 0.6);
    const x = Math.tanh((Math.sin(p) + 0.3 * Math.sin(2 * p)) * 1.4) * env * 0.12;
    add(i, x);
  }
}

// Bateria: bumbo, chimbal e palma conforme a seção.
const hn = noise(7), lpH = lowpass(), cn = noise(19);
function kick(t0, vel = 1) {
  const i0 = Math.round(t0 * RATE); let ph = 0;
  for (let j = 0; j < 0.45 * RATE; j++) {
    const tt = j / RATE; ph += (TAU * (48 + 75 * Math.exp(-tt / 0.028))) / RATE;
    const s = (Math.sin(ph) * Math.exp(-tt / 0.26) + (j < 60 ? hn() * 0.15 * (1 - j / 60) : 0)) * 0.28 * vel;
    add(i0 + j, s); if (i0 + j < N) kickEnv[i0 + j] = Math.max(kickEnv[i0 + j], Math.exp(-tt / 0.12) * vel);
  }
}
function hat(t0, vel, open = false) {
  const i0 = Math.round(t0 * RATE); const d = open ? 0.11 : 0.025;
  for (let j = 0; j < d * 6 * RATE; j++) { const x = hn(); const s = (x - lpH(x, 6500)) * Math.exp(-(j / RATE) / d) * vel; add(i0 + j, s * 0.85, s); }
}
function clap(t0, vel) {
  const i0 = Math.round(t0 * RATE); const rv = reverb(11); const lp = lowpass();
  for (let j = 0; j < 0.35 * RATE; j++) {
    const tt = j / RATE; const bursts = [0, 0.009, 0.018].reduce((a, o) => a + (tt >= o ? Math.exp(-(tt - o) / 0.006) : 0), 0);
    const x = cn(); const bp = x - lp(x, 1200);
    const dry = bp * (bursts * 0.5 + Math.exp(-tt / 0.06) * 0.6) * vel;
    add(i0 + j, dry + rv(dry) * 0.4);
  }
}
for (let t = 0; t < S.pausa[0] - 0.01; t += BEAT / 4) {
  const b16 = Math.round(t / (BEAT / 4));
  const onBeat = b16 % 4 === 0, beatNo = Math.round(t / BEAT) % 4;
  if (t < S.hit) { if (b16 % 2 === 0 && t > 0.5) hat(t, 0.02 + 0.015 * (t / S.hit)); continue; }
  if (inSec(t, S.a)) { if (onBeat) kick(t, 0.9); if (b16 % 2 === 1) hat(t, 0.026); if (b16 % 4 === 2) hat(t, 0.03, true); }
  else if (inSec(t, S.b)) {
    const esquece = t >= TL.cues.esquece && t < TL.cues.esquece + BEAT * 2; // "esquece": a batida some por um compasso
    if (onBeat && (beatNo === 0 || beatNo === 2) && !esquece) kick(t, 0.85);
    if (b16 % 2 === 1 && !esquece) hat(t, 0.022);
  } else if (inSec(t, S.conversa)) { if (b16 % 4 === 2) hat(t, 0.014); }
  else if (inSec(t, S.cheio)) {
    if (onBeat) kick(t, 1); hat(t, b16 % 2 ? 0.026 : 0.014); if (b16 % 4 === 2) hat(t, 0.03, true);
    if (onBeat && (beatNo === 1 || beatNo === 3)) clap(t, 0.09);
  }
}
kick(S.hit, 1.05);
kick(TL.cues.noar, 0.6); // "no ar"

// Arpejo (só na seção cheia): semicolcheias dos tons do acorde, com eco cruzado.
{
  const echo = pingPong(BEAT * 0.75, 0.35), lp = lowpass(), arp = new Float32Array(N);
  const pat = [0, 2, 1, 3, 2, 0, 3, 1];
  for (let t = S.cheio[0], s = 0; t < S.cheio[1] - 0.01; t += BEAT / 2, s++) {
    const ch = chordAt(t); const m = ch.v[pat[s % 8] % ch.v.length] + 12; const f = midi(m);
    const i0 = Math.round(t * RATE);
    for (let j = 0; j < 0.5 * RATE && i0 + j < N; j++) {
      const tt = j / RATE; const env = (1 - Math.exp(-tt / 0.003)) * Math.exp(-tt / 0.16);
      arp[i0 + j] += (Math.sin(TAU * f * tt) + 0.3 * Math.sin(TAU * 2 * f * tt) * Math.exp(-tt / 0.05)) * env * 0.05 * (s % 4 === 0 ? 1.2 : 1);
    }
  }
  for (let i = 0; i < N; i++) { const d = lp(arp[i], 3200); const [l, r] = echo(d); ML[i] += d + l * 0.45; MR[i] += d + r * 0.45; }
}

// Subida de ruído filtrado antes do "Não." e antes da seção cheia; sino na assinatura.
function riser(t0, t1, vel) {
  const lp = lowpass(), n = noise(3);
  for (let i = Math.round(t0 * RATE); i < Math.round(t1 * RATE); i++) {
    const k = (i / RATE - t0) / (t1 - t0); const x = n(); const s = lp(x, 400 + 5000 * k * k) * k * k * vel; add(i, s * 0.9, s);
  }
}
riser(1.3, S.hit, 0.09);
riser(S.cheio[0] - 1.0, S.cheio[0], 0.06);
{
  const rv = reverb(41); const t0 = TL.cues.wordmark; const f = midi(81);
  for (let j = 0; j < 3.2 * RATE; j++) {
    const tt = j / RATE; const s = (Math.sin(TAU * f * tt) + 0.2 * Math.sin(TAU * 2.76 * f * tt) * Math.exp(-tt / 0.3)) * Math.exp(-tt / 0.9) * (1 - Math.exp(-tt / 0.003)) * 0.035;
    add(Math.round(t0 * RATE) + j, s + rv(s) * 0.5, s + rv(s) * 0.5);
  }
}

// "Pump": o baixo e o pad cedem ao bumbo (sidechain simples aplicado à mistura da trilha, exceto o próprio bumbo seria ideal;
// aqui é leve o bastante para soar como respiração).
for (let i = 0; i < N; i++) { const g = 1 - 0.22 * kickEnv[i]; ML[i] *= g; MR[i] *= g; }

// Fade de entrada curto (a primeira imagem já tem som) e saída longa, sem corte.
for (let i = 0; i < N; i++) {
  const t = i / RATE; const g = smooth(t / 0.25) * smooth((DUR - 0.15 - t) / 3.2);
  ML[i] *= g; MR[i] *= g;
}

// ---------- 3. ducking: a música recua ~10 dB sob a voz ----------
const duck = new Float32Array(N);
{
  let g = 1; const att = 1 - Math.exp(-1 / (0.06 * RATE)), rel = 1 - Math.exp(-1 / (0.35 * RATE));
  // olhar à frente 80 ms: a música já começa a descer antes da sílaba
  const look = Math.round(0.08 * RATE);
  for (let i = 0; i < N; i++) {
    const target = voiced[Math.min(N - 1, i + look)] ? 0.33 : 1;
    g += (target - g) * (target < g ? att : rel); duck[i] = g;
  }
}

// ---------- 4. efeitos ----------
const FX = new Float32Array(N);
for (const s of TL.sfx) {
  const x = readPcm(join(SFX, s.file));
  const i0 = Math.round(s.at * RATE);
  for (let j = 0; j < x.length && i0 + j < N; j++) FX[i0 + j] += x[j] * s.gain;
}

// ---------- 5. mixagem ----------
const peak = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const vp = peak(voice); const vg = 0.7 / vp; // voz com pico em -3 dBFS antes do loudnorm
const mixL = new Float32Array(N), mixR = new Float32Array(N);
const MUSIC = 0.55;
for (let i = 0; i < N; i++) {
  const v = voice[i] * vg;
  mixL[i] = v + ML[i] * MUSIC * duck[i] + FX[i];
  mixR[i] = v + MR[i] * MUSIC * duck[i] + FX[i];
}
wav(join(OUT, "voz.wav"), Float32Array.from(voice, (x) => x * vg));
wav(join(OUT, "trilha.wav"), Float32Array.from(ML, (x) => x * MUSIC), Float32Array.from(MR, (x) => x * MUSIC));
const raw = join(OUT, ".mix-bruto.wav");
wav(raw, mixL, mixR);

// Loudness de Reel: -14 LUFS integrado, pico verdadeiro -1,5 dBTP, em duas passagens (linear, sem bombeamento).
const meas2 = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${raw}" -af loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json -f null - 2>&1`], { encoding: "utf8" });
const m2 = JSON.parse(meas2.slice(meas2.lastIndexOf("{"), meas2.lastIndexOf("}") + 1));
ff(["-i", raw, "-af", `loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${m2.input_i}:measured_TP=${m2.input_tp}:measured_LRA=${m2.input_lra}:measured_thresh=${m2.input_thresh}:offset=${m2.target_offset}:linear=true`, "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", join(OUT, "mix.wav")]);
execFileSync("rm", [raw]);
console.log("mix.wav pronto:", DUR, "s; entrada", m2.input_i, "LUFS →", -14);
