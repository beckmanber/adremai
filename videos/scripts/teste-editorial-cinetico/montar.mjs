// Monta a linha do tempo do Reel no editorial cinético a partir da narração gerada (tempos por palavra do
// ElevenLabs): posição de cada trecho, momentos da fala que disparam a animação, legendas, efeitos e seções da
// trilha. Saída: videos/src/testes/editorial-cinetico/timeline.json (lido pelo vídeo e pelo áudio).
// Uso: node videos/scripts/teste-editorial-cinetico/montar.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const NARR = join(ROOT, "videos/public/teste-editorial-cinetico/narracao");
const OUT = join(ROOT, "videos/src/testes/editorial-cinetico/timeline.json");
const RAW = JSON.parse(readFileSync(join(NARR, "narracao.json"), "utf8")).paragraphs;
// A voz Marcelo é pausada para Reel; o parâmetro `speed` não teve efeito no eleven_v4. Acelera 10% com atempo
// (WSOLA, preserva o timbre) em cópias na pasta rapido/; os tempos das palavras são reescalados.
const TEMPO = 1.1;
mkdirSync(join(NARR, "rapido"), { recursive: true });
const nar = RAW.map((p) => {
  const file = `rapido/${p.file}`;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", join(NARR, p.file), "-af", `atempo=${TEMPO}`, "-c:a", "libmp3lame", "-q:a", "2", join(NARR, file)]);
  return { ...p, file, duration: p.duration / TEMPO, words: p.words.map((w) => ({ ...w, start: w.start / TEMPO, end: w.end / TEMPO })) };
});

// Trechos na ordem do roteiro, com a pausa antes de cada um (respiro de leitura e de troca de cena).
// `silencio`: tempo só de tela, sem voz (ex.: "Qual é a diferença?" e "Gostei. Segue." aparecem escritos).
const PLANO = [
  { id: "A", gap: 0.5 }, { id: "B", gap: 0.4, beat: true },
  { id: "C", gap: 0.45 }, { id: "D", gap: 0.3 }, { id: "E", gap: 0.25 },
  { silencio: "diferenca", dur: 1.0, gap: 0.45 }, { id: "G", gap: 0.0 }, { id: "I", gap: 0.35 },
  { id: "J", gap: 0.7 }, { id: "K", gap: 0.35 }, { id: "L", gap: 0.4 }, { id: "M", gap: 0.12 },
  { silencio: "gostei", dur: 0.95, gap: 0.3 }, { id: "P", gap: 0.15 },
  { id: "Q", gap: 0.55 }, { id: "R", gap: 0.15 },
  { id: "S", gap: 0.55 }, { id: "T", gap: 0.2 }, { id: "U", gap: 0.15 },
  { id: "V", gap: 0.6 }, { id: "X", gap: 0.4 },
];
const IDS = ["A", "B", "C", "D", "E", "G", "I", "J", "K", "L", "M", "P", "Q", "R", "S", "T", "U", "V", "X"];
if (nar.length !== IDS.length) throw new Error(`narração com ${nar.length} trechos; esperado ${IDS.length}`);

/** Fim real da fala: o modelo deixa silêncio no fim do arquivo; corta onde o último silêncio começa. */
function fimDaFala(file, dur) {
  const log = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${join(NARR, file)}" -af silencedetect=noise=-40dB:d=0.12 -f null - 2>&1`], { encoding: "utf8" });
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const last = starts.at(-1);
  // silêncio final = começou e não terminou antes do fim do arquivo (ou terminou colado no fim)
  if (last !== undefined && (ends.length < starts.length || dur - ends.at(-1) < 0.03)) return last + 0.06;
  return dur;
}
const inicioDaFala = (file) => {
  const log = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${join(NARR, file)}" -af silencedetect=noise=-40dB:d=0.05 -f null - 2>&1`], { encoding: "utf8" });
  const s = log.match(/silence_start: ([\d.]+)/), e = log.match(/silence_end: ([\d.]+)/);
  return s && +s[1] < 0.02 && e ? Math.max(0, +e[1] - 0.04) : 0;
};

