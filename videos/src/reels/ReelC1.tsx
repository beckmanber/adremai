// Reel C1 — "Do ponto ao negócio": a gota laranja quica e cada quique constrói uma peça
// (traço → grade → esqueleto → site), a câmera passeia pela página em 3D, surgem paleta, logo e
// "no ar", tudo se recolhe na gota e o fechamento aprovado forma "adremai.".
// Startup fictícia "nuvio" (demonstração).
import { HtmlInCanvasMotionBlur } from "@remotion/motion-blur";
import { AbsoluteFill, Easing, interpolate, Sequence, useVideoConfig } from "remotion";
import { LogoIntro } from "../LogoIntro";
import { Splash, type SplashSpec } from "../Paint";
import {
  clamp,
  DrawPath,
  expoOut,
  GRAY,
  Grain,
  INK,
  keyframes,
  ORANGE,
  PAPER,
  SANS,
  SERIF,
  Sfx,
  smooth,
  Stage,
  useFonts,
  useSeconds,
} from "./kit";

const W = 1080;
const H = 1920;
const CX = W / 2;
const FLOOR = 1250;
const D = 110;

// ---------- Física da gota (com câmera lenta no primeiro impacto) ----------

/** Tempo simulado: normal, câmera lenta a 20% em volta do impacto, normal de novo. */
function sim(t: number) {
  if (t < 0.45) return t;
  if (t < 1.4) return 0.45 + (t - 0.45) * 0.2;
  return 0.64 + (t - 1.4);
}
const G = 11600;
const RESTITUTION = 0.7;
/** Impactos em tempo simulado e velocidade de saída de cada um. */
const BOUNCES = (() => {
  const list: { at: number; vIn: number; vOut: number }[] = [];
  let at = 0.5;
  let vIn = G * 0.5;
  for (let i = 0; i < 4; i++) {
    const vOut = i < 3 ? vIn * RESTITUTION : 0;
    list.push({ at, vIn, vOut });
    at += (2 * vOut) / G;
    vIn = vOut;
  }
  return list;
})();
/** Converte tempo simulado de volta para segundos reais. */
function real(s: number) {
  if (s < 0.45) return s;
  if (s < 0.64) return 0.45 + (s - 0.45) / 0.2;
  return 1.4 + (s - 0.64);
}
const IMPACT = BOUNCES.map((b) => real(b.at));

function dropAt(s: number) {
  // Antes do primeiro impacto: queda livre.
  if (s < BOUNCES[0].at) {
    const y = FLOOR - 0.5 * G * (BOUNCES[0].at ** 2 - s ** 2);
    const v = G * s;
    return { y, sx: 1 / Math.sqrt(1 + v / 30000), sy: 1 + v / 30000 };
  }
  let i = BOUNCES.length - 1;
  while (i > 0 && s < BOUNCES[i].at) i--;
  const b = BOUNCES[i];
  const tau = s - b.at;
  const y = b.vOut ? FLOOR - (b.vOut * tau - 0.5 * G * tau * tau) : FLOOR;
  // Achata logo depois de cada impacto, proporcional à velocidade de chegada.
  const amount = 0.32 * (b.vIn / (G * 0.5));
  const squash = tau < 0.08 ? amount * Math.sin((Math.PI * tau) / 0.08) : 0;
  const v = Math.abs(b.vOut - G * tau);
  const stretch = squash ? 0 : Math.min(0.2, v / 30000);
  return { y: Math.min(FLOOR, y), sx: (1 + squash * 1.1) / Math.sqrt(1 + stretch), sy: (1 - squash) * (1 + stretch) };
}

const SPLASHES: SplashSpec[] = [
  { at: BOUNCES[0].at, x: CX, y: -D * 0.15, count: 22, seed: 101, speed: [1600, 3800], angle: [15, 75], radius: [6, 18] },
  { at: BOUNCES[1].at, x: CX, y: -D * 0.12, count: 9, seed: 103, speed: [1000, 2300], angle: [20, 70], radius: [4, 10] },
  { at: BOUNCES[2].at, x: CX, y: -D * 0.1, count: 5, seed: 107, speed: [700, 1500], angle: [25, 70], radius: [3, 7] },
];

