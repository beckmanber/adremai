// Primitivas do teaser do YouTube: títulos com ênfase, cartões no estilo do painel, cursor, digitação, selos,
// câmera em plano grande e a passagem pelo ponto laranja. Tudo em função do tempo local `u` (segundos).
import type React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { lerp, pop, prog } from "../editorial/motion";
import { clamp, DrawPath, expoOut, smooth } from "../reels/kit";
import type { TitleCopy } from "./copy";
import { C, FPS, H, MONO, SANS, SERIF, TRACK, W } from "./theme";

export { lerp, pop, prog, clamp, DrawPath, expoOut, smooth };

/** Segundos desde o início da Sequence atual. */
export function useT() {
  return useCurrentFrame() / FPS;
}

/** Saída 0→1 entre `t` e `t + d` (aceleração para dentro). */
export const outro = (u: number, t: number, d = 0.45) => interpolate(u, [t, t + d], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });

/** Valor por chaves [tempo, valor] com curva suave entre elas. */
export function track(u: number, keys: [number, number][], ease = smooth) {
  return interpolate(u, keys.map((k) => k[0]), keys.map((k) => k[1]), { ...clamp, easing: ease });
}

export const Fill = ({ color, children, style }: { color: string; children?: React.ReactNode; style?: React.CSSProperties }) => (
  <div style={{ position: "absolute", inset: 0, backgroundColor: color, overflow: "hidden", ...style }}>{children}</div>
);

/** Fundo claro com uma luz bem leve no canto (sem textura, para o 4K ficar limpo). */
export const LightBg = ({ children }: { children?: React.ReactNode }) => (
  <Fill color={C.paper}>
    <div style={{ position: "absolute", inset: 0, background: `radial-gradient(1200px 700px at 78% 30%, ${C.card} 0%, rgba(255,255,255,0) 70%)` }} />
    {children}
  </Fill>
);

/** Grão fino sobre os degradês escuros, para não aparecerem anéis (banding) no 4K. */
const Dither = () => {
  const frame = useCurrentFrame();
  return (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0, opacity: 0.09, mixBlendMode: "overlay", pointerEvents: "none" }}>
      <filter id="yt-dither">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed={frame % 61} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter="url(#yt-dither)" />
    </svg>
  );
};

export const DarkBg = ({ children, glow = 0.5 }: { children?: React.ReactNode; glow?: number }) => (
  <Fill color={C.dark}>
    <div style={{ position: "absolute", inset: 0, opacity: glow, background: `radial-gradient(900px 600px at 50% 60%, #2a1a12 0%, rgba(18,19,16,0) 70%)` }} />
    <Dither />
    {children}
  </Fill>
);

/**
 * Título com entrada por palavra (sobe por trás de uma máscara). A ênfase vai em DM Serif itálico, ember no claro
 * e cobre no escuro. `out` faz as palavras saírem para cima.
 */
