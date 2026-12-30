import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { lerp, prog, suave, useSeconds } from "./motion";

/** Câmera viva: empurrão lento (+3,5%) durante o bloco, que volta na transição seguinte. Sem balanço. */
export const CameraPush = ({ start, end, amount = 0.035, origin = [540, 960], children }: {
  start: number; end: number; amount?: number; origin?: [number, number]; children: ReactNode;
}) => {
  const t = useSeconds();
  const push = prog(t, start, Math.max(0.1, end - start), suave);
  const back = prog(t, end, 0.6, suave);
  const scale = 1 + amount * push * (1 - back);
  return <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: `${origin[0]}px ${origin[1]}px` }}>{children}</AbsoluteFill>;
};

/** Câmera livre (escala e deslocamento) para panorâmicas entre composições. */
export const Camera = ({ scale = 1, x = 0, y = 0, origin = [540, 960], children }: {
  scale?: number; x?: number; y?: number; origin?: [number, number]; children: ReactNode;
}) => (
  <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px) scale(${scale})`, transformOrigin: `${origin[0]}px ${origin[1]}px` }}>{children}</AbsoluteFill>
);

/** Panorâmica de A para B entre start e start+dur (valores interpolados para usar na Camera). */
export const pan = (t: number, start: number, dur: number, a: number, b: number) => lerp(a, b, prog(t, start, dur, suave));