const norm = (w) => w.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9-]/g, "");
const clips = [], at = {}, words = {};
let cursor = 0, silencios = {};
const BEAT = 0.5;
let k = 0;
for (const step of PLANO) {
  if (step.silencio) { cursor += step.gap; silencios[step.silencio] = cursor; cursor += step.dur; continue; }
  const p = nar[k], id = IDS[k++];
  if (id !== step.id) throw new Error(`ordem: ${id} ≠ ${step.id}`);
  const a = inicioDaFala(p.file), b = fimDaFala(p.file, p.duration);
  let start = cursor + step.gap;
  if (step.beat) start = Math.ceil(start / BEAT) * BEAT; // o "Não." cai na batida
  const place = start - a; // posição do arquivo; a fala começa em `start`
  clips.push({ id, file: p.file, src: [+a.toFixed(3), +b.toFixed(3)], at: +start.toFixed(3), text: p.text });
  at[id] = { start, end: start + (b - a), place };
  words[id] = p.words.map((w) => ({ n: norm(w.w), t: place + w.start }));
  cursor = start + (b - a);
}
const duration = Math.ceil((cursor + 2.8) * 2) / 2;
const w = (id, word, nth = 0) => {
  const exact = words[id].filter((x) => x.n === norm(word));
  const hits = exact.length ? exact : words[id].filter((x) => x.n.startsWith(norm(word)));
  if (!hits[nth]) throw new Error(`palavra "${word}" não encontrada em ${id}: ${words[id].map((x) => x.n).join(" ")}`);
  return +hits[nth].t.toFixed(3);
};
const s = (id) => +at[id].start.toFixed(3), e = (id) => +at[id].end.toFixed(3);

const cues = {
  typeStart: w("A", "chat"), typeEnd: e("A") - 0.1, nao: s("B"),
  kicker: s("C"), seu: w("C", "seu"), deIA: w("C", "de"), voce: s("D"),
  ele: s("E"), pesquisa: w("E", "pesquisa"), cria: w("E", "cria"), publica: w("E", "publica"), opera: w("E", "opera"), empresa: w("E", "empresa"),
  diferenca: +silencios.diferenca.toFixed(3), chat: s("G"), esquece: w("G", "esquece"),
  cofundador: s("I"), contexto: w("I", "contexto"), negocio: w("I", "negocio"), entrega: w("I", "proximo"),
  nuvio: s("J"), msg1: s("K"), msg2a: s("L"), msg2b: s("M"), fontes: w("M", "com"),
  msg3a: +silencios.gostei.toFixed(3), msg3b: +(silencios.gostei + 0.45).toFixed(3), msg4: s("P"),
  nome: w("P", "nome"), identidade: w("P", "identidade"), site: w("P", "site"), email: w("P", "e-mail"), noar: w("P", "no"),
  continua: s("Q"), it1: s("R"), it2: w("R", "tweets"), it3: w("R", "anuncios"), it4: w("R", "tarefas"),
  ritmo: s("S"), ligue: s("T"), cuida: s("U"),
  fecho: s("V"), trabalha: w("V", "seu"), ideia: s("X"), wordmark: +(s("X") - 0.35).toFixed(3), fim: e("X"),
};
for (const [key, v] of Object.entries(cues)) cues[key] = +(+v).toFixed(3);

const tl = {
  _: "Gerado por videos/scripts/teste-editorial-cinetico/montar.mjs a partir da narração (voz Marcelo Costa, eleven_v4). Tempos em segundos do vídeo final (30 fps). Não editar à mão: mude o roteiro ou o PLANO e rode de novo.",
  duration,
  bpm: 120,
  clips,
  cues,
  captions: [
    { from: s("I"), to: e("I") + 0.15, text: "Seu cofundador guarda o contexto do negócio e entrega o próximo passo." },
    { from: s("J"), to: e("J") + 0.1, text: "Um exemplo: a Nuvio, uma startup fictícia." },
    { from: s("T"), to: e("T") + 0.1, text: "Ligue o que fizer sentido." },
    { from: s("U"), to: e("U") + 0.2, text: "Ele cuida do resto." },
  ],
  sfx: [
    { at: cues.nao, file: "stamp.wav", gain: 0.32 },
    { at: cues.contexto, file: "tick.wav", gain: 0.28 },
    { at: cues.entrega, file: "tick.wav", gain: 0.34 },
    { at: cues.msg1, file: "send.wav", gain: 0.22 },
    { at: cues.msg2a, file: "receive.wav", gain: 0.22 },
    { at: cues.msg3a, file: "send.wav", gain: 0.18 },
    { at: cues.msg4, file: "receive.wav", gain: 0.22 },
    { at: cues.noar, file: "ding.wav", gain: 0.2 },
    { at: cues.ligue + 0.33, file: "click.wav", gain: 0.3 },
    { at: cues.ligue + 0.73, file: "click.wav", gain: 0.3 },
    { at: cues.ligue + 1.13, file: "click.wav", gain: 0.3 },
  ],
  sections: {
    intro: [0, cues.nao], hit: cues.nao, a: [cues.nao + 0.5, cues.diferenca - 0.2], b: [cues.diferenca - 0.2, cues.nuvio - 0.4],
    conversa: [cues.nuvio - 0.4, cues.continua - 0.3], cheio: [cues.continua - 0.3, cues.fecho - 0.5], pausa: [cues.fecho - 0.5, cues.fecho], final: [cues.fecho, duration],
  },
};
writeFileSync(OUT, JSON.stringify(tl, null, 1));
console.log("duração", duration, "s; fala termina em", cues.fim.toFixed(2), "s");
console.log(Object.entries(cues).map(([a, b]) => `${a}=${b}`).join(" "));