// ---------- Layout da página fictícia ----------

const PAGE = { x: 90, y: 250, w: 900, h: 1440, r: 28 };
const CTA = { x: 390, y: 952, w: 300, h: 96 };

function rect(x: number, y: number, w: number, h: number, r = 0) {
  return `M ${x + r} ${y} H ${x + w - r} Q ${x + w} ${y} ${x + w} ${y + r} V ${y + h - r} Q ${x + w} ${y + h} ${x + w - r} ${y + h} H ${x + r} Q ${x} ${y + h} ${x} ${y + h - r} V ${y + r} Q ${x} ${y} ${x + r} ${y} Z`;
}

const WIREFRAME = [
  rect(PAGE.x, PAGE.y, PAGE.w, PAGE.h, PAGE.r),
  `M ${PAGE.x} 360 H ${PAGE.x + PAGE.w}`,
  rect(130, 290, 140, 40, 8),
  `M 760 310 H 830 M 870 310 H 950`,
  rect(130, 450, 620, 70, 10),
  rect(130, 540, 700, 70, 10),
  rect(130, 630, 480, 70, 10),
  `M 130 760 H 700`,
  rect(CTA.x, CTA.y, CTA.w, CTA.h, CTA.h / 2),
  rect(130, 1110, 820, 520, 20),
];

// ---------- Cenas ----------

const T = {
  ctaMorph: [3.0, 3.4] as const,
  fill: 3.4,
  tilt: 4.6,
  scroll: [5.0, 6.4] as const,
  pullBack: [6.6, 7.4] as const,
  palette: 7.7,
  logo: 8.1,
  live: 8.5,
  collapse: 9.6,
  absorbed: 10.3,
  launch: [10.55, 10.85] as const,
  outro: 10.9,
  /** Ponto do fechamento aprovado em que o reel entra (o "a" já se formando). */
  outroFrom: 0.6,
};

