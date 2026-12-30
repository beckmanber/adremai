import { planReel, type TimedBeat, type Transition } from "./beats";
import type { ReelScript, Scene } from "./script";
import type { VoiceWord } from "./narration";

// Duração de cada cena pelo tempo de leitura (manual: "transições rápidas e tempo para ler; nada de
// acelerar a informação"). Função pura, usada pelo Remotion (calculateMetadata) e pelos critérios.

export const FPS = 30;
/** Assinatura final: "a." se abre em "adremai." e assenta no logotipo oficial. */
const SIGNATURE_SECONDS = 4.8;

export function sceneText(s: Scene): string {
  switch (s.tipo) {
    case "gancho": return [s.rotulo ?? "", ...s.linhas].join(" ");
    case "afirmacao": return [s.rotulo, ...s.linhas, s.apoio ?? ""].join(" ");
    case "lista": return [s.titulo, ...s.itens.flatMap((i) => [i.rotulo, i.detalhe ?? ""])].join(" ");
    case "contraste": return [s.titulo, s.antes.rotulo, s.antes.texto, s.depois.rotulo, s.depois.texto].join(" ");
    case "conversa": return s.mensagens.map((m) => m.texto).join(" ");
    case "documento": return [s.rotulo, s.titulo, ...s.linhas.flatMap((l) => [l.chave, l.valor])].join(" ");
    case "passos": return [s.titulo, ...s.passos].join(" ");
    case "destaque": return [s.citacao, s.autoria ?? ""].join(" ");
    case "fechamento": return s.linha;
    case "escolha": return [s.titulo, ...s.opcoes, s.motivo ?? ""].join(" ");
    case "experimento": return [s.hipotese, ...s.passos, s.resultado.rotulo, s.resultado.texto].join(" ");
  }
}

export type TimedScene = { index: number; scene: Scene; start: number; duration: number; variant: string; at: Record<string, number>; beats: TimedBeat[]; transition: Transition | null };
export type Timeline = { scenes: TimedScene[]; signatureStart: number; total: number; frames: number };

/**
 * Linha do tempo a partir da coreografia (beats.ts): cada cena dura o que os seus acontecimentos e a leitura
 * pedem (ou a fala, com narração); a semente escolhe variantes e transições.
 */
export function buildTimeline(script: Pick<ReelScript, "cenas" | "variacao">, voiceSeconds?: number[], seed = "adremai", voiceWords?: VoiceWord[]): Timeline {
  const plan = planReel(script, seed, voiceSeconds, voiceWords);
  const scenes = plan.scenes.map((p) => ({ index: p.index, scene: p.scene, start: p.start, duration: p.duration, variant: p.variant, at: p.at, beats: p.beats, transition: p.transition }));
  const total = plan.signatureStart + SIGNATURE_SECONDS;
  return { scenes, signatureStart: plan.signatureStart, total, frames: Math.ceil(total * FPS) };
}

/** Folga depois da última letra da última cena (a cauda da palavra). */
const VOICE_TAIL = 0.15;
/** Folga depois da última letra de uma cena antes de começar o trecho da seguinte. */
const VOICE_GAP = 0.05;

/**
 * Cortes do áudio único da narração, por cena, em quadros: `from` e `to` no áudio e `lead` (quadros tocados
 * antes do início informado, para o vídeo continuar sincronizado). O alinhamento por caractere atrasa o começo
 * de algumas palavras (medido: o "Em" de "Empreender" vinha 0,12 s antes; um "Você", 0,26 s antes), enquanto o
 * fim de cada cena é confiável. Por isso o trecho de cada cena começa logo depois do fim da anterior (o silêncio
 * entre as duas fica com a cena seguinte) e termina onde o próximo começa: nenhum pedaço de áudio toca duas
 * vezes e nenhuma palavra perde o início. Limite conhecido: não mede o som; confia no fim informado.
 */
export function voiceCuts(segments: { start: number; end: number }[], fps = FPS): ({ from: number; to: number; lead: number } | null)[] {
  const spoken = segments.map((s, i) => ({ ...s, i })).filter((s) => s.end - s.start > 0);
  const out: ({ from: number; to: number; lead: number } | null)[] = segments.map(() => null);
  spoken.forEach((s, k) => {
    const prev = spoken[k - 1];
    const start = Math.floor(s.start * fps);
    const gap = prev ? Math.max(0, s.start - prev.end) : 0;
    const from = prev ? Math.min(start, Math.floor((prev.end + Math.min(VOICE_GAP, gap / 4)) * fps)) : Math.min(start, Math.max(0, Math.floor((s.start - 0.2) * fps)));
    out[s.i] = { from, to: Math.ceil((s.end + VOICE_TAIL) * fps), lead: start - from };
  });
  spoken.forEach((s, k) => {
    const next = spoken[k + 1];
    if (next) out[s.i]!.to = Math.max(out[s.i]!.from + 1, out[next.i]!.from);
  });
  return out;
}
