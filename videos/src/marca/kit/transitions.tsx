import type { ReactNode } from "react";
import { AbsoluteFill } from "remotion";
import { prog, suave, useSeconds } from "./motion";

export type Direcao = "cima" | "baixo" | "esquerda" | "direita";

/** Revela o conteúdo por máscara a partir de uma borda. Nada some por fade genérico. */
export const MaskReveal = ({ start, dur = 0.6, from = "baixo", children }: { start: number; dur?: number; from?: Direcao; children: ReactNode }) => {
  const k = 100 - prog(useSeconds(), start, dur, suave) * 100;
  const inset = from === "baixo" ? `${k}% 0 0 0` : from === "cima" ? `0 0 ${k}% 0` : from === "esquerda" ? `0 ${k}% 0 0` : `0 0 0 ${k}%`;
  return <AbsoluteFill style={{ clipPath: `inset(${inset})` }}>{children}</AbsoluteFill>;
};

/** Círculo que abre a partir de um ponto (o ponto vira a próxima cena). */
export const IrisReveal = ({ start, dur = 0.7, at = [540, 960], children }: { start: number; dur?: number; at?: [number, number]; children: ReactNode }) => {
  const r = prog(useSeconds(), start, dur, suave) * 2300;
  return <AbsoluteFill style={{ clipPath: `circle(${r}px at ${at[0]}px ${at[1]}px)` }}>{children}</AbsoluteFill>;
};

/** Empurra o conteúdo para fora numa direção (troca de bloco por deslocamento). */
export const PushOut = ({ start, dur = 0.5, to = "cima", children }: { start: number; dur?: number; to?: Direcao; children: ReactNode }) => {
  const k = prog(useSeconds(), start, dur, suave);
  const [x, y] = to === "cima" ? [0, -1920 * k] : to === "baixo" ? [0, 1920 * k] : to === "esquerda" ? [-1080 * k, 0] : [1080 * k, 0];
  return <AbsoluteFill style={{ transform: `translate(${x}px, ${y}px)` }}>{children}</AbsoluteFill>;
};
