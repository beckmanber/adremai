import { Audio } from "@remotion/media";
import { useEffect, useState } from "react";
import { CLAUDE_ORANGE, Puddle, Splash, type SplashSpec } from "./Paint";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  interpolate,
  Img,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

/** Identidade v2 (ADR 0037, 06/12/2026): Fraunces nos títulos, Instrument Sans no texto, IBM Plex Mono nos rótulos. */
export const SERIF = "Fraunces";
export const SANS = "Instrument Sans";
export const MONO = "IBM Plex Mono";
const FONT_SIZE = 640;
const WORD = "adremai";
/** Noite (fundo da marca, v2). */
export const INK = "#121310";
/** Papel da marca (v2). */
export const PAPER = "#F5F3E9";
/** Chão das marcas (v2): o símbolo e o wordmark vivem sobre a Noite. */
export const LOGO_GROUND = "#121310";
/** Largura que a palavra final ocupa no quadro de 1080 px. */
const FINAL_WIDTH = 820;
const TAGLINE_SIZE = 44;
/** Distância da linha de base da palavra até o topo da frase de baixo. */
const TAGLINE_GAP = 70;

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const expoOut = Easing.bezier(0.16, 1, 0.3, 1);
export const smooth = Easing.bezier(0.65, 0, 0.35, 1);
/** Afastamento de câmera: começa macio e assenta com cauda longa. */
const pullBack = Easing.bezier(0.5, 0, 0.15, 1);
/** Curva única da abertura, como uma porta: arranca macio e assenta devagar. */
const door = Easing.bezier(0.7, 0, 0.2, 1);
const gravity = Easing.in(Easing.quad);
const rise = Easing.out(Easing.quad);

// Momentos do vídeo, em segundos.
const T = {
  aIn: 0.25,
  aSettled: 1.6,
  dropStart: 2.0,
  land: 2.5,
  bounceTop: 2.66,
  land2: 2.82,
  // Centralizar, afastar e abrir se sobrepõem: um gesto contínuo, sem paradas.
  recenterStart: 3.0,
  recenterEnd: 3.75,
  shrinkStart: 3.45,
  shrinkEnd: 5.0,
  openStart: 3.95,
  openEnd: 5.35,
  taglineIn: 5.5,
  taglineSettled: 6.3,
  end: 8.0,
};

export type LogoIntroProps = {
  /** Frase pequena abaixo da marca; null para só a palavra. */
  tagline: string | null;
  /** Versão com tinta: ponto laranja da Claude e respingos nos impactos. */
  paint?: boolean;
  /** Sem efeitos sonoros (quando a cena é reaproveitada congelada dentro de outro vídeo). */
  silent?: boolean;
  /**
   * Assentar no logotipo OFICIAL ao fim da abertura (manual 1.1: "não reconstruir digitando o nome").
   * As letras animadas são alinhadas às letras do arquivo aprovado e o arquivo entra por cima.
   * Ausente: comportamento original, sem mudança.
   */
  official?: OfficialLogo;
};

/** Arquivo oficial e a caixa das letras dentro dele (unidades do viewBox), medida do próprio SVG. */
export type OfficialLogo = { src: string; size: [number, number]; letters: [number, number, number, number] };

export type Layout = {
  /** Posição x (início do avanço) de cada letra de WORD na palavra final. */
  letterX: number[];
  /** Largura de "a." e de "adremai.". */
  aDotWidth: number;
  wordWidth: number;
  aAdvance: number;
  /** Distância da linha de base ao topo da caixa de cada letra (line-height 1). */
  baseline: number;
  xHeight: number;
  /** Tinta de "adremai" (sem o ponto) a partir da origem do texto: esquerda, direita, topo e base. */
  wordInk: { left: number; right: number; ascent: number; descent: number };
  dot: { size: number; before: number; advance: number; descent: number };
};

