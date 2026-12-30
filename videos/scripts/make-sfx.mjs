// Sintetiza os efeitos sonoros dos vídeos (sem samples de terceiros, sem questão de licença).
// Saída determinística em videos/public/sfx/*.wav (48 kHz, mono, 16 bits).
// Uso: node videos/scripts/make-sfx.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 48000;
const OUT = join(import.meta.dirname, "..", "public", "sfx");

/** Ruído branco determinístico (xorshift), para o arquivo sair igual a cada execução. */
function noise(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
}

/** Filtro passa-baixa de um polo com corte variável. */
function lowpass() {
  let y = 0;
  return (x, cutoff) => {
    const a = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE);
    y += a * (x - y);
    return y;
  };
}

function highpass() {
  const lp = lowpass();
  return (x, cutoff) => x - lp(x, cutoff);
}

function render(seconds, fn) {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = fn(i / RATE, i);
  return out;
}

/** Normaliza para o pico pedido (em dBFS) e aplica fade curto no fim para não estalar. */
function finish(buf, peakDb) {
  let peak = 0;
  for (const v of buf) peak = Math.max(peak, Math.abs(v));
  const gain = peak ? 10 ** (peakDb / 20) / peak : 0;
  const fade = Math.round(0.01 * RATE);
  return buf.map((v, i) => v * gain * Math.min(1, (buf.length - 1 - i) / fade));
}

function wav(name, buf) {
  const data = Buffer.alloc(buf.length * 2);
  buf.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  writeFileSync(join(OUT, name), Buffer.concat([h, data]));
  console.log(`${name}: ${(buf.length / RATE).toFixed(2)} s`);
}

/** Ar deslocado pela queda: ruído que sobe de volume e de brilho até o impacto. */
function fall(seconds) {
  const rnd = noise(7);
  const hp = highpass();
  const lp = lowpass();
  return render(seconds, (t) => {
    const p = t / seconds;
    const env = p ** 2.2 * (1 - Math.exp(-(seconds - t) * 400));
    return lp(hp(rnd(), 300), 600 + 3400 * p ** 2) * env;
  });
}

/** Batida de um objeto pequeno e firme sobre uma mesa: corpo grave curto, estalo médio e transiente. */
function tap(pitch, seed) {
  const rnd = noise(seed);
  const lp = lowpass();
  return render(0.35, (t) => {
    const body = Math.sin(2 * Math.PI * 150 * pitch * t) * Math.exp(-t / 0.055);
    const knock = 0.55 * Math.sin(2 * Math.PI * 920 * pitch * t) * Math.exp(-t / 0.018);
    const ring = 0.18 * Math.sin(2 * Math.PI * 2310 * pitch * t) * Math.exp(-t / 0.01);
    const click = 0.5 * lp(rnd(), 5000) * Math.exp(-t / 0.003);
    return (body + knock + ring + click) * (1 - Math.exp(-t * 4000));
  });
}

/** Respingo molhado: ruído filtrado com estalo de bolhas curtas logo depois do impacto. */
function splat(seconds, seed, bright) {
  const rnd = noise(seed);
  const pop = noise(seed + 100);
  const hp = highpass();
  const lp = lowpass();
  return render(seconds, (t) => {
    const wet = lp(hp(rnd(), 400), 1800 * bright + 2500 * Math.exp(-t / 0.03)) * Math.exp(-t / 0.07);
    // Bolhas: pequenos estalos espaçados que somem rápido.
    const bubbles = pop() > 0.9965 ? Math.exp(-t / 0.12) * 0.8 : 0;
    return (wet + bubbles) * (1 - Math.exp(-t * 3000));
  });
}

/** Sopro largo e grave enquanto a palavra se abre. */
function swell(seconds) {
  const rnd = noise(21);
  const hp = highpass();
  const lp = lowpass();
  return render(seconds, (t) => {
    const p = t / seconds;
    const env = Math.sin(Math.PI * Math.min(1, p * 1.15)) ** 2;
    return lp(hp(rnd(), 120), 500 + 900 * Math.sin(Math.PI * p)) * env;
  });
}

