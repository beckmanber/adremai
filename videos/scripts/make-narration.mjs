// Narração do vídeo longo (30/11/2026): lê o roteiro aprovado pelo fundador, gera cada parágrafo no ElevenLabs
// (voz Marcelo Costa, escolhida pelo fundador; eleven_v4; com tempos por caractere) e salva os áudios + um JSON com
// os tempos de cada palavra (para sincronizar o vídeo e gerar as legendas).
// Uso: node --env-file=.env.local videos/scripts/make-narration.mjs [roteiro.md] [pasta-de-saída]
// A chave nunca é impressa. Parágrafos já gerados com o mesmo texto são reaproveitados (sem custo).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..");
const SCRIPT = process.argv[2] ?? join(ROOT, "docs/growth/youtube/roteiros/apresentacao-5min.md");
const OUT = process.argv[3] ?? join(ROOT, "videos/public/narracao/apresentacao");
const VOICE = "bJrNspxJVFovUxNBQ0wh"; // Marcelo Costa (pt-BR)
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error("ELEVENLABS_API_KEY ausente");
mkdirSync(OUT, { recursive: true });

/** Texto falado: parênteses viram pausas naturais; grafias que a voz pronuncia melhor. */
const spoken = (t) =>
  t
    .replace(/\s*\(([^)]*)\)/g, ", $1,")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/,\s*,/g, ",")
    .replace(/\bLinkedin\b/g, "LinkedIn")
    .replace(/\bfacebook\b/g, "Facebook")
    // Fundador, 30/11: "IA" saía como "AI" em inglês; "í-á" foi a grafia escolhida por ele entre 4 amostras.
    .replace(/\bIA\b/g, "í-á")
    // Fundador, 01/12: "Nuvio" se pronuncia NÚ-vio (amostra A).
    .replace(/\bNuvio\b/g, "Núvio")
    .replace(/"/g, "")
    .trim();

const body = readFileSync(SCRIPT, "utf8").split(/^---$/m)[1];
const chapters = [];
for (const line of body.split("\n")) {
  const h = line.match(/^## (\d+)\. (.+?)(?: \(\d+:\d+\))?$/);
  if (h) chapters.push({ n: Number(h[1]), title: h[2].trim(), paragraphs: [] });
  else if (line.trim() && chapters.length) chapters.at(-1).paragraphs.push({ text: line.trim(), spoken: spoken(line.trim()) });
}
const flat = chapters.flatMap((c) => c.paragraphs.map((p, i) => ({ ...p, ch: c.n, i })));

const manifestPath = join(OUT, "narracao.json");
const old = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { paragraphs: [] };
const done = new Map(old.paragraphs.map((p) => [p.spoken, p]));

const out = [];
for (let k = 0; k < flat.length; k++) {
  const p = flat[k];
  const file = `p${String(p.ch).padStart(2, "0")}-${String(p.i).padStart(2, "0")}.mp3`;
  const prev = done.get(p.spoken);
  if (prev && existsSync(join(OUT, prev.file))) {
    out.push({ ...prev, ch: p.ch, i: p.i, text: p.text });
    continue;
  }
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": KEY, "content-type": "application/json" },
    body: JSON.stringify({
      text: p.spoken,
      model_id: "eleven_v4",
      language_code: "pt",
      // ELEVEN_SPEED (0,7–1,2) acelera a fala no próprio modelo; sem ela, a velocidade padrão da voz.
      voice_settings: { stability: 0.55, similarity_boost: 0.75, ...(process.env.ELEVEN_SPEED ? { speed: Number(process.env.ELEVEN_SPEED) } : {}) },
      previous_text: flat[k - 1]?.spoken,
      next_text: flat[k + 1]?.spoken,
    }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  writeFileSync(join(OUT, file), Buffer.from(j.audio_base64, "base64"));
  const a = j.alignment;
  const words = [];
  let cur = null;
  a.characters.forEach((ch, idx) => {
    if (/\s/.test(ch)) {
      if (cur) words.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { w: "", start: a.character_start_times_seconds[idx], end: 0 };
    cur.w += ch;
    cur.end = a.character_end_times_seconds[idx];
  });
  if (cur) words.push(cur);
  const duration = a.character_end_times_seconds.at(-1);
  out.push({ ch: p.ch, i: p.i, text: p.text, spoken: p.spoken, file, duration, words });
  console.log(file, duration.toFixed(1), "s");
}

writeFileSync(manifestPath, JSON.stringify({ voice: VOICE, chapters: chapters.map((c) => ({ n: c.n, title: c.title })), paragraphs: out }, null, 1));
console.log("total de fala", out.reduce((s, p) => s + p.duration, 0).toFixed(1), "s em", out.length, "parágrafos");
