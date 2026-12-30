// Auxiliares de movimento das cenas editoriais: progresso por beat, elasticidade controlada, palavras
// cinéticas, marcação laranja e câmera. Tudo em função do tempo local `u` da cena (segundos).
import { Easing, interpolate, spring } from "remotion";
import { clamp, expoOut, INK, ORANGE, SANS, SERIF } from "../reels/kit";

const FPS = 30;
export const SAFE_X = 110;
export const SAFE_RIGHT = 150;
export const TEXT_W = 1080 - SAFE_X - SAFE_RIGHT;
export const SUPPORT = "#EEEBE6";
const SERIF_EM = 0.47;
const SANS_EM = 0.52;

/** Progresso 0→1 a partir de `t`, durante `d` segundos. */
export const prog = (u: number, t: number | undefined, d: number, easing: (x: number) => number = expoOut) =>
  t === undefined ? 0 : interpolate(u, [t, t + d], [0, 1], { ...clamp, easing });

/** Mola com pouca sobra (elasticidade controlada): 0→1 com leve ultrapassagem. */
export const pop = (u: number, t: number | undefined, damping = 13) =>
  t === undefined || u < t ? 0 : spring({ frame: (u - t) * FPS, fps: FPS, config: { damping, stiffness: 170, mass: 0.8 } });

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Maior corpo (até `max`) em que a linha mais longa cabe na largura útil. */
export const fitSerif = (lines: string[], max: number, width = TEXT_W) => Math.min(max, Math.floor(width / (Math.max(1, ...lines.map((l) => l.length)) * SERIF_EM)));
export const fitSans = (lines: string[], max: number, width = TEXT_W) => Math.min(max, Math.floor(width / (Math.max(1, ...lines.map((l) => l.length)) * SANS_EM)));
/**
 * Largura de um texto (para marcações, câmera e o ponto final). No navegador do render, medida de verdade
 * pelo canvas com a fonte da marca (já carregada por useFonts); fora dele, estimativa por caractere.
 */
let measureCtx: CanvasRenderingContext2D | null | undefined;
export const textWidth = (text: string, size: number, serif = true) => {
  if (measureCtx === undefined) measureCtx = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (measureCtx) {
    measureCtx.font = `400 ${size}px "${serif ? SERIF : SANS}"`;
    const w = measureCtx.measureText(text).width;
    if (w > 0) return w;
  }
  return text.length * size * (serif ? SERIF_EM : SANS_EM);
};

export type WordStyle = "slam" | "subir" | "mascara";

/**
 * Linha de palavras cinéticas: cada palavra entra no seu tempo (escala com mola, subida ou máscara).
 * Ponto final em laranja. `dim`: palavras fora da ênfase perdem um pouco de força (sem perder leitura).
 */
export const KineticLine = ({ text, u, t, style, size, stagger = 0.065, color = INK, font = SERIF, emphasis, dim = 0, weight }: {
  text: string; u: number; t: number | undefined; style: WordStyle; size: number; stagger?: number; color?: string; font?: string;
  emphasis?: string; dim?: number; weight?: number;
}) => {
  const words = text.split(" ");
  const emph = emphasis ? emphasis.toLowerCase().split(/\s+/) : [];
  return (
    <div style={{ fontFamily: font, fontSize: size, lineHeight: `${Math.round(size * 1.08)}px`, color, whiteSpace: "nowrap", fontWeight: weight }}>
      {words.map((w, k) => {
        const start = (t ?? 99) + k * stagger;
        const isEmph = emph.includes(w.toLowerCase().replace(/[.,!?;:]$/, ""));
        let s: React.CSSProperties;
        if (style === "slam") {
          const p = pop(u, start, 12);
          s = { display: "inline-block", opacity: Math.min(1, p * 1.6), scale: lerp(1.7, 1, p), filter: `blur(${(1 - Math.min(1, p)) * 8}px)` };
        } else if (style === "subir") {
          const p = prog(u, start, 0.5);
          s = { display: "inline-block", opacity: p, translate: `0px ${(1 - p) * 0.45}em`, filter: `blur(${(1 - p) * 6}px)` };
        } else {
          const p = prog(u, start, 0.45, Easing.out(Easing.cubic));
          return (
            <span key={k} style={{ whiteSpace: "pre" }}>
              <span style={{ display: "inline-block", overflow: "hidden", verticalAlign: "top", paddingBottom: "0.12em", marginBottom: "-0.12em" }}>
                <span style={{ display: "inline-block", translate: `0px ${(1 - p) * 105}%` }}>{w}</span>
              </span>
              {k < words.length - 1 ? " " : ""}
            </span>
          );
        }
        const dot = /\.$/.test(w);
        return (
          <span key={k} style={{ ...s, opacity: (s.opacity as number) * (isEmph || !emph.length ? 1 : 1 - dim), whiteSpace: "pre" }}>
            {dot ? w.slice(0, -1) : w}
            {dot && <span style={{ color: ORANGE }}>.</span>}
            {k < words.length - 1 ? " " : ""}
          </span>
        );
      })}
    </div>
  );
};