export const Title = ({ copy, u, at, out, dark = false, align = "left", x, y, stagger = 0.06 }: {
  copy: TitleCopy; u: number; at: number; out?: number; dark?: boolean; align?: "left" | "center"; x: number; y: number; stagger?: number;
}) => {
  const color = dark ? C.onDark : C.ink;
  const accent = dark ? C.copper : C.ember;
  let idx = 0;
  const emph = copy.emphasis ? new Set(copy.emphasis.split(" ")) : new Set<string>();
  const exit = out === undefined ? 0 : outro(u, out, 0.4);
  return (
    <div style={{ position: "absolute", left: align === "center" ? 0 : x, width: align === "center" ? W : undefined, top: y, textAlign: align }}>
      {copy.lines.map((line, li) => {
        const lineEmph = copy.emphasis && line.includes(copy.emphasis) ? copy.emphasis : copy.emphasis && copy.emphasis.includes(line) ? line : null;
        const words = line.split(" ");
        let inEmph = false;
        return (
          <div key={li} style={{ overflow: "hidden", paddingBottom: copy.size * 0.14, marginBottom: -copy.size * 0.1, whiteSpace: "nowrap" }}>
            {words.map((w, wi) => {
              const i = idx++;
              if (lineEmph) {
                const start = line.indexOf(lineEmph);
                const pos = words.slice(0, wi).join(" ").length + (wi > 0 ? 1 : 0);
                inEmph = pos >= start && pos < start + lineEmph.length;
              } else inEmph = false;
              const k = prog(u, at + i * stagger, 0.7);
              const isEm = inEmph && emph.has(w);
              return (
                <span
                  key={wi}
                  style={{
                    display: "inline-block",
                    marginRight: wi < words.length - 1 ? "0.24em" : 0,
                    translate: `0 ${(1 - k) * 110 - exit * 110}%`,
                    opacity: Math.min(1, k * 1.4) * (1 - exit),
                    fontFamily: isEm ? SERIF : SANS,
                    fontStyle: isEm ? "italic" : "normal",
                    fontWeight: isEm ? 400 : 620,
                    fontSize: copy.size * (isEm ? 1.06 : 1),
                    letterSpacing: isEm ? "-0.02em" : TRACK,
                    lineHeight: 1.02,
                    color: isEm ? accent : color,
                  }}
                >
                  {w}
                </span>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};

/** Rótulo pequeno em caixa alta, como os "kickers" do painel. */
export const Kicker = ({ text, color = C.muted, size = 15, style }: { text: string; color?: string; size?: number; style?: React.CSSProperties }) => (
  <div style={{ fontFamily: SANS, fontSize: size, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color, ...style }}>{text}</div>
);

/** Entrada de cartão: sobe com leve inclinação 3D e assenta; `out` some para cima. */
export function enter(u: number, at: number, out?: number, from: "baixo" | "esquerda" | "direita" | "zoom" = "baixo") {
  const k = Math.min(1, pop(u, at, 16));
  const e = out === undefined ? 0 : outro(u, out);
  const dx = from === "esquerda" ? -140 : from === "direita" ? 140 : 0;
  const dy = from === "baixo" ? 120 : 0;
  const s = from === "zoom" ? lerp(0.82, 1, k) : lerp(0.94, 1, k);
  return {
    opacity: Math.min(1, prog(u, at, 0.35)) * (1 - e),
    transform: `perspective(2200px) translate(${(1 - k) * dx}px, ${(1 - k) * dy - e * 40}px) rotateX(${(1 - k) * 12}deg) scale(${s * (1 - e * 0.04)})`,
  } as const;
}

/** Cartão do painel: fundo branco, borda fina, raio 16, sombra suave; cabeçalho opcional com título. */
export const Panel = ({ u, at, out, x, y, w, h, title, right, children, dark = false, from, pad = 28, style }: {
  u: number; at: number; out?: number; x: number; y: number; w: number; h?: number; title?: string; right?: React.ReactNode;
  children?: React.ReactNode; dark?: boolean; from?: "baixo" | "esquerda" | "direita" | "zoom"; pad?: number; style?: React.CSSProperties;
}) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, transformOrigin: "50% 80%", ...enter(u, at, out, from) }}>
    <div
      style={{
        height: "100%",
        backgroundColor: dark ? C.darkRaised : C.card,
        border: `1.5px solid ${dark ? C.darkLine : C.line}`,
        borderRadius: 16,
        boxShadow: dark ? "0 30px 80px rgba(0,0,0,0.45)" : "0 30px 70px rgba(25,27,24,0.09), 0 4px 14px rgba(25,27,24,0.05)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        ...style,
      }}
    >
      {title ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: `18px ${Math.max(pad, 24)}px`, borderBottom: `1.5px solid ${dark ? C.darkLine : C.line}` }}>
          <span style={{ fontFamily: SANS, fontSize: 19, fontWeight: 650, letterSpacing: "-0.02em", color: dark ? C.onDark : C.ink }}>{title}</span>
          {right}
        </div>
      ) : null}
      <div style={{ padding: pad, flex: 1, position: "relative" }}>{children}</div>
    </div>
  </div>
);

/** Selo arredondado com ponto. */
export const Badge = ({ label, tone = "olive", size = 16, pulse = 0, style }: { label: string; tone?: "olive" | "ember" | "muted" | "dark"; size?: number; pulse?: number; style?: React.CSSProperties }) => {
  const t = {
    olive: { bg: C.oliveTint, fg: C.olive, dot: "#5f8a4a" },
    ember: { bg: C.emberTint, fg: C.emberStrong, dot: C.ember },
    muted: { bg: C.sunken, fg: C.inkSoft, dot: C.lineStrong },
    dark: { bg: "#2a2c25", fg: C.onDark, dot: C.copper },
  }[tone];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: size * 0.5, padding: `${size * 0.4}px ${size * 0.85}px`, borderRadius: 999, backgroundColor: t.bg, color: t.fg, fontFamily: SANS, fontSize: size, fontWeight: 650, letterSpacing: "-0.01em", whiteSpace: "nowrap", ...style }}>
      <span style={{ position: "relative", width: size * 0.5, height: size * 0.5 }}>
        <span style={{ position: "absolute", inset: 0, borderRadius: 99, backgroundColor: t.dot }} />
        {pulse > 0 ? <span style={{ position: "absolute", inset: 0, borderRadius: 99, backgroundColor: t.dot, scale: 1 + pulse * 2.4, opacity: 0.5 * (1 - pulse) }} /> : null}
      </span>
      {label}
    </span>
  );
};

