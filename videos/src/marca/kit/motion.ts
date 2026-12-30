import { Easing, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";

// Curvas e tempos dos nossos Reels (videos/src/LogoIntro.tsx, editorial/motion.tsx): firmes, desaceleram
// sem elasticidade.
export const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
export const suave = Easing.bezier(0.65, 0, 0.35, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Segundos desde o início da composição (ou da Sequence atual). */
export function useSeconds(): number {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame / fps;
}

/** Progresso 0 → 1 de uma animação que começa em `start` e dura `dur` segundos. */
export const prog = (t: number, start: number, dur: number, easing: (x: number) => number = expoOut) =>
  interpolate(t, [start, start + dur], [0, 1], { ...clamp, easing });

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Aleatório determinístico (o mesmo quadro sempre igual). */
export const rand = (seed: string) => random(seed);