/** Fator de recolhimento de um elemento (0 = no lugar, 1 = absorvido no centro). */
function collapseOf(t: number, order: number) {
  const start = T.collapse + order * 0.09;
  return interpolate(t, [start, start + 0.55], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
}

/** Leva um elemento centrado em (x, y) para o centro do quadro, encolhendo. */
function collapseStyle(t: number, order: number, x: number, y: number): React.CSSProperties {
  const c = collapseOf(t, order);
  return { translate: `${(CX - x) * c}px ${(H / 2 - y) * c}px`, scale: 1 - c, opacity: c > 0.97 ? 0 : 1 };
}

const Drop = () => {
  const t = useSeconds();
  if (t > T.ctaMorph[1]) return null;
  const s = sim(t);
  const { y, sx, sy } = dropAt(s);
  // Depois do último quique, a gota sobe para o botão e vira a pílula do CTA.
  const m = interpolate(t, [...T.ctaMorph], [0, 1], { ...clamp, easing: smooth });
  const hop = Math.sin(Math.PI * m) * 120;
  const cx = CX;
  const bottom = y + (CTA.y + CTA.h - y) * m - hop;
  const w = D + (CTA.w - D) * m;
  const h = D + (CTA.h - D) * m;
  return (
    <div
      style={{
        position: "absolute",
        left: cx - w / 2,
        top: bottom - h,
        width: w,
        height: h,
        borderRadius: h / 2,
        backgroundColor: ORANGE,
        transformOrigin: "50% 100%",
        scale: m > 0 ? 1 : `${sx} ${sy}`,
      }}
    />
  );
};

const FloorLine = () => {
  const t = useSeconds();
  const grow = interpolate(t, [IMPACT[0], IMPACT[0] + 0.7], [0, 1], { ...clamp, easing: expoOut });
  const fade = interpolate(t, [IMPACT[2], IMPACT[2] + 0.45], [1, 0], clamp);
  if (grow <= 0 || fade <= 0) return null;
  const half = 450 * grow;
  return <div style={{ position: "absolute", left: CX - half, top: FLOOR + 26, width: half * 2, height: 5, borderRadius: 3, backgroundColor: ORANGE, opacity: fade }} />;
};

const Grid = () => {
  const t = useSeconds();
  const fade = interpolate(t, [IMPACT[2], IMPACT[2] + 0.55], [1, 0], clamp);
  if (t < IMPACT[1] || fade <= 0) return null;
  const lines: { d: string; dist: number }[] = [];
  for (let k = 0; k <= 6; k++) {
    const x = 90 + 150 * k;
    lines.push({ d: `M ${x} 250 V 1690`, dist: Math.abs(x - CX) });
  }
  for (let k = 0; k <= 9; k++) {
    const y = 250 + 160 * k;
    lines.push({ d: `M 90 ${y} H 990`, dist: Math.abs(y - FLOOR) });
  }
  return (
    <Stage>
      {lines.map((l, i) => {
        const start = IMPACT[1] + l.dist / 2600;
        const p = interpolate(t, [start, start + 0.45], [0, 1], { ...clamp, easing: expoOut });
        return <DrawPath key={i} d={l.d} progress={p} width={2.5} opacity={0.22 * fade} />;
      })}
    </Stage>
  );
};

const Wireframe = () => {
  const t = useSeconds();
  const fadeOut = interpolate(t, [T.fill - 0.05, T.fill + 0.25], [1, 0], clamp);
  if (t < IMPACT[2] || fadeOut <= 0) return null;
  return (
    <Stage>
      {WIREFRAME.map((d, i) => {
        const start = IMPACT[2] + i * 0.05;
        const p = interpolate(t, [start, start + 0.5], [0, 1], { ...clamp, easing: expoOut });
        // A moldura da página fica; os blocos dão lugar ao conteúdo.
        return <DrawPath key={i} d={d} progress={p} width={i === 0 ? 3 : 2.5} opacity={i === 0 ? 1 : fadeOut} />;
      })}
    </Stage>
  );
};

/** Linha de texto que sobe de dentro de uma máscara. */
const Reveal = ({ at, children, style }: { at: number; children: React.ReactNode; style: React.CSSProperties }) => {
  const t = useSeconds();
  const p = interpolate(t, [at, at + 0.7], [0, 1], { ...clamp, easing: expoOut });
  return (
    <div style={{ position: "absolute", overflow: "hidden", ...style }}>
      <div style={{ translate: `0px ${(1 - p) * 110}%`, filter: `blur(${(1 - p) * 8}px)` }}>{children}</div>
    </div>
  );
};

const CALENDAR_CHIPS = [3, 9, 10, 16, 19, 24];

const PageContent = () => {
  const t = useSeconds();
  const fill = (at: number) => interpolate(t, [at, at + 0.5], [0, 1], { ...clamp, easing: expoOut });
  const scroll = interpolate(t, [...T.scroll], [0, -560], { ...clamp, easing: smooth });
  return (
    <div style={{ position: "absolute", inset: 0, translate: `0px ${scroll}px` }}>
      <div style={{ position: "absolute", left: 130, top: 282, fontFamily: SERIF, fontSize: 46, opacity: fill(T.fill), color: INK }}>
        nuvio
      </div>
      <div
        style={{ position: "absolute", left: 740, top: 294, fontFamily: SANS, fontSize: 26, color: GRAY, display: "flex", gap: 34, opacity: fill(T.fill + 0.1) }}
      >
        <span>Produto</span>
        <span>Preços</span>
      </div>
      {["Sua agenda", "se organiza", "sozinha"].map((line, i) => (
        <Reveal key={line} at={T.fill + 0.15 + i * 0.09} style={{ left: 126, top: 432 + i * 92, height: 112, width: 820 }}>
          <span style={{ fontFamily: SERIF, fontSize: 96, lineHeight: "112px", color: INK }}>
            {line}
            {i === 2 && <span style={{ color: ORANGE }}>.</span>}
          </span>
        </Reveal>
      ))}
      <Reveal at={T.fill + 0.4} style={{ left: 130, top: 742, width: 820, height: 48 }}>
        <span style={{ fontFamily: SANS, fontSize: 32, color: GRAY }}>Agendamentos para clínicas, sem planilha.</span>
      </Reveal>
      <div
        style={{
          position: "absolute",
          left: CTA.x,
          top: CTA.y,
          width: CTA.w,
          height: CTA.h,
          borderRadius: CTA.h / 2,
          backgroundColor: ORANGE,
          opacity: t >= T.ctaMorph[1] ? 1 : 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: SANS,
          fontWeight: 600,
          fontSize: 32,
          color: "white",
        }}
      >
        <span style={{ opacity: fill(T.ctaMorph[1]) }}>Começar</span>
      </div>
      {/* Bloco de produto: um calendário que se preenche. */}
      <div
        style={{
          position: "absolute",
          left: 130,
          top: 1110,
          width: 820,
          height: 520,
          borderRadius: 20,
          backgroundColor: "#F6F2EC",
          opacity: fill(T.fill + 0.3),
          padding: 40,
          boxSizing: "border-box",
        }}
      >
        <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 600, color: INK, marginBottom: 26 }}>Novembro</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 14 }}>
          {Array.from({ length: 28 }, (_, i) => {
            const chip = CALENDAR_CHIPS.indexOf(i);
            const pop = chip >= 0 ? interpolate(t, [T.fill + 0.6 + chip * 0.1, T.fill + 0.9 + chip * 0.1], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.2)) }) : 0;
            return (
              <div key={i} style={{ height: 78, borderRadius: 12, backgroundColor: "white", position: "relative" }}>
                {chip >= 0 && (
                  <div style={{ position: "absolute", inset: 10, borderRadius: 8, backgroundColor: ORANGE, scale: pop }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* Abaixo da dobra. */}
      <Reveal at={T.scroll[0] + 0.35} style={{ left: 126, top: 1740, width: 820, height: 96 }}>
        <span style={{ fontFamily: SERIF, fontSize: 72, lineHeight: "96px", color: INK }}>Menos faltas.</span>
      </Reveal>
      {["Confirma pelo WhatsApp", "Lembra o paciente", "Encaixa horários vagos"].map((label, i) => {
        const p = fill(T.scroll[0] + 0.55 + i * 0.12);
        return (
          <div
            key={label}
            style={{ position: "absolute", left: 130, top: 1880 + i * 150, display: "flex", alignItems: "center", gap: 30, opacity: p, translate: `${(1 - p) * 60}px 0px` }}
          >
            <div style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: ORANGE }} />
            <span style={{ fontFamily: SANS, fontSize: 38, fontWeight: 600, color: INK }}>{label}</span>
          </div>
        );
      })}
    </div>
  );
};

