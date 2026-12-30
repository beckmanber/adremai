// Reel "Em 20 minutos, a empresa no ar" (08/12/2026). Monta a linha do tempo no editorial cinético a partir da narração gerada (tempos por palavra do
// ElevenLabs): posição de cada trecho, momentos da fala que disparam a animação, legendas, efeitos e seções da
// trilha. Saída: videos/src/reels/empresa-no-ar/timeline.json (lido pelo vídeo e pelo áudio).
// Uso: node videos/scripts/reels/empresa-no-ar/montar.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const NARR = join(ROOT, "videos/public/reels/empresa-no-ar/narracao");
const OUT = join(ROOT, "videos/src/reels/empresa-no-ar/timeline.json");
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
// `silencio`: tempo só de tela, sem voz (o envio da mensagem do fundador).
const PLANO = [
  { id: "A", gap: 1.1 }, { id: "A0", gap: 0.45 }, { silencio: "envio", dur: 0.7, gap: 0.05 },
  { id: "B", gap: 0.55 }, { id: "C", gap: 0.45 }, { id: "D", gap: 0.45 }, { id: "E", gap: 0.45 }, { id: "F", gap: 0.45 },
  { id: "G", gap: 0.8 }, { id: "H", gap: 0.35 }, { id: "I", gap: 0.3 },
  { id: "J", gap: 0.9 }, { id: "K", gap: 0.85 },
  { id: "L", gap: 0.9 }, { id: "M", gap: 0.4 },
];
const IDS = ["A", "A0", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];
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
  exemplo: s("A0"), exNuvio: w("A0", "nuvio"), exAgenda: w("A0", "agenda"),
  ideia: s("A"), ideiaW: w("A", "ideia"), digita: e("A") + 0.1, envia: +(silencios.envio + 0.25).toFixed(3),
  vinte: s("B"), pe: w("B", "pe"),
  pesquisa: s("C"), entregue: w("C", "entregue"),
  marca: s("D"), nuvio: w("D", "nuvio"),
  site: s("E"), noar: w("E", "no"),
  email: s("F"), funcionando: w("F", "funcionando"), fimF: e("F"),
  depois: s("G"), clientes: w("G", "clientes"),
  trinta: s("H"), encontradas: w("H", "encontradas"),
  cada: s("I"), endereco: w("I", "endereco"), fimI: e("I"),
  amanha: s("J"), segundo: w("J", "segundo"), respondeu: w("J", "respondeu"),
  dia: s("K"), ele: w("K", "ele"), trabalhando: w("K", "trabalhando"),
  fecho: s("L"), trabalha: w("L", "seu"), ideiaF: s("M"), wordmark: +(s("M") - 0.35).toFixed(3), fim: e("M"),
};
for (const [key, v] of Object.entries(cues)) cues[key] = +(+v).toFixed(3);

// Envios da prospecção: um tique por clínica visível, espalhados pela fala "Um e-mail para cada uma…".
const ENVIOS = Array.from({ length: 7 }, (_, i) => +(cues.cada + 0.15 + i * ((cues.fimI - cues.cada) / 7)).toFixed(3));

// Trocas de fundo (as mesmas de EmpresaNoAr.tsx) e caminho dos efeitos (relativo a videos/public).
const TROCA = { P0: cues.vinte - 0.35, N1: cues.depois - 0.45, P2: cues.dia - 0.4, N3: cues.fecho - 0.35 };
const X = (nome) => `reels/empresa-no-ar/sfx/${nome}.wav`;

const tl = {
  _: "Gerado por videos/scripts/reels/empresa-no-ar/montar.mjs a partir da narração (voz Marcelo Costa, eleven_v4). Tempos em segundos do vídeo final (30 fps). Não editar à mão: mude o roteiro ou o PLANO e rode de novo.",
  duration,
  bpm: 120,
  clips,
  cues,
  envios: ENVIOS,
  captions: [
    { from: s("I"), to: e("I") + 0.15, text: "Um e-mail para cada uma, do endereço da Nuvio." },
  ],
  // Família de efeitos gerada no ElevenLabs (sfx.mjs): transições de fundo, cartões que entram, selos de entregue,
  // envios da prospecção. Baixos e secos; a voz sempre na frente.
  sfx: [
    { at: cues.digita, file: X("digitar"), gain: 0.16 },
    { at: cues.envia, file: X("enviar"), gain: 0.22 },
    { at: TROCA.P0 - 0.05, file: X("papel"), gain: 0.2 },
    ...[cues.pesquisa, cues.marca, cues.site, cues.email].map((at) => ({ at: at - 0.05, file: X("cartao"), gain: 0.16 })),
    ...[cues.entregue, cues.nuvio + 0.3, cues.noar, cues.funcionando].map((at) => ({ at, file: X("feito"), gain: 0.2 })),
    { at: TROCA.N1 - 0.1, file: X("noite"), gain: 0.2 },
    { at: cues.depois + 0.55, file: X("cartao"), gain: 0.16 },
    ...ENVIOS.map((at, i) => ({ at, file: X("envio"), gain: 0.13 + (i % 2) * 0.02 })),
    { at: cues.amanha - 0.05, file: X("cartao"), gain: 0.18 },
    { at: TROCA.P2 - 0.05, file: X("papel"), gain: 0.18 },
    { at: TROCA.N3 - 0.1, file: X("noite"), gain: 0.2 },
  ],
  sections: {
    intro: [0, cues.vinte - 0.2], hit: cues.vinte - 0.2, a: [cues.vinte + 0.3, cues.depois - 0.4], b: [cues.depois - 0.4, cues.amanha - 0.4],
    conversa: [cues.amanha - 0.4, cues.dia - 0.4], cheio: [cues.dia - 0.4, cues.fecho - 0.5], pausa: [cues.fecho - 0.5, cues.fecho], final: [cues.fecho, duration],
  },
};
writeFileSync(OUT, JSON.stringify(tl, null, 1));
console.log("duração", duration, "s; fala termina em", cues.fim.toFixed(2), "s");
console.log(Object.entries(cues).map(([a, b]) => `${a}=${b}`).join(" "));