/** Nota única, macia, tipo piano abafado: fecha a assinatura sem virar jingle. */
function note(freq, seconds) {
  const lp = lowpass();
  const partials = [
    [1, 1, 1.4],
    [2, 0.32, 0.7],
    [3, 0.1, 0.4],
    [4.02, 0.05, 0.25],
  ];
  return render(seconds, (t) => {
    let v = 0;
    for (const [mult, amp, decay] of partials) v += amp * Math.sin(2 * Math.PI * freq * mult * t) * Math.exp(-t / decay);
    return lp(v * (1 - Math.exp(-t * 300)), 2600);
  });
}

/** Corte de ar: ruído com filtro que sobe e desce (passagem rápida pela câmera). */
function whoosh(seconds, seed) {
  const rnd = noise(seed);
  const hp = highpass();
  const lp = lowpass();
  return render(seconds, (t) => {
    const p = t / seconds;
    const env = Math.sin(Math.PI * p) ** 3;
    return lp(hp(rnd(), 200), 400 + 4200 * Math.sin(Math.PI * p) ** 2) * env;
  });
}

/** Lápis no papel: atrito em rajadas irregulares. */
function scribble(seconds, seed) {
  const rnd = noise(seed);
  const hp = highpass();
  const lp = lowpass();
  return render(seconds, (t) => {
    const strokes = 0.55 + 0.45 * Math.sin(2 * Math.PI * 7.3 * t) * Math.sin(2 * Math.PI * 2.1 * t + 1);
    const env = Math.min(1, t / 0.03) * Math.min(1, (seconds - t) / 0.08);
    return lp(hp(rnd(), 1800), 6000) * strokes * env;
  });
}

/** Estalo macio de interface: senoide curta com queda de afinação. */
function pop(freq, seconds) {
  return render(seconds, (t) => {
    const f = freq * (1 + 0.6 * Math.exp(-t / 0.012));
    return Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.035) * (1 - Math.exp(-t * 2000));
  });
}

/** Notificação: duas notas de sino, discretas. */
function ding(seconds) {
  const bell = (f, t0, t) =>
    t < t0 ? 0 : (Math.sin(2 * Math.PI * f * (t - t0)) + 0.25 * Math.sin(2 * Math.PI * f * 2.76 * (t - t0))) * Math.exp(-(t - t0) / 0.35);
  return render(seconds, (t) => bell(1318.5, 0, t) * 0.8 + bell(1975.5, 0.09, t));
}

/** Impacto grave: senoide que despenca de afinação, com um pouco de ar. */
function boom(seconds, seed) {
  const rnd = noise(seed);
  const lp = lowpass();
  let phase = 0;
  return render(seconds, (t) => {
    phase += (2 * Math.PI * (45 + 70 * Math.exp(-t / 0.05))) / RATE;
    return Math.sin(phase) * Math.exp(-t / 0.35) + 0.25 * lp(rnd(), 900) * Math.exp(-t / 0.08);
  });
}

/** Tecla: estalo curto com um corpo de plástico ressonante. */
function key(seed, body) {
  const rnd = noise(seed);
  const hp = highpass();
  return render(0.06, (t) => {
    const click = hp(rnd(), 2500) * Math.exp(-t / 0.004);
    const thock = Math.sin(2 * Math.PI * body * t) * Math.exp(-t / 0.012) * 0.6;
    return click + thock;
  });
}

/** Envio de mensagem: assobio curto que sobe. */
function send() {
  let phase = 0;
  return render(0.2, (t) => {
    phase += (2 * Math.PI * (420 + 900 * (t / 0.2) ** 1.5)) / RATE;
    return Math.sin(phase) * Math.sin((Math.PI * t) / 0.2) ** 1.5;
  });
}