/** A página inteira com a câmera em 3D. */
const Page = () => {
  const t = useSeconds();
  const rx = keyframes(t, [[T.fill, 0], [T.tilt, 12], [T.scroll[1], 8], [T.pullBack[1], 0]], [smooth, smooth, smooth]);
  const ry = keyframes(t, [[T.fill, 0], [T.tilt, -14], [T.scroll[1], 10], [T.pullBack[1], 0]], [smooth, smooth, smooth]);
  const sc = keyframes(t, [[T.fill, 1], [T.tilt, 0.86], [T.pullBack[0], 0.86], [T.pullBack[1], 0.46]], [smooth, smooth, smooth]);
  const ty = keyframes(t, [[T.pullBack[0], 0], [T.pullBack[1], 70]], [smooth]);
  const showFrameFill = t >= T.fill;
  return (
    <AbsoluteFill style={{ perspective: 2600, ...collapseStyle(t, 3, CX, H / 2) }}>
      <AbsoluteFill style={{ rotate: `x ${rx}deg`, transform: `rotateY(${ry}deg)`, scale: sc, translate: `0px ${ty}px`, transformStyle: "preserve-3d" }}>
        {showFrameFill && (
          <div
            style={{
              position: "absolute",
              left: PAGE.x,
              top: PAGE.y,
              width: PAGE.w,
              height: PAGE.h,
              borderRadius: PAGE.r,
              backgroundColor: "white",
              boxShadow: `0 ${40 * (1 - sc) + 10}px ${120 * (1 - sc) + 30}px rgba(0,0,0,${0.06 + 0.1 * (1 - sc)})`,
              opacity: interpolate(t, [T.fill, T.fill + 0.4], [0, 1], clamp),
            }}
          />
        )}
        <FloorLine />
        <Grid />
        <Wireframe />
        <div style={{ position: "absolute", left: PAGE.x, top: PAGE.y, width: PAGE.w, height: PAGE.h, overflow: "hidden", borderRadius: PAGE.r }}>
          <div style={{ position: "absolute", left: -PAGE.x, top: -PAGE.y, width: W, height: H }}>
            <PageContent />
          </div>
        </div>
        {t >= T.fill && (
          <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
            <path d={WIREFRAME[0]} fill="none" stroke={INK} strokeWidth={3} opacity={interpolate(t, [T.fill + 0.2, T.fill + 0.7], [1, 0.12], clamp)} />
          </svg>
        )}
        <Drop />
        <div style={{ position: "absolute", left: 0, top: FLOOR, width: W, height: 0, opacity: interpolate(t, [T.ctaMorph[0], T.fill + 0.2], [1, 0], clamp) }}>
          {SPLASHES.map((spec) => (
            <Splash key={spec.seed} spec={spec} t={sim(t)} />
          ))}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const Card = ({
  x,
  y,
  w,
  h,
  at,
  from,
  order,
  rotate = 0,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  at: number;
  from: [number, number];
  order: number;
  rotate?: number;
  children: React.ReactNode;
}) => {
  const t = useSeconds();
  if (t < at) return null;
  const p = interpolate(t, [at, at + 0.75], [0, 1], { ...clamp, easing: expoOut });
  const float = Math.sin(t * 1.4 + order) * 7;
  return (
    <div style={{ position: "absolute", inset: 0, ...collapseStyle(t, order, x, y) }}>
      <div
        style={{
          position: "absolute",
          left: x - w / 2,
          top: y - h / 2,
          width: w,
          height: h,
          borderRadius: 30,
          backgroundColor: "white",
          boxShadow: "0 30px 80px rgba(0,0,0,0.10), 0 4px 14px rgba(0,0,0,0.05)",
          translate: `${from[0] * (1 - p)}px ${from[1] * (1 - p) + float}px`,
          rotate: `${rotate * (1 - p) + rotate * 0.25}deg`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {children}
      </div>
    </div>
  );
};

const Pop = ({ at, children }: { at: number; children: React.ReactNode }) => {
  const t = useSeconds();
  const p = interpolate(t, [at, at + 0.4], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.4)) });
  return <div style={{ scale: p }}>{children}</div>;
};

const Cards = () => (
  <>
    <Card x={300} y={370} w={420} h={230} at={T.palette} from={[-700, -60]} order={0} rotate={-10}>
      <div style={{ display: "flex", gap: 22 }}>
        {[ORANGE, INK, "#F3EDE4", GRAY].map((c, i) => (
          <Pop key={c} at={T.palette + 0.25 + i * 0.07}>
            <div style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: c, boxShadow: c === "#F3EDE4" ? "inset 0 0 0 2px #E2DACD" : undefined }} />
          </Pop>
        ))}
      </div>
    </Card>
    <Card x={790} y={440} w={360} h={330} at={T.logo} from={[700, 40]} order={1} rotate={9}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        <Pop at={T.logo + 0.2}>
          <div
            style={{
              width: 130,
              height: 130,
              borderRadius: 65,
              backgroundColor: ORANGE,
              color: "white",
              fontFamily: SERIF,
              fontSize: 110,
              lineHeight: "118px",
              textAlign: "center",
            }}
          >
            n
          </div>
        </Pop>
        <div style={{ fontFamily: SERIF, fontSize: 58, color: INK }}>nuvio</div>
      </div>
    </Card>
    <Card x={CX} y={1560} w={860} h={170} at={T.live} from={[0, 520]} order={2}>
      <div style={{ display: "flex", alignItems: "center", gap: 28, width: "100%", padding: "0 44px", boxSizing: "border-box" }}>
        <Pop at={T.live + 0.2}>
          <div style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: ORANGE, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={34} height={34} viewBox="0 0 34 34">
              <path d="M 7 18 L 14 25 L 27 10" fill="none" stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </Pop>
        <div>
          <div style={{ fontFamily: SANS, fontSize: 36, fontWeight: 600, color: INK }}>Seu site está no ar</div>
          <div style={{ fontFamily: SANS, fontSize: 28, color: GRAY, marginTop: 4 }}>nuvio-x7k2p.adremai.com</div>
        </div>
      </div>
    </Card>
  </>
);

