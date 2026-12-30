// Trilha de fundo do vídeo longo narrado (30/11/2026). Uma geração única de ~6 min volta quebrada (3,6 s, sem erro),
// então gera em duas partes instrumentais e cruza as duas na virada para o capítulo "Crescer".
// Uso: node --env-file=.env.local videos/scripts/make-long-music.mjs <total_s> <virada_s>
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const KEY = process.env.ELEVENLABS_API_KEY;
const [total, cut] = [Number(process.argv[2] ?? 357), Number(process.argv[3] ?? 234)];
const XF = 4;
const dir = join(import.meta.dirname, "..", "public", "music");
const base = "Purely instrumental background bed for a narrated product explainer. Absolutely no vocals, no singing, no spoken words. Calm, warm and unobtrusive, never competing with a voice; soft piano, warm pads and a light soft pulse.";
const parts = [
  ["a", cut + XF, `${base} Steady and gently evolving, reflective at the start and slowly more hopeful. No drops, no big builds.`],
  ["b", total - cut + 3, `${base} A little more forward momentum and optimism (light percussion), still gentle under a voice; ends with a warm resolving fade.`],
];
for (const [name, secs, prompt] of parts) {
  const r = await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_48000_320", { method: "POST", headers: { "xi-api-key": KEY, "content-type": "application/json" }, body: JSON.stringify({ model_id: "music_v2_5", prompt, music_length_ms: Math.round(secs * 1000), force_instrumental: true }) });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 300)}`);
  writeFileSync(join(dir, "..", "..", "out", "review", `longo-${name}.mp3`), Buffer.from(await r.arrayBuffer()));
  console.log(name, "ok", secs, "s");
}
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", join(dir, "..", "..", "out", "review", "longo-a.mp3"), "-i", join(dir, "..", "..", "out", "review", "longo-b.mp3"), "-filter_complex", `acrossfade=d=${XF}:c1=tri:c2=tri`, "-b:a", "320k", join(dir, "youtube-apresentacao.mp3")]);
console.log("ok", join(dir, "youtube-apresentacao.mp3"));
