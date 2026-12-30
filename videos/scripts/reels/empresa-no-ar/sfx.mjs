// Efeitos sonoros do Reel "Em 20 minutos, a empresa no ar" (08/12/2026), gerados no ElevenLabs (eleven_text_to_sound_v3)
// como uma família só: secos, curtos, quentes, de interface. Cada um é normalizado para o mesmo pico, para que os
// ganhos do montar.mjs sejam comparáveis. A chave nunca é impressa; arquivos já gerados são reaproveitados.
// Uso: node --env-file=.env.local videos/scripts/reels/empresa-no-ar/sfx.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const OUT = join(ROOT, "videos/public/reels/empresa-no-ar/sfx");
const KEY = process.env.ELEVENLABS_API_KEY;
if (!KEY) throw new Error("ELEVENLABS_API_KEY ausente");
mkdirSync(OUT, { recursive: true });

const SONS = {
  digitar: { text: "Soft quiet typing on a premium laptop keyboard, a short sentence, close and dry, no room, no music", dur: 1.6 },
  enviar: { text: "Soft airy message-sent swoosh, minimal modern app interface sound, clean and dry, very short", dur: 0.6 },
  papel: { text: "A single clean sheet of thick paper sliding open quickly, soft and crisp, close mic, dry, minimal", dur: 0.8 },
  noite: { text: "Soft low warm whoosh rising and settling, subtle cinematic transition, smooth, no impact, minimal", dur: 1.0 },
  cartao: { text: "A thin card sliding into place on a soft surface, subtle and dry, short user interface motion sound", dur: 0.5 },
  feito: { text: "Warm soft wooden marimba single note confirmation, gentle, short, minimal app success sound, dry", dur: 0.6 },
  envio: { text: "Very soft muted wooden tap, tiny, dry, minimal interface tick", dur: 0.5 },
};

for (const [nome, s] of Object.entries(SONS)) {
  const wav = join(OUT, `${nome}.wav`);
  if (existsSync(wav)) continue;
  const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": KEY, "content-type": "application/json" },
    body: JSON.stringify({ text: s.text, model_id: "eleven_text_to_sound_v3", duration_seconds: s.dur, prompt_influence: 0.6 }),
  });
  if (!res.ok) throw new Error(`ElevenLabs ${nome} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const mp3 = join(OUT, `${nome}.mp3`);
  writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
  // pico em -6 dBFS, fade curto no fim (sem estalo) e sem silêncio no começo (o som cai no quadro da ação)
  const vol = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${mp3}" -af volumedetect -f null - 2>&1 | grep max_volume`], { encoding: "utf8" });
  const max = Number(vol.match(/max_volume: (-?[\d.]+)/)[1]);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", mp3, "-af", `volume=${(-6 - max).toFixed(2)}dB,afade=t=out:st=${Math.max(0, s.dur - 0.08)}:d=0.08,silenceremove=start_periods=1:start_threshold=-45dB`, "-ar", "44100", "-ac", "1", wav]);
  console.log(nome, "ok");
}