/** Mensagem recebida: duas notas suaves. */
function receive() {
  const tone = (f, t0, t) => (t < t0 ? 0 : Math.sin(2 * Math.PI * f * (t - t0)) * Math.exp(-(t - t0) / 0.09) * (1 - Math.exp(-(t - t0) * 900)));
  return render(0.45, (t) => tone(659.3, 0, t) + tone(987.8, 0.075, t));
}

/** Tique seco (contadores, catraca). */
function tick(freq) {
  return render(0.03, (t) => Math.sin(2 * Math.PI * freq * t) * Math.exp(-t / 0.004));
}

/** Clique de botão: dois estalos (aperta e solta). */
function click() {
  const rnd = noise(77);
  const lp = lowpass();
  return render(0.12, (t) => {
    const hit = (t0) => (t < t0 ? 0 : (lp(rnd(), 3500) * 0.6 + Math.sin(2 * Math.PI * 1400 * (t - t0))) * Math.exp(-(t - t0) / 0.006));
    return hit(0) + 0.6 * hit(0.055);
  });
}

/** Carimbo: baque grave com estalo. */
function stamp() {
  const rnd = noise(91);
  const lp = lowpass();
  let phase = 0;
  return render(0.35, (t) => {
    phase += (2 * Math.PI * (90 + 160 * Math.exp(-t / 0.02))) / RATE;
    return Math.sin(phase) * Math.exp(-t / 0.08) + 0.7 * lp(rnd(), 2500) * Math.exp(-t / 0.01);
  });
}

/** Papel que sai: sopro curto e brilhante. */
function fwip(seed) {
  const rnd = noise(seed);
  const hp = highpass();
  const lp = lowpass();
  return render(0.28, (t) => {
    const p = t / 0.28;
    return lp(hp(rnd(), 900), 2000 + 7000 * p) * Math.sin(Math.PI * p) ** 2;
  });
}

/** Nota de sino curta (escala pentatônica para os ícones e a paleta). */
function chime(freq) {
  return render(0.9, (t) => {
    const env = Math.exp(-t / 0.28) * (1 - Math.exp(-t * 1500));
    return (Math.sin(2 * Math.PI * freq * t) + 0.18 * Math.sin(2 * Math.PI * freq * 3 * t) * Math.exp(-t / 0.08)) * env;
  });
}

mkdirSync(OUT, { recursive: true });
wav("fall.wav", finish(fall(0.5), -14));
wav("tap.wav", finish(tap(1, 3), -3));
wav("tap-small.wav", finish(tap(1.12, 5), -11));
wav("splat.wav", finish(splat(0.45, 41, 1), -6));
wav("splat-small.wav", finish(splat(0.3, 43, 1.4), -14));
wav("swell.wav", finish(swell(1.4), -16));
wav("note.wav", finish(note(392, 3.2), -9));
wav("whoosh.wav", finish(whoosh(0.6, 51), -10));
wav("whoosh-long.wav", finish(whoosh(1.1, 53), -12));
wav("scribble.wav", finish(scribble(0.5, 57), -16));
wav("pop.wav", finish(pop(880, 0.18), -12));
wav("pop-low.wav", finish(pop(520, 0.2), -12));
wav("ding.wav", finish(ding(1.2), -12));
wav("boom.wav", finish(boom(0.9, 59), -4));
wav("key-1.wav", finish(key(101, 180), -14));
wav("key-2.wav", finish(key(103, 210), -14));
wav("key-3.wav", finish(key(107, 160), -14));
wav("send.wav", finish(send(), -14));
wav("receive.wav", finish(receive(), -12));
wav("tick.wav", finish(tick(2200), -16));
wav("click.wav", finish(click(), -10));
wav("stamp.wav", finish(stamp(), -6));
wav("fwip.wav", finish(fwip(121), -12));
// Pentatônica de dó maior, subindo: uma nota por entrega.
[523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66].forEach((f, i) => wav(`note-${i + 1}.wav`, finish(chime(f), -13)));
