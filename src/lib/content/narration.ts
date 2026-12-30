import { writeFile } from "node:fs/promises";
import type { ReelScript } from "./script";

import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

// Narração dos Reels pelo ElevenLabs (D42). Voz: "Marcelo Costa" desde 04/12/2026 (fundador: a mesma do vídeo
// longo do YouTube; antes, "Mário", escolhida em 04/11/2026). Biblioteca de vozes do ElevenLabs, pt-BR; NÃO é a
// voz do fundador. Liga com ELEVENLABS_API_KEY no ambiente
// do worker e `narration = true` na configuração (`npm run ig -- narracao on`). Uso comercial (Instagram da
// marca) exige plano pago com licença comercial no ElevenLabs. Uma chamada por Reel (texto inteiro), com tempo
// por caractere (with-timestamps), para sincronizar a legenda e medir quanto cada cena fala.

/** Voz padrão da marca (id não é segredo); ELEVENLABS_VOICE_ID troca. */
export const DEFAULT_VOICE_ID = "bJrNspxJVFovUxNBQ0wh";
/** Modelo padrão: Eleven v4 (pt-BR, maior qualidade); ELEVENLABS_MODEL_ID troca. */
const DEFAULT_MODEL_ID = "eleven_v4";

export type NarrationConfig = { apiKey: string; voiceId: string; modelId: string };

export function narrationConfig(env: NodeJS.ProcessEnv = process.env): NarrationConfig | null {
  if (!env.ELEVENLABS_API_KEY) return null;
  return { apiKey: env.ELEVENLABS_API_KEY, voiceId: env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE_ID, modelId: env.ELEVENLABS_MODEL_ID || DEFAULT_MODEL_ID };
}

type Alignment = { characters: string[]; characterStartTimesSeconds: number[]; characterEndTimesSeconds: number[] };
/** Trecho falado de cada cena dentro do áudio único (segundos do áudio) e frases da legenda por cena. */
export type NarrationTrack = {
  audioPath: string;
  sceneSeconds: number[];
  segments: { start: number; end: number }[];
  cues: { scene: number; text: string; start: number; end: number }[];
  /** Cada palavra falada, com o início em segundos dentro do trecho da própria cena (sincronia do motion). */
  words: VoiceWord[];
  characters: number;
};

/** Palavra da narração: cena, texto e início relativo ao começo da fala da cena. */
export type VoiceWord = { scene: number; text: string; at: number };

/** Palavras por frase da legenda: até duas linhas curtas no celular. */
const CUE_WORDS = 6;

/** Pausa entre cenas, em texto (o modelo de voz faz a respiração). */
const JOIN = " ... ";

/**
 * Converte o alinhamento por caractere em: duração falada de cada cena e frases com tempo (legenda).
 * Função pura (testada sem rede).
 */
export function alignScenes(texts: string[], al: Alignment) {
  const full = texts.join(JOIN);
  const starts = al.characterStartTimesSeconds;
  const ends = al.characterEndTimesSeconds;
  const at = (i: number) => Math.min(Math.max(i, 0), starts.length - 1);
  const sceneSeconds: number[] = [];
  const segments: { start: number; end: number }[] = [];
  const cues: { scene: number; text: string; start: number; end: number }[] = [];
  const words: VoiceWord[] = [];
  let offset = 0;
  texts.forEach((t, k) => {
    if (!t.trim()) {
      sceneSeconds.push(0);
      segments.push({ start: 0, end: 0 });
      offset += t.length + JOIN.length;
      return;
    }
    const s = starts[at(offset)];
    const e = ends[at(offset + t.length - 1)];
    sceneSeconds.push(Math.max(0, e - s));
    segments.push({ start: s, end: e });
    for (const m of t.matchAll(/\S+/g)) words.push({ scene: k, text: m[0], at: Math.max(0, starts[at(offset + m.index)] - s) });
    // Frases curtas (até ~6 palavras) para a legenda, com o tempo do primeiro e do último caractere.
    let p = 0;
    for (const sentence of t.split(/(?<=[.!?])\s+/)) {
      const ws = sentence.split(" ");
      for (let i = 0; i < ws.length; i += CUE_WORDS) {
        const chunk = ws.slice(i, i + CUE_WORDS).join(" ");
        const idx = t.indexOf(chunk, p);
        if (idx < 0) continue;
        cues.push({ scene: k, text: chunk, start: starts[at(offset + idx)], end: ends[at(offset + idx + chunk.length - 1)] });
        p = idx + chunk.length;
      }
    }
    offset += t.length + (k < texts.length - 1 ? JOIN.length : 0);
  });
  void full;
  return { sceneSeconds, segments, cues, words };
}

