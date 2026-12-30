// Peças comuns dos reels: fontes, cores, granulação de filme, traços desenhados e sons.
import { Audio } from "@remotion/media";
import { useEffect, useState } from "react";
import { continueRender, delayRender, random, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { INK, loadBrandFonts, LOGO_GROUND, MONO, PAPER, SANS, SERIF } from "../LogoIntro";
import { CLAUDE_ORANGE } from "../Paint";
import type { CoverTheme } from "../../../src/lib/content/brand";

export { INK, LOGO_GROUND, MONO, PAPER, SANS, SERIF, CLAUDE_ORANGE as ORANGE };
export { clamp, expoOut, keyframes, smooth } from "../LogoIntro";

export const GRAY = "#8C8C8C";
export const SUPPORT = "#EEEBE6";

export type { CoverTheme };
/** Os três modelos de capa da identidade v2 (manual §07) e o "vice" avulso. `label` é o rótulo mono do modelo. */
export const COVER: Record<CoverTheme, { bg: string; title: string; kicker: string; accent: string; dark: boolean; label: string; italic: boolean }> = {
  entrega: { bg: INK, title: PAPER, kicker: CLAUDE_ORANGE, accent: CLAUDE_ORANGE, dark: true, label: "Entrega", italic: false },
  metodo: { bg: PAPER, title: "#1C1A16", kicker: "#9A4A30", accent: CLAUDE_ORANGE, dark: false, label: "Método", italic: false },
  vive: { bg: "#1E1B18", title: "#EDAA92", kicker: CLAUDE_ORANGE, accent: CLAUDE_ORANGE, dark: true, label: "Enquanto você vive", italic: true },
  vice: { bg: "#1B0B30", title: "#FFF1F7", kicker: "#FF8CC6", accent: "#FF4FA3", dark: true, label: "", italic: false },
};
/** Segundos desde o início da composição (ou da Sequence atual). */
export function useSeconds() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return frame / fps;
}

/** Carrega as fontes da marca antes do primeiro quadro. */
export function useFonts() {
  const [handle] = useState(() => delayRender("fontes dos reels"));
  useEffect(() => {
    loadBrandFonts()
      .then(() => continueRender(handle))
      .catch((err) => {
        console.error(err);
        continueRender(handle);
      });
  }, [handle]);
}

/** Granulação de filme bem leve, diferente a cada quadro. */
export const Grain = ({ opacity = 0.05 }: { opacity?: number }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  return (
    <svg
      width={width}
      height={height}
      style={{ position: "absolute", inset: 0, opacity, mixBlendMode: "multiply", pointerEvents: "none" }}
    >
      <filter id="grain">
        <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame % 97} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#grain)" />
    </svg>
  );
};

/** Efeito sonoro posicionado em segundos. */
export const Sfx = ({ at, src, volume = 1 }: { at: number; src: string; volume?: number }) => {
  const { fps } = useVideoConfig();
  return (
    <Sequence from={Math.round(at * fps)} name={src} layout="none">
      <Audio src={staticFile(`sfx/${src}`)} volume={volume} />
    </Sequence>
  );
};

export type Pt = [number, number];

/** Caminho SVG suave passando pelos pontos (Catmull-Rom). */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return "";
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

/** Versão "à mão" de um traço: subdivide e treme os pontos (determinístico). */
export function roughen(pts: Pt[], seed: string, amp: number, steps = 4): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u;
      const y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u;
      const n = out.length;
      out.push([x + (random(`${seed}x${n}`) - 0.5) * amp, y + (random(`${seed}y${n}`) - 0.5) * amp]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Traço que se desenha: progress 0 → 1. */
export const DrawPath = ({
  d,
  progress,
  color = INK,
  width = 6,
  opacity = 1,
}: {
  d: string;
  progress: number;
  color?: string;
  width?: number;
  opacity?: number;
}) =>
  progress <= 0 ? null : (
    <path
      d={d}
      pathLength={1}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray="1 1"
      strokeDashoffset={1 - Math.min(1, progress)}
      opacity={opacity}
    />
  );

/** Camada SVG do tamanho do quadro. */
export const Stage = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => {
  const { width, height } = useVideoConfig();
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", inset: 0, overflow: "visible", ...style }}>
      {children}
    </svg>
  );
};

/** Selo Noite das marcas (v2): O Ponto e o wordmark sempre sobre a Noite, também quando a peça é clara. */
export const logoChip = (padY: number, padX: number, radius: number): React.CSSProperties => ({ borderRadius: radius, padding: `${Math.round(padY / 3)}px ${Math.round(padX / 3)}px`, lineHeight: 0 });