/** Traço laranja que se desenha sob um trecho (marca o que importa). */
export const Marker = ({ u, t, width, thickness = 12, left = 0, top, color = ORANGE }: { u: number; t: number | undefined; width: number; thickness?: number; left?: number; top: number; color?: string }) => {
  const p = prog(u, t, 0.55, Easing.inOut(Easing.cubic));
  if (p <= 0) return null;
  return <div style={{ position: "absolute", left, top, width: width * p, height: thickness, borderRadius: thickness / 2, backgroundColor: color }} />;
};

/** Câmera da cena: aproximação e reenquadramento em torno de um ponto. */
export const Camera = ({ scale = 1, x = 0, y = 0, origin = [540, 960], children }: { scale?: number; x?: number; y?: number; origin?: [number, number]; children: React.ReactNode }) => (
  <div style={{ position: "absolute", inset: 0, transformOrigin: `${origin[0]}px ${origin[1]}px`, scale, translate: `${x}px ${y}px` }}>{children}</div>
);

export const Card = ({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) => (
  <div style={{ boxSizing: "border-box", borderRadius: 34, backgroundColor: "white", boxShadow: "0 34px 90px rgba(0,0,0,0.09), 0 4px 14px rgba(0,0,0,0.05)", ...style }}>{children}</div>
);

export const Kicker = ({ text, u, t, center }: { text: string; u: number; t: number | undefined; center?: boolean }) => {
  const p = prog(u, t, 0.45);
  return (
    <div style={{ fontFamily: SANS, fontSize: 30, letterSpacing: "0.14em", color: "#8C8C8C", textTransform: "uppercase", opacity: p, translate: `0px ${(1 - p) * 16}px`, textAlign: center ? "center" : "left" }}>
      {text}
    </div>
  );
};

/** Gerador determinístico (posições espalhadas que não mudam entre quadros). */
export function rand(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/**
 * Leitura guiada: as palavras chegam e avançam do cinza ao preto ao longo de `d` segundos (no ritmo de
 * leitura). Mantém a tela viva durante os momentos de ler e conduz o olhar pela frase.
 */
export const ReadingLine = ({ text, u, t, d, size, font = SANS, color = INK, rest = "#B8B4AE", style }: {
  text: string; u: number; t: number | undefined; d: number; size: number; font?: string; color?: string; rest?: string; style?: React.CSSProperties;
}) => {
  const words = text.split(" ");
  const appear = prog(u, t, 0.4);
  return (
    <div style={{ fontFamily: font, fontSize: size, lineHeight: `${Math.round(size * 1.36)}px`, opacity: appear, translate: `0px ${(1 - appear) * 24}px`, ...style }}>
      {words.map((w, k) => {
        const lit = t === undefined ? 0 : interpolate(u, [t + 0.15 + (k / words.length) * d, t + 0.15 + ((k + 1) / words.length) * d], [0, 1], clamp);
        return <span key={k} style={{ color: lit >= 1 ? color : lit > 0 ? color : rest, opacity: 0.55 + 0.45 * lit }}>{w} </span>;
      })}
    </div>
  );
};