/** Tudo absorvido: a gota renasce no centro e dispara para cima. */
const Rebirth = () => {
  const t = useSeconds();
  if (t < T.absorbed - 0.15 || t > T.launch[1]) return null;
  const grow = interpolate(t, [T.absorbed - 0.15, T.absorbed + 0.15], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
  const up = interpolate(t, [...T.launch], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  const y = H / 2 + (-300 - H / 2) * up;
  return (
    <div
      style={{
        position: "absolute",
        left: CX - D / 2,
        top: y - D / 2,
        width: D,
        height: D,
        borderRadius: "50%",
        backgroundColor: ORANGE,
        scale: `${grow / (1 + up * 0.4)} ${grow * (1 + up * 0.8)}`,
      }}
    />
  );
};

const Scenes = () => (
  <AbsoluteFill style={{ backgroundColor: PAPER }}>
    <Page />
    <Cards />
    <Rebirth />
  </AbsoluteFill>
);

export const ReelC1 = () => {
  useFonts();
  const { fps, width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <Sequence durationInFrames={Math.round(T.outro * fps)} name="Do ponto ao site">
        <HtmlInCanvasMotionBlur width={width} height={height} samples={8} shutterAngle={200}>
          <Scenes />
        </HtmlInCanvasMotionBlur>
      </Sequence>
      <Sequence from={Math.round(T.outro * fps)} name="Fechamento aprovado">
        <Sequence from={-Math.round(T.outroFrom * fps)}>
          <LogoIntro tagline={null} paint />
        </Sequence>
      </Sequence>
      <Grain />

      {/* Som: queda, impactos em câmera lenta, construção, câmera, cartões, recolhimento. */}
      <Sfx at={IMPACT[0] - 0.5} src="fall.wav" volume={0.5} />
      <Sfx at={IMPACT[0]} src="tap.wav" />
      <Sfx at={IMPACT[0]} src="splat.wav" />
      <Sfx at={IMPACT[0]} src="boom.wav" volume={0.55} />
      <Sfx at={IMPACT[1]} src="tap-small.wav" />
      <Sfx at={IMPACT[1]} src="splat-small.wav" volume={0.8} />
      <Sfx at={IMPACT[1]} src="whoosh.wav" volume={0.25} />
      <Sfx at={IMPACT[2]} src="tap-small.wav" volume={0.7} />
      <Sfx at={IMPACT[2]} src="scribble.wav" volume={0.6} />
      <Sfx at={T.ctaMorph[0]} src="pop-low.wav" volume={0.8} />
      <Sfx at={T.fill} src="whoosh.wav" volume={0.35} />
      {CALENDAR_CHIPS.map((_, i) => (
        <Sfx key={i} at={T.fill + 0.6 + i * 0.1} src="pop.wav" volume={0.3} />
      ))}
      <Sfx at={T.tilt - 0.6} src="whoosh-long.wav" volume={0.4} />
      <Sfx at={T.scroll[0]} src="whoosh.wav" volume={0.3} />
      <Sfx at={T.pullBack[0]} src="whoosh-long.wav" volume={0.5} />
      <Sfx at={T.palette} src="whoosh.wav" volume={0.45} />
      <Sfx at={T.palette + 0.3} src="pop.wav" volume={0.5} />
      <Sfx at={T.logo} src="whoosh.wav" volume={0.45} />
      <Sfx at={T.logo + 0.25} src="pop-low.wav" volume={0.6} />
      <Sfx at={T.live + 0.15} src="ding.wav" volume={0.8} />
      <Sfx at={T.collapse} src="whoosh-long.wav" volume={0.6} />
      <Sfx at={T.absorbed} src="boom.wav" volume={0.9} />
      <Sfx at={T.launch[0]} src="whoosh.wav" volume={0.6} />
    </AbsoluteFill>
  );
};

export const REEL_C1_SECONDS = 17;
