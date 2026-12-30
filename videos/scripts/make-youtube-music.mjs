// Trilha do teaser do YouTube (29/11/2026), composta no ElevenLabs Music (music_v2_5) com um plano por capítulo
// derivado da linha do tempo do vídeo. Gasto autorizado pelo fundador em 29/11/2026.
// Uso: node --env-file=.env.local --experimental-strip-types videos/scripts/make-youtube-music.mjs [teaser|dores]
// Saída: videos/public/music/youtube-<vídeo>.mp3 (MP3 48 kHz 320 kbps). A chave nunca é impressa.
// O music_v2_5 não respeita a duração das seções: depois de gerar, meça a pausa e o drop e retime o vídeo à música.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const VIDEO = process.argv[2] ?? "teaser";
if (!["teaser", "dores", "escala", "funil", "tempo", "teaser2", "anuncios", "apresentacao"].includes(VIDEO)) {
  console.error("vídeo desconhecido:", VIDEO);
  process.exit(1);
}
// Vídeo longo narrado: uma trilha única de fundo (duração em segundos no 2º argumento), sem seções.
const LONG = VIDEO === "apresentacao";
const { SCENES } = LONG
  ? { SCENES: [{ id: "fundo", seconds: Number(process.argv[3] ?? 360), dark: false }] }
  : await import(VIDEO === "teaser" ? "../src/youtube/timeline.ts" : `../src/youtube/${VIDEO}/timeline.ts`);

const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) {
  console.error("ELEVENLABS_API_KEY ausente em .env.local");
  process.exit(1);
}

const TAIL_MS = 2500;
const BASE = ["minimal electronic", "cinematic", "optimistic", "modern tech product launch", "clean production", "instrumental", "warm analog synths"];