/**
 * Grafia para a voz (só no texto enviado ao ElevenLabs; roteiro, manchete e legenda continuam com a escrita normal).
 * "IA" sai em inglês ("ei-ai") com a voz da marca; "i-á" sai em português. Medido no áudio em 10/11/2026, a pedido
 * do fundador ("ele está falando IA em inglês"). Com a voz Marcelo Costa (04/12/2026), a grafia é "í-á", escolhida pelo
 * fundador entre quatro amostras (30/11/2026); "Nuvio" se fala "Núvio" (fundador, 01/12/2026).
 */
const SPOKEN: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])IA(?![\p{L}\p{N}])/gu, "í-á"],
  [/(?<![\p{L}\p{N}])[Nn]uvio(?![\p{L}\p{N}])/gu, "Núvio"],
];

/**
 * Texto falado e, para cada caractere do texto original, o primeiro e o último caractere correspondentes no texto
 * falado (o alinhamento do ElevenLabs volta para as posições do texto original). Função pura.
 */
export function spokenText(text: string): { text: string; first: number[]; last: number[] } {
  const hits: { at: number; len: number; to: string }[] = [];
  for (const [re, to] of SPOKEN) for (const m of text.matchAll(re)) hits.push({ at: m.index, len: m[0].length, to });
  hits.sort((x, y) => x.at - y.at);
  let out = "";
  const first: number[] = [];
  const last: number[] = [];
  let i = 0;
  for (const h of hits) {
    if (h.at < i) continue;
    for (; i < h.at; i++) { first.push(out.length); last.push(out.length); out += text[i]; }
    for (let k = 0; k < h.len; k++) { first.push(out.length); last.push(out.length + h.to.length - 1); }
    out += h.to;
    i = h.at + h.len;
  }
  for (; i < text.length; i++) { first.push(out.length); last.push(out.length); out += text[i]; }
  return { text: out, first, last };
}

/** Parte do cliente usada aqui (permite simular nos testes). */
export type TtsClient = Pick<ElevenLabsClient["textToSpeech"], "convertWithTimestamps">;

export async function synthesize(cfg: NarrationConfig, script: ReelScript, outPath: string, tts?: TtsClient): Promise<NarrationTrack | null> {
  const texts = script.cenas.map((c) => c.narracao ?? "");
  if (!texts.some((t) => t.trim())) return null;
  const client = tts ?? new ElevenLabsClient({ apiKey: cfg.apiKey, maxRetries: 0 }).textToSpeech;
  const spoken = spokenText(texts.join(JOIN));
  let body: { audioBase64: string; alignment?: Alignment };
  try {
    body = await client.convertWithTimestamps(cfg.voiceId, {
      text: spoken.text, modelId: cfg.modelId, languageCode: "pt", outputFormat: "mp3_44100_128",
    });
  } catch (e) {
    throw new Error(`ElevenLabs: ${String((e as Error)?.message ?? e).slice(0, 200).split(cfg.apiKey).join("[chave]")}`);
  }
  if (!body.alignment) throw new Error("ElevenLabs: resposta sem alinhamento por caractere");
  await writeFile(outPath, Buffer.from(body.audioBase64, "base64"));
  // O alinhamento vem nas posições do texto falado; volta para as do texto original.
  const got = body.alignment;
  const pick = (list: number[], i: number) => list[Math.min(Math.max(i, 0), list.length - 1)];
  const alignment: Alignment = {
    characters: [...texts.join(JOIN)],
    characterStartTimesSeconds: spoken.first.map((i) => pick(got.characterStartTimesSeconds, i)),
    characterEndTimesSeconds: spoken.last.map((i) => pick(got.characterEndTimesSeconds, i)),
  };
  const { sceneSeconds, segments, cues, words } = alignScenes(texts, alignment);
  return { audioPath: outPath, sceneSeconds, segments, cues, words, characters: texts.join(JOIN).length };
}