/** Mede a fonte real: letras com kerning, linha de base e o "." que o ponto animado substitui. */
function measure(): Layout {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${FONT_SIZE}px "${SERIF}"`;
  const w = (s: string) => ctx.measureText(s).width;
  const dot = ctx.measureText(".");
  const box = ctx.measureText(WORD);
  return {
    letterX: [...WORD].map((_, i) => w(WORD.slice(0, i))),
    aDotWidth: w("a."),
    wordWidth: w(`${WORD}.`),
    aAdvance: w("a"),
    baseline: (FONT_SIZE - box.fontBoundingBoxAscent - box.fontBoundingBoxDescent) / 2 + box.fontBoundingBoxAscent,
    xHeight: ctx.measureText("x").actualBoundingBoxAscent,
    wordInk: { left: -box.actualBoundingBoxLeft, right: box.actualBoundingBoxRight, ascent: box.actualBoundingBoxAscent, descent: box.actualBoundingBoxDescent },
    dot: {
      size: dot.actualBoundingBoxAscent + dot.actualBoundingBoxDescent,
      before: -dot.actualBoundingBoxLeft,
      advance: w(`${WORD}.`) - w(WORD),
      descent: dot.actualBoundingBoxDescent,
    },
  };
}

/** Carrega as fontes da marca (OFL, identidade v2) no documento. */
export async function loadBrandFonts(): Promise<void> {
  const faces = [
    new FontFace(SERIF, `url(${staticFile("fonts/fraunces-normal.woff2")})`, { weight: "100 900" }),
    new FontFace(SERIF, `url(${staticFile("fonts/fraunces-italic.woff2")})`, { weight: "100 900", style: "italic" }),
    new FontFace(SANS, `url(${staticFile("fonts/instrument-sans-normal.woff2")})`, { weight: "400 700" }),
    new FontFace(SANS, `url(${staticFile("fonts/instrument-sans-italic.woff2")})`, { weight: "400 700", style: "italic" }),
    new FontFace(MONO, `url(${staticFile("fonts/ibm-plex-mono-400.woff2")})`, { weight: "400" }),
    new FontFace(MONO, `url(${staticFile("fonts/ibm-plex-mono-500.woff2")})`, { weight: "500" }),
  ];
  for (const f of await Promise.all(faces.map((x) => x.load()))) document.fonts.add(f);
}

export function useBrandLayout(): Layout | null {
  const [handle] = useState(() => delayRender("fontes da marca"));
  const [layout, setLayout] = useState<Layout | null>(null);
  useEffect(() => {
    loadBrandFonts()
      .then(() => {
        setLayout(measure());
        continueRender(handle);
      })
      .catch((err) => {
        console.error(err);
        continueRender(handle);
      });
  }, [handle]);
  return layout;
}

/** Interpolação por trechos: cada trecho tem sua própria curva. */
export function keyframes(t: number, frames: [number, number][], eases: ((x: number) => number)[] = []): number {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 0; i < frames.length - 1; i++) {
    const [t0, v0] = frames[i];
    const [t1, v1] = frames[i + 1];
    if (t <= t1) return interpolate(t, [t0, t1], [v0, v1], { ...clamp, easing: eases[i] ?? smooth });
  }
  return frames[frames.length - 1][1];
}

/** Sombra de contato no "chão" (linha de base), da luz que vem de cima. */
const ContactShadow = ({ x, width, opacity, blur }: { x: number; width: number; opacity: number; blur: number }) => (
  <div
    style={{
      position: "absolute",
      left: x - width / 2,
      top: -width * 0.07,
      width,
      height: width * 0.14,
      borderRadius: "50%",
      backgroundColor: INK,
      opacity,
      filter: `blur(${blur}px)`,
    }}
  />
);

const LETTER_SHADOW = { opacity: 0.08, blur: 26 };

export const LogoIntro = ({ tagline, paint = false, silent = false, official }: LogoIntroProps) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const layout = useBrandLayout();
  const t = frame / fps;

  const ground = official ? LOGO_GROUND : PAPER;
  if (!layout) return <AbsoluteFill style={{ backgroundColor: ground }} />;
  const { dot, letterX, baseline, xHeight } = layout;
  const finalScale = FINAL_WIDTH / layout.wordWidth;

  // 1) "a." se centraliza; 2) encolhe até o tamanho final; 3) abre como uma cortina.
  const aAlone = -layout.aAdvance / 2;
  const aWithDot = -layout.aDotWidth / 2;
  const aFinal = -layout.wordWidth / 2;
  const open = interpolate(t, [T.openStart, T.openEnd], [0, 1], { ...clamp, easing: door });
  const aX = keyframes(
    t,
    [
      [T.recenterStart, aAlone],
      [T.recenterEnd, aWithDot],
    ],
    [smooth],
  ) + (aFinal - aWithDot) * open;
  const dotOffsetInADot = layout.aDotWidth - dot.advance;
  const dotFinal = aFinal + layout.wordWidth - dot.advance;
  const dotX = aX + dotOffsetInADot + (dotFinal - (aFinal + dotOffsetInADot)) * open;
  const dotColor = paint ? CLAUDE_ORANGE : INK;

  // Respingos: impacto, quique e um "chicote" de gotas quando o ponto freia no fim da abertura.
  const landX = aAlone + dotOffsetInADot + dot.before + dot.size / 2;
  const brakeAt = T.openEnd - 0.4;
  const brakeOpen = interpolate(brakeAt, [T.openStart, T.openEnd], [0, 1], { ...clamp, easing: door });
  const brakeX = aWithDot + (aFinal - aWithDot) * brakeOpen + dotOffsetInADot + (dotFinal - (aFinal + dotOffsetInADot)) * brakeOpen;
  const splashes: SplashSpec[] = [
    { at: T.land, x: landX, y: -dot.size * 0.15, count: 14, seed: 11, speed: [1400, 3200], angle: [12, 70], radius: [5, 16] },
    { at: T.land2, x: landX, y: -dot.size * 0.1, count: 6, seed: 23, speed: [700, 1500], angle: [20, 65], radius: [3, 8] },
    {
      at: brakeAt,
      x: brakeX + dot.before + dot.size,
      y: -dot.size * 0.5,
      count: 4,
      seed: 31,
      speed: [500, 1100],
      angle: [5, 35],
      radius: [3, 7],
      forward: 1,
    },
  ];
  // Escala perceptual: a redução parece ter velocidade constante ao olho.
  const wordScale = interpolate(t, [T.shrinkStart, T.shrinkEnd], [1, finalScale], {
    ...clamp,
    easing: pullBack,
    output: "perceptual-scale",
  });

  // Com frase embaixo, o bloco palavra + frase é que fica centralizado; a subida acompanha a redução.
  const blockLift = tagline ? (TAGLINE_GAP + TAGLINE_SIZE) / 2 : 0;
  const lift = -0.04 * height - interpolate(t, [T.shrinkStart, T.shrinkEnd], [0, blockLift], { ...clamp, easing: pullBack });

  // Queda com gravidade, um quique curto e repouso.
  const dropY = keyframes(
    t,
    [
      [T.dropStart, -1.6 * height],
      [T.land, 0],
      [T.bounceTop, -0.09 * FONT_SIZE],
      [T.land2, 0],
    ],
    [gravity, rise, gravity],
  );
  const altitude = -dropY;

  // Estica enquanto cai rápido, achata no impacto e volta à forma.
  const squashY = keyframes(
    t,
    [
      [T.dropStart, 1],
      [T.land - 0.15, 1.08],
      [T.land, 1.28],
      [T.land + 0.04, 0.8],
      [T.bounceTop, 1.05],
      [T.land2, 1.03],
      [T.land2 + 0.03, 0.92],
      [T.land2 + 0.15, 1.03],
      [T.land2 + 0.27, 1],
    ],
    [Easing.in(Easing.quad), Easing.in(Easing.quad), Easing.out(Easing.quad)],
  );
  const squashX = 1 / squashY ** 0.8;

  // O "a" sente o peso do ponto.
  const nudge = keyframes(
    t,
    [
      [T.land, 0],
      [T.land + 0.05, 9],
      [T.land + 0.3, 0],
      [T.land2, 0],
      [T.land2 + 0.04, 3],
      [T.land2 + 0.2, 0],
    ],
    [rise, smooth, smooth, rise, smooth],
  );

  const aOpacity = interpolate(t, [T.aIn, T.aIn + 0.8], [0, 1], { ...clamp, easing: expoOut });
  const aRise = interpolate(t, [T.aIn, T.aSettled], [60, 0], { ...clamp, easing: expoOut });

  // Janela entre o "a" e o ponto: revela "dremai" já na posição final; a borda tem leve degradê que some no fim.
  const windowLeft = aX + layout.aAdvance;
  const windowRight = dotX + dot.before;
  const feather = 0.14 * FONT_SIZE * interpolate(open, [0.6, 1], [1, 0], clamp);
  // Fragmentos do começo da abertura entram suaves, para não lerem como outra palavra.
  const middleOpacity = interpolate(open, [0, 0.45], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
  const middle = [...WORD].map((char, i) => ({ char, i })).slice(1);
  const advanceOf = (i: number) => (letterX[i + 1] ?? layout.wordWidth - dot.advance) - letterX[i];
  /** Deslize quase imperceptível: as letras se acomodam um pouco para fora enquanto a janela abre. */
  const middleX = (i: number) => {
    const center = aFinal + letterX[i] + advanceOf(i) / 2;
    return center * (0.95 + 0.05 * open) - advanceOf(i) / 2;
  };
  const windowTop = -1.2 * FONT_SIZE;

  const taglineP = interpolate(t, [T.taglineIn, T.taglineSettled], [0, 1], { ...clamp, easing: expoOut });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: ground,
        // Aproximação lenta durante todo o vídeo.
        scale: interpolate(t, [0, T.end], [1, 1.035]),
      }}
    >
      {/* Origem = linha de base no centro do quadro, compensada pela altura-x e com leve elevação óptica. */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: `calc(50% + ${xHeight / 2 + lift}px)`,
          width: 0,
          height: 0,
          fontFamily: `"${SERIF}"`,
          fontSize: FONT_SIZE,
          lineHeight: 1,
          color: INK,
          scale: wordScale,
          transformOrigin: `0px ${-xHeight / 2}px`,
        }}
      >
        <ContactShadow x={aX + layout.aAdvance * 0.5} width={layout.aAdvance * 0.9} opacity={LETTER_SHADOW.opacity * aOpacity} blur={LETTER_SHADOW.blur} />
        <ContactShadow
          x={dotX + dot.before + dot.size / 2}
          width={dot.size * squashX * interpolate(altitude, [0, 700], [1.05, 2.2], clamp)}
          opacity={interpolate(altitude, [0, 250, 900], [0.3, 0.12, 0], clamp)}
          blur={interpolate(altitude, [0, 700], [5, 30], clamp)}
        />

        {paint && (
          <>
            <Puddle x={landX} at={T.land} size={dot.size} t={t} retract={[T.land + 0.05, T.bounceTop - 0.04]} />
            <Puddle x={landX} at={T.land2} size={dot.size} t={t} retract={[T.land2 + 0.08, T.land2 + 0.4]} reach={0.45} />
          </>
        )}

        <span
          style={{
            position: "absolute",
            left: aX,
            top: -baseline,
            opacity: aOpacity,
            filter: `blur(${interpolate(t, [T.aIn, T.aSettled], [22, 0], { ...clamp, easing: expoOut })}px)`,
            translate: `0px ${aRise + nudge}px`,
            scale: interpolate(t, [T.aIn, T.aSettled], [0.94, 1], { ...clamp, easing: expoOut }),
          }}
        >
          a
        </span>

        {open > 0 && (
          <div
            style={{
              position: "absolute",
              left: windowLeft - feather,
              top: windowTop,
              width: Math.max(0, windowRight - windowLeft + 2 * feather),
              height: 2 * FONT_SIZE,
              overflow: "hidden",
              opacity: middleOpacity,
              maskImage: `linear-gradient(to right, transparent, black ${feather}px, black calc(100% - ${feather}px), transparent)`,
            }}
          >
            {middle.map(({ char, i }) => (
              <div key={i}>
                <ContactShadowAt
                  x={middleX(i) + advanceOf(i) / 2 - (windowLeft - feather)}
                  y={-windowTop}
                  width={advanceOf(i) * 0.85}
                />
                <span style={{ position: "absolute", left: middleX(i) - (windowLeft - feather), top: -windowTop - baseline }}>
                  {char}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Gotas voam e pousam à frente das letras. */}
        {paint && splashes.map((spec) => <Splash key={spec.seed} spec={spec} t={t} />)}

        <div
          style={{
            position: "absolute",
            left: dotX + dot.before,
            top: dot.descent - dot.size,
            width: dot.size,
            height: dot.size,
            borderRadius: "50%",
            backgroundColor: dotColor,
            transformOrigin: "50% 100%",
            translate: `0px ${dropY}px`,
            scale: `${squashX} ${squashY}`,
          }}
        />

        {official && <OfficialSettle official={official} t={t} inkLeft={aFinal + layout.wordInk.left} inkRight={aFinal + layout.wordInk.right} inkTop={-layout.wordInk.ascent} inkBottom={layout.wordInk.descent} />}
      </div>

      {tagline && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            // Linha de base da palavra final + espaço.
            top: height / 2 + lift + (xHeight / 2) * finalScale + TAGLINE_GAP,
            textAlign: "center",
            fontFamily: `"${SANS}"`,
            fontSize: TAGLINE_SIZE,
            fontWeight: 400,
            letterSpacing: "0.01em",
            color: "#3A3A3A",
            opacity: taglineP,
            filter: `blur(${(1 - taglineP) * 6}px)`,
            translate: `0px ${(1 - taglineP) * 14}px`,
          }}
        >
          {tagline}
        </div>
      )}

      {/* Sons sintetizados por videos/scripts/make-sfx.mjs. */}
      {!silent && (
        <>
          <Sequence from={Math.round((T.land - 0.5) * fps)} durationInFrames={Math.round(0.5 * fps)} name="Ar da queda">
            <Audio src={staticFile("sfx/fall.wav")} volume={0.5} />
          </Sequence>
          <Sequence from={Math.round(T.land * fps)} name="Impacto">
            <Audio src={staticFile("sfx/tap.wav")} />
            {paint && <Audio src={staticFile("sfx/splat.wav")} volume={0.9} />}
          </Sequence>
          <Sequence from={Math.round(T.land2 * fps)} name="Quique">
            <Audio src={staticFile("sfx/tap-small.wav")} />
            {paint && <Audio src={staticFile("sfx/splat-small.wav")} volume={0.8} />}
          </Sequence>
          <Sequence from={Math.round((T.openStart - 0.1) * fps)} name="Abertura">
            <Audio src={staticFile("sfx/swell.wav")} volume={0.7} />
          </Sequence>
          <Sequence from={Math.round(T.openEnd * fps)} name="Assinatura">
            <Audio src={staticFile("sfx/note.wav")} volume={0.8} />
          </Sequence>
        </>
      )}
    </AbsoluteFill>
  );
};

/** Sombra de contato dentro da janela (coordenadas da janela). */
const ContactShadowAt = ({ x, y, width }: { x: number; y: number; width: number }) => (
  <div style={{ position: "absolute", left: 0, top: y }}>
    <ContactShadow x={x} width={width} opacity={LETTER_SHADOW.opacity} blur={LETTER_SHADOW.blur} />
  </div>
);

/** O arquivo oficial entra sobre a palavra animada, com as letras alinhadas (coordenadas do contêiner da palavra). */
const OfficialSettle = ({ official, t, inkLeft, inkRight, inkTop, inkBottom }: {
  official: OfficialLogo; t: number; inkLeft: number; inkRight: number; inkTop: number; inkBottom: number;
}) => {
  const [x0, y0, x1, y1] = official.letters;
  const k = (inkRight - inkLeft) / (x1 - x0);
  // Centro vertical das letras alinhado (o arquivo pode ter respiro diferente da fonte).
  const top = (inkTop + inkBottom) / 2 - ((y0 + y1) / 2) * k;
  const opacity = interpolate(t, [T.openEnd + 0.15, T.openEnd + 0.55], [0, 1], { ...clamp, easing: smooth });
  if (opacity <= 0) return null;
  return (
    <Img
      src={official.src}
      style={{ position: "absolute", left: inkLeft - x0 * k, top, width: official.size[0] * k, height: official.size[1] * k, opacity, maxWidth: "none" }}
    />
  );
};