/** Direção musical de cada capítulo (mesmo id de SCENES). */
const TEASER = {
  abertura: ["[Intro]\nDark, tense, sparse. Low sustained pad, distant pulse, no drums. Ends on a rising swell.", ["dark ambient pad", "sub bass drone", "tension", "no drums"]],
  ideia: ["[Build]\nA light ticking pulse enters, curious and bright, soft plucks.", ["soft plucked synth", "ticking hi-hat", "curious", "light"]],
  autonomo: ["[Build 2]\nSteady electronic pulse, arpeggiator joins, momentum grows.", ["arpeggiated synth", "four on the floor kick, soft", "momentum"]],
  site: ["[Groove]\nFull confident groove, warm bass, crisp drums, feels like launching.", ["full groove", "warm bass", "crisp drums", "confident"]],
  documentos: ["[Groove continues]\nSame groove, slightly lighter, elegant keys on top.", ["elegant electric piano", "groove", "steady"]],
  tarefas: ["[Groove 2]\nKeeps the groove, adds a small melodic hook.", ["melodic hook", "groove", "driving"]],
  noite: ["[Breakdown]\nNight. Drums drop out, sparse piano and soft pad, calm and intimate; at the end a gentle riser into the drop.", ["sparse piano", "soft pad", "night", "calm", "riser at end"]],
  crescimento: ["[Drop]\nMaximum energy, euphoric drop, big drums, bright synth lead, wide and uplifting.", ["euphoric drop", "big drums", "bright synth lead", "uplifting", "energetic"]],
  portfolio: ["[Outro build]\nSustains the energy, then pulls back to a single big hit at the end.", ["sustained energy", "anthemic", "final hit"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const DORES = {
  caos: ["[Intro - chaos]\nAnxious, busy, cluttered. Fast ticking clock, notification-like blips, tension rising and accelerating, then a sudden cut to silence at the very end.", ["anxious", "ticking clock", "glitchy blips", "accelerating", "tension build", "sudden stop"]],
  umLugar: ["[Relief]\nCalm opens up: one warm wide pad chord, soft and spacious, a breath of relief.", ["warm pad", "spacious", "relief", "calm", "no drums"]],
  assinaturas: ["[Groove 1]\nLight confident pulse starts, soft kick, bright plucks.", ["light groove", "soft kick", "bright plucks", "confident"]],
  plataformas: ["[Groove 2]\nGroove fills out, warm bass joins, steady and clean.", ["full groove", "warm bass", "steady", "clean"]],
  escala: ["[Build]\nDriving momentum, arpeggios multiply, energy builds strongly toward a peak.", ["driving", "arpeggiated synths", "momentum", "build up", "energetic"]],
  estrategista: ["[Breakdown - thinking]\nDrums drop out. Thoughtful, minimal: sparse piano and a low pulse, focused and intelligent; a riser at the end.", ["sparse piano", "low pulse", "thoughtful", "minimal", "riser at end"]],
  resumo: ["[Drop - anthem]\nBig anthemic drop with strong hits on each beat, uplifting and triumphant.", ["anthemic drop", "big drums", "uplifting", "triumphant", "strong hits"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const ESCALA = {
  gargalo: ["[Intro - pressure]\nDark and tense: a heavy low pulse that speeds up like a heartbeat under pressure, ticking, building to a single big hit at the end.", ["dark", "tense", "heartbeat pulse", "ticking", "pressure build", "big hit at end"]],
  abre: ["[Release]\nBright release: the beat opens up into a clean confident groove, arpeggios fanning out, a feeling of things flowing.", ["bright release", "confident groove", "arpeggios", "flowing", "uplifting"]],
  conteudo: ["[Groove]\nSteady upbeat groove, playful plucks on top, rhythmic and busy.", ["upbeat groove", "playful plucks", "rhythmic"]],
  vendas: ["[Groove 2]\nGroove intensifies, warm bass and claps, momentum.", ["warm bass", "claps", "momentum", "driving"]],
  site: ["[Build]\nBuild-up with rising synths and snare rolls, energy climbing.", ["build up", "rising synths", "snare roll", "energy"]],
  noite: ["[Breakdown]\nNight: drums out, soft pad and sparse piano, calm; a riser at the very end.", ["soft pad", "sparse piano", "calm", "night", "riser at end"]],
  portfolio: ["[Drop]\nBig euphoric drop, wide and triumphant, full drums and bright lead.", ["euphoric drop", "big drums", "bright lead", "triumphant", "wide"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const FUNIL = {
  abertura: ["[Intro]\nDark, minimal and a little melancholic: a soft low pulse and a few lonely notes falling, like drops into silence; ends on a rising swell.", ["dark minimal", "soft pulse", "lonely notes", "melancholic", "rising swell at end"]],
  montagem: ["[Build]\nThe beat assembles piece by piece: kick, then hats, then bass, confident and constructive.", ["assembling beat", "constructive", "confident", "building"]],
  topo: ["[Groove]\nBright upbeat groove, energetic plucks, feels like people arriving.", ["bright groove", "upbeat", "energetic plucks"]],
  meio: ["[Groove 2]\nSame groove with a catchy melodic hook, steady flow.", ["catchy hook", "steady flow", "groove"]],
  fundo: ["[Lift]\nLift in energy with claps and a warm rising lead, satisfying.", ["claps", "warm rising lead", "satisfying", "lift"]],
  noite: ["[Breakdown]\nNight: drums out, soft pad and sparse piano, calm; a riser at the very end.", ["soft pad", "sparse piano", "calm", "night", "riser at end"]],
  painel: ["[Drop]\nBig confident drop, wide and triumphant, full drums and bright lead.", ["confident drop", "big drums", "bright lead", "triumphant"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const TEMPO = {
  abertura: ["[Intro]\nQuiet, reflective: soft piano and a gentle clock-like pulse, a little wistful; ends on a soft swell.", ["soft piano", "gentle pulse", "reflective", "wistful", "soft swell"]],
  divisao: ["[Turn]\nA light beat starts, warm and hopeful.", ["light beat", "warm", "hopeful"]],
  manha: ["[Morning groove]\nWarm, steady mid-tempo groove, optimistic and clear.", ["warm groove", "mid-tempo", "optimistic", "clear"]],
  tarde: ["[Afternoon]\nGroove continues with a bit more movement, light percussion and plucks.", ["groove", "light percussion", "plucks", "movement"]],
  noite: ["[Evening]\nCalm evening breakdown: drums drop, warm pad and soft piano, intimate and cozy; a gentle riser at the very end.", ["calm", "warm pad", "soft piano", "cozy", "gentle riser at end"]],
  soma: ["[Return]\nThe beat comes back, confident and warm.", ["beat returns", "confident", "warm"]],
  importa: ["[Uplift]\nEmotional uplifting peak, wide and heartfelt, hopeful melody.", ["uplifting", "heartfelt", "wide", "hopeful melody", "emotional peak"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const TEASER2 = {
  abertura: ["[Intro]\nDark, airy and suspended: soft pads, a little tension, things dissolving; ends on a soft swell.", ["airy pads", "suspense", "dissolving", "soft swell"]],
  site: ["[Groove]\nConfident, clean, minimal electronic groove starts; feels effortless.", ["clean groove", "confident", "effortless", "minimal"]],
  clientes: ["[Groove 2]\nGroove continues, warm bass joins, satisfying.", ["warm bass", "satisfying", "steady"]],
  post: ["[Groove 3]\nLight melodic hook on top, playful.", ["melodic hook", "playful", "light"]],
  semana: ["[Build]\nBuild-up, energy rising.", ["build up", "rising energy"]],
  noite: ["[Breakdown]\nNight: drums out, soft pad and sparse piano, calm; a gentle riser at the very end.", ["calm", "soft pad", "sparse piano", "gentle riser at end"]],
  montagem: ["[Drop]\nConfident uplifting drop, wide, every hit lands.", ["uplifting drop", "confident", "wide", "punchy"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const ANUNCIOS = {
  abertura: ["[Intro]\nDark, airy and suspended: soft pads with a little tension, things dissolving; ends on a soft swell.", ["airy pads", "suspense", "dissolving", "soft swell"]],
  pedido: ["[Groove]\nConfident, clean minimal electronic groove; feels effortless and trustworthy.", ["clean groove", "confident", "trustworthy"]],
  criativos: ["[Creative]\nGroove with bright playful plucks, colorful.", ["bright plucks", "playful", "colorful"]],
  testes: ["[Build]\nRising tension and energy, like a race, building up.", ["rising energy", "build up", "driving"]],
  noite: ["[Breakdown]\nNight: drums out, soft pad and sparse piano, calm and steady; a gentle riser at the very end.", ["calm", "soft pad", "sparse piano", "gentle riser at end"]],
  resumo: ["[Return]\nThe beat returns, confident and clear.", ["beat returns", "confident", "clear"]],
  montagem: ["[Drop]\nUplifting confident drop, wide, cyclical motif.", ["uplifting drop", "wide", "cyclical motif"]],
  fecho: ["[Ending]\nOne warm resolving chord that rings out and fades naturally. No new rhythm.", ["resolving chord", "reverb tail", "warm", "fade out", "no drums"]],
};

const APRESENTACAO = {
  fundo: ["[Bed]\nCalm, warm, unobtrusive background bed for a narrated product explainer. Steady and gently evolving, no drops, no big builds, nothing that competes with a voice. Soft piano, warm pads, a light soft pulse; ends with a gentle resolving fade.", ["calm", "warm", "unobtrusive", "soft piano", "warm pads", "light pulse", "background for voice-over"]],
};

const SECTIONS = { teaser: TEASER, dores: DORES, escala: ESCALA, funil: FUNIL, tempo: TEMPO, teaser2: TEASER2, anuncios: ANUNCIOS, apresentacao: APRESENTACAO }[VIDEO];

// Modo prompt com force_instrumental (fundador, 29/11: a trilha não pode ter voz nem narração). No composition_plan o
// texto de cada seção vira LETRA e sai cantado/narrado; por isso a estrutura vai descrita no prompt, com tempos.
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
let at = 0;
const structure = SCENES.map((s, i) => {
  const [desc, styles] = SECTIONS[s.id];
  const end = at + s.seconds + (i === SCENES.length - 1 ? TAIL_MS / 1000 : 0);
  const line = `${mmss(at)}-${mmss(end)}: ${desc.replace(/^\[[^\]]*\]\n/, "")} (${styles.join(", ")})`;
  at = end;
  return line;
}).join("\n");
const prompt = [
  "Purely instrumental background score for a product video. Absolutely no vocals, no singing, no spoken words, no narration, no voice samples.",
  `Overall style: ${BASE.join(", ")}.`,
  "Structure with approximate timestamps:",
  structure,
].join("\n");
const lengthMs = Math.round(at * 1000);

const res = await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_48000_320", {
  method: "POST",
  headers: { "xi-api-key": KEY, "content-type": "application/json" },
  body: JSON.stringify({ model_id: "music_v2_5", prompt, music_length_ms: lengthMs, force_instrumental: true }),
});
if (!res.ok) {
  console.error(`ElevenLabs recusou (${res.status}):`, (await res.text()).slice(0, 600));
  process.exit(2);
}
const out = join(import.meta.dirname, "..", "public", "music", `youtube-${VIDEO}.mp3`);
writeFileSync(out, Buffer.from(await res.arrayBuffer()));
const cost = res.headers.get("character-cost") ?? res.headers.get("x-character-count");
console.log("ok", out, cost ? `custo informado: ${cost}` : "");