/** Fase 0→1 de um pulso que se repete a cada `period` segundos, a partir de `at`. */
export const pulseOf = (u: number, at: number, period = 1.4) => (u < at ? 0 : ((u - at) % period) / period);

/** Texto que se digita, com cursor piscando enquanto digita. */
export const Typing = ({ text, u, at, cps = 28, caret = true, caretColor = C.ember }: { text: string; u: number; at: number; cps?: number; caret?: boolean; caretColor?: string }) => {
  const n = Math.max(0, Math.min(text.length, Math.floor((u - at) * cps)));
  const typing = u >= at && n < text.length;
  const blink = Math.floor(u * 2.2) % 2 === 0;
  return (
    <>
      {text.slice(0, n)}
      {caret && u >= at - 0.4 && (typing || blink) ? (
        <span style={{ display: "inline-block", width: "0.08em", height: "1em", marginLeft: "0.04em", verticalAlign: "-0.12em", backgroundColor: caretColor }} />
      ) : null}
    </>
  );
};

/** Quantos caracteres já foram digitados (para os sons de tecla). */
export const typedCount = (text: string, u: number, at: number, cps = 28) => Math.max(0, Math.min(text.length, Math.floor((u - at) * cps)));

/** Cursor do mouse que percorre pontos [tempo, x, y] e marca cliques com um anel. */
export const Cursor = ({ u, path, clicks = [], dark = false }: { u: number; path: [number, number, number][]; clicks?: number[]; dark?: boolean }) => {
  if (u < path[0][0] - 0.3) return null;
  const x = track(u, path.map((p) => [p[0], p[1]] as [number, number]));
  const y = track(u, path.map((p) => [p[0], p[2]] as [number, number]));
  const appear = prog(u, path[0][0] - 0.3, 0.3);
  const press = clicks.reduce((m, c) => Math.max(m, u >= c && u < c + 0.18 ? 1 : 0), 0);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, translate: `${x}px ${y}px`, opacity: appear, zIndex: 50 }}>
      {clicks.map((c) => {
        const k = prog(u, c, 0.55);
        if (u < c || k >= 1) return null;
        return <div key={c} style={{ position: "absolute", left: -26, top: -26, width: 52, height: 52, borderRadius: 99, border: `3px solid ${C.ember}`, scale: lerp(0.3, 1.5, k), opacity: 1 - k }} />;
      })}
      <svg width={34} height={40} viewBox="0 0 17 20" style={{ scale: press ? 0.86 : 1, filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.25))", transformOrigin: "0 0" }}>
        <path d="M1 1 L1 15.5 L4.8 12 L7.6 18.4 L10.2 17.2 L7.5 11 L12.6 11 Z" fill={dark ? C.onDark : C.ink} stroke={dark ? C.ink : "#fff"} strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </div>
  );
};

/** Câmera sobre um plano: chaves [tempo, escala, x, y] (x e y = ponto do plano que fica no centro da tela). */
export const Plane = ({ u, keys, children, width = W, height = H }: { u: number; keys: [number, number, number, number][]; children: React.ReactNode; width?: number; height?: number }) => {
  const s = track(u, keys.map((k) => [k[0], k[1]] as [number, number]));
  const cx = track(u, keys.map((k) => [k[0], k[2]] as [number, number]));
  const cy = track(u, keys.map((k) => [k[0], k[3]] as [number, number]));
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width, height, transformOrigin: "0 0", transform: `translate(${W / 2}px, ${H / 2}px) scale(${s}) translate(${-cx}px, ${-cy}px)` }}>
      {children}
    </div>
  );
};

/**
 * Passagem pelo ponto laranja: um ponto ember aparece em (x, y), cresce e cobre a tela com a cor da próxima cena.
 * Retorna null fora da janela [at, at + 0.9].
 */
export const DotWipe = ({ u, at, x = W / 2, y = H / 2, to }: { u: number; at: number; x?: number; y?: number; to: string }) => {
  if (u < at || u > at + 1.2) return null;
  const k = track(u, [[at, 0], [at + 0.35, 0.04], [at + 0.9, 1]], Easing.bezier(0.7, 0, 0.3, 1));
  const r = Math.hypot(W, H) * 1.1 * k + 18 * Math.min(1, (u - at) / 0.2);
  const inner = Math.max(0, r - 26);
  return (
    <div style={{ position: "absolute", inset: 0, zIndex: 100, pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", backgroundColor: C.ember }} />
      <div style={{ position: "absolute", left: x - inner, top: y - inner, width: inner * 2, height: inner * 2, borderRadius: "50%", backgroundColor: to }} />
    </div>
  );
};

/** Texto monoespaçado (terminal, endereços). */
export const Mono = ({ children, size = 18, color = C.inkSoft, style }: { children: React.ReactNode; size?: number; color?: string; style?: React.CSSProperties }) => (
  <span style={{ fontFamily: MONO, fontSize: size, color, letterSpacing: "-0.01em", ...style }}>{children}</span>
);

/** Linha cinza que imita texto (para áreas secundárias dos cartões). */
export const Ghost = ({ w, h = 12, color = C.sunken, style }: { w: number | string; h?: number; color?: string; style?: React.CSSProperties }) => (
  <div style={{ width: w, height: h, borderRadius: h, backgroundColor: color, ...style }} />
);

/** Número que conta de `from` até `to`. */
export const countUp = (u: number, at: number, d: number, to: number, from = 0) => Math.round(lerp(from, to, prog(u, at, d, Easing.out(Easing.cubic))));

/** Som de uma cena: tempo local (s), arquivo de videos/public/sfx e volume. Reunidos em audio.tsx. */
export type Cue = { t: number; sfx: string; volume?: number };

/** Sons de tecla para um texto digitado (no máximo um a cada `every` caracteres). */
export function typingCues(text: string, at: number, cps = 28, every = 2, volume = 0.22): Cue[] {
  const out: Cue[] = [];
  for (let i = 0; i < text.length; i += every) if (text[i] !== " ") out.push({ t: at + i / cps, sfx: `key-${(i % 3) + 1}.wav`, volume });
  return out;
}
