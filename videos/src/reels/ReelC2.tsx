// Reel C2 — "Cofundador": o "a" preto é o fundador, o ponto laranja é o Adremai.
// Em cada etapa o preto faz o gesto bruto (rabisco) e o laranja o transforma em algo pronto:
// pesquisa, nome, identidade, site, lançamento. As entregas se recolhem na dupla e ela vira "adremai."
// (só a marca, sem frase). Startup fictícia "nuvio" (demonstração).
import { HtmlInCanvasMotionBlur } from "@remotion/motion-blur";
import { AbsoluteFill, Easing, Freeze, interpolate, Sequence, spring, useVideoConfig } from "remotion";
import { LogoIntro, useBrandLayout, type Layout } from "../LogoIntro";
import { Splash } from "../Paint";
import {
  clamp,
  DrawPath,
  expoOut,
  GRAY,
  Grain,
  INK,
  ORANGE,
  PAPER,
  type Pt,
  roughen,
  SANS,
  SERIF,
  Sfx,
  smooth,
  smoothPath,
  Stage,
  useSeconds,
} from "./kit";

const W = 1080;
const H = 1920;
const CX = W / 2;
/** Sem frase no fechamento: só "adremai.", como no C1. */
const TAGLINE = null;

const T = {
  /** Trecho do fechamento aprovado usado na abertura (o "a" surge, a gota cai e quica). */
  introFrom: 0.5,
  pairFreeze: 2.95,
  toTop: [2.45, 3.05] as const,
  scenes: 3.15,
  sceneLength: 1.55,
  gather: [10.95, 11.3] as const,
  toCenter: [11.2, 11.9] as const,
  end: 16.5,
};
const introLength = T.pairFreeze - T.introFrom;

/** Escala e posição da dupla congelada no topo durante as etapas. */
export const PAIR_SCALE = 0.42;
export const PAIR_TOP_Y = 360;

/** Onde o "a" e o ponto estão na tela, dado o estado da dupla (escala/deslocamento do layer). */
export function pairGeometry(layout: Layout, scale: number, shiftY: number) {
  const push = 1 + 0.035 * (T.pairFreeze / 8);
  const originY = H / 2 + layout.xHeight / 2 - 0.04 * H;
  const toScreen = ([x, y]: Pt): Pt => [CX + (x - CX) * push * scale, H / 2 + (y - H / 2) * push * scale + shiftY];
  const aLeft = -layout.aAdvance / 2;
  const dotLeft = aLeft + layout.aDotWidth - layout.dot.advance + layout.dot.before;
  return {
    a: toScreen([CX + aLeft + layout.aAdvance / 2, originY - layout.xHeight / 2]),
    dot: toScreen([CX + dotLeft + layout.dot.size / 2, originY + layout.dot.descent - layout.dot.size / 2]),
    dotSize: layout.dot.size * push * scale,
    center: toScreen([CX, originY - layout.xHeight / 2]),
  };
}

function usePairTransform(layout: Layout) {
  const t = useSeconds();
  const base = pairGeometry(layout, 1, 0);
  const shiftEnd = PAIR_TOP_Y - (H / 2 + (base.center[1] - H / 2) * PAIR_SCALE);
  const up = interpolate(t, [...T.toTop], [0, 1], { ...clamp, easing: smooth });
  const down = interpolate(t, [...T.toCenter], [0, 1], { ...clamp, easing: smooth });
  const k = up * (1 - down);
  const scale = interpolate(k, [0, 1], [1, PAIR_SCALE], { output: "perceptual-scale" });
  return { scale, shiftY: shiftEnd * k };
}

// ---------- Etapas ----------

type SceneProps = { start: number; index: number; dot: Pt; dotSize: number };

const CONTENT: Pt = [CX, 1150];
const CHIP_Y = 1730;
const chipX = (i: number) => CX + (i - 2) * 168;

/** Tempos de uma etapa, relativos ao seu início. */
const S = { draw: [0, 0.5] as const, launch: 0.42, impact: 0.75, reveal: [0.75, 1.15] as const, fly: [1.25, 1.55] as const };

function sceneClock(t: number, start: number) {
  const u = t - start;
  return {
    u,
    draw: interpolate(u, [...S.draw], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) }),
    reveal: interpolate(u, [...S.reveal], [0, 1], { ...clamp, easing: expoOut }),
    fly: interpolate(u, [...S.fly], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }),
    roughFade: interpolate(u, [S.impact, S.impact + 0.25], [1, 0], clamp),
  };
}

/** Gota lançada do ponto da dupla até o ponto de impacto, em arco balístico. */
const LaunchedDrop = ({ start, from, to, size }: { start: number; from: Pt; to: Pt; size: number }) => {
  const t = useSeconds();
  const u = t - start;
  const flight = S.impact - S.launch;
  if (u < S.launch || u > S.impact) return null;
  const p = (u - S.launch) / flight;
  // Parábola com ápice acima dos dois pontos.
  const apex = Math.min(from[1], to[1]) - 220;
  const x = from[0] + (to[0] - from[0]) * p;
  const yLinear = from[1] + (to[1] - from[1]) * p;
  const lift = 4 * (Math.min(from[1], to[1]) - apex) * p * (1 - p);
  const y = yLinear - lift;
  const grow = 0.5 + 0.5 * p;
  return (
    <div
      style={{
        position: "absolute",
        left: x - (size * grow) / 2,
        top: y - (size * grow) / 2,
        width: size * grow,
        height: size * grow,
        borderRadius: "50%",
        backgroundColor: ORANGE,
      }}
    />
  );
};

/** Impacto: respingo curto e onda laranja que revela o resultado limpo. */
const Impact = ({ start, at, children, seed }: { start: number; at: Pt; children: React.ReactNode; seed: number }) => {
  const t = useSeconds();
  const { u, reveal, fly } = sceneClock(t, start);
  if (u < S.impact) return null;
  const r = 760 * reveal;
  const ring = interpolate(u, [S.impact, S.impact + 0.45], [1, 0], clamp);
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: at[1], width: W, height: 0, opacity: interpolate(u, [S.impact + 0.3, S.fly[0]], [1, 0], clamp) }}>
        <Splash spec={{ at: start + S.impact, x: at[0], y: -10, count: 12, seed: 300 + seed, speed: [900, 2200], angle: [20, 80], radius: [4, 11] }} t={t} />
      </div>
      <div
        style={{
          position: "absolute",
          inset: 0,
          clipPath: `circle(${r}px at ${at[0]}px ${at[1]}px)`,
          ...flyToChip(fly, seed),
        }}
      >
        {children}
      </div>
      {ring > 0 && (
        <Stage>
          <circle cx={at[0]} cy={at[1]} r={r} fill="none" stroke={ORANGE} strokeWidth={14 * ring} opacity={ring} />
        </Stage>
      )}
    </>
  );
};

/** O resultado encolhe e voa para o seu lugar na fileira de entregas. */
function flyToChip(fly: number, index: number): React.CSSProperties {
  if (fly <= 0) return {};
  const dx = (chipX(index) - CONTENT[0]) * fly;
  const dy = (CHIP_Y - CONTENT[1]) * fly;
  return { translate: `${dx}px ${dy}px`, scale: 1 - 0.86 * fly, opacity: fly > 0.95 ? 0 : 1, transformOrigin: `${CONTENT[0]}px ${CONTENT[1]}px` };
}

const Caption = ({ text }: { text: string }) => (
  <div style={{ position: "absolute", left: 166, top: 800, fontFamily: SANS, fontSize: 30, letterSpacing: "0.08em", textTransform: "uppercase", color: GRAY }}>
    {text}
  </div>
);

const Card = ({ children, style }: { children?: React.ReactNode; style?: React.CSSProperties }) => (
  <div
    style={{
      position: "absolute",
      left: 120,
      top: 760,
      width: 840,
      height: 780,
      borderRadius: 36,
      backgroundColor: "white",
      boxShadow: "0 40px 100px rgba(0,0,0,0.08), 0 4px 16px rgba(0,0,0,0.04)",
      ...style,
    }}
  >
    {children}
  </div>
);

// 1. Ideia → pesquisa
const RESEARCH_PTS: Pt[] = [
  [210, 1420],
  [330, 1300],
  [440, 1350],
  [560, 1170],
  [690, 1230],
  [860, 990],
];
const Research = ({ start, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { draw, roughFade } = sceneClock(t, start);
  const clean: Pt[] = [
    [210, 1420],
    [330, 1350],
    [440, 1320],
    [560, 1210],
    [690, 1150],
    [860, 990],
  ];
  const line = smoothPath(clean);
  return (
    <>
      <Stage style={{ opacity: roughFade, filter: `blur(${(1 - roughFade) * 6}px)` }}>
        <DrawPath d={smoothPath(roughen(RESEARCH_PTS, "pesquisa", 26))} progress={draw} width={9} />
        <DrawPath d={smoothPath(roughen([[800, 1000], [865, 985], [850, 1050]], "seta", 10, 2))} progress={(draw - 0.85) / 0.15} width={9} />
      </Stage>
      <LaunchedDrop start={start} from={dot} to={[560, 1180]} size={dotSize * 0.8} />
      <Impact start={start} at={[560, 1180]} seed={0}>
        <Card />
        <Caption text="Pesquisa" />
        <Stage>
          {[0, 1, 2, 3].map((k) => (
            <line key={k} x1={200} x2={880} y1={1000 + k * 140} y2={1000 + k * 140} stroke="#EEEBE6" strokeWidth={2} />
          ))}
          <path d={`${line} L 860 1460 L 210 1460 Z`} fill={ORANGE} opacity={0.12} />
          <path d={line} fill="none" stroke={ORANGE} strokeWidth={9} strokeLinecap="round" />
          {clean.map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={13} fill="white" stroke={ORANGE} strokeWidth={7} />
          ))}
        </Stage>
      </Impact>
    </>
  );
};

// 2. Nome
const LETTERS = ["n", "u", "v", "i", "o"];
const Naming = ({ start, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { fps } = useVideoConfig();
  const { u, fly } = sceneClock(t, start);
  const settle = (i: number) =>
    u < S.impact ? 0 : spring({ frame: (u - S.impact - i * 0.04) * fps, fps, config: { damping: 13, stiffness: 140 } });
  const finalX = (i: number) => 300 + i * 112;
  return (
    <>
      {u >= S.impact && (
        <div style={{ position: "absolute", inset: 0, opacity: interpolate(u, [S.impact, S.impact + 0.2], [0, 1], clamp), ...flyToChip(fly, 1) }}>
          <Card />
          <Caption text="Nome" />
          <Stage>
            <DrawPath d="M 300 1290 H 780" progress={interpolate(u, [S.impact + 0.25, S.impact + 0.6], [0, 1], { ...clamp, easing: expoOut })} color={ORANGE} width={10} />
          </Stage>
        </div>
      )}
      {LETTERS.map((ch, i) => {
        const appear = interpolate(u, [i * 0.08, i * 0.08 + 0.25], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
        const sx = 220 + ((i * 197) % 560);
        const sy = 900 + ((i * 263) % 520);
        const rot = ((i * 47) % 70) - 35;
        const k = settle(i);
        const x = sx + (finalX(i) - sx) * k;
        const y = sy + (1080 - sy) * k;
        const flyStyle = flyToChip(fly, 1);
        return (
          <div key={ch} style={{ position: "absolute", inset: 0, ...flyStyle }}>
            <div
              style={{
                position: "absolute",
                left: x,
                top: y,
                fontFamily: SERIF,
                fontSize: 190,
                lineHeight: 1,
                color: INK,
                rotate: `${rot * (1 - k)}deg`,
                scale: appear * (1.25 - 0.25 * k),
                opacity: appear,
              }}
            >
              {ch}
            </div>
          </div>
        );
      })}
      <LaunchedDrop start={start} from={dot} to={[540, 1180]} size={dotSize * 0.8} />
      {u >= S.impact && u < S.fly[0] && (
        <div style={{ position: "absolute", left: 0, top: 1180, width: W, height: 0, opacity: interpolate(u, [S.impact + 0.3, S.fly[0]], [1, 0], clamp) }}>
          <Splash spec={{ at: start + S.impact, x: 540, y: -10, count: 12, seed: 401, speed: [900, 2200], angle: [20, 80], radius: [4, 11] }} t={t} />
        </div>
      )}
    </>
  );
};

// 3. Identidade
const Identity = ({ start, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u, draw, roughFade } = sceneClock(t, start);
  const blob: Pt[] = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return [540 + Math.cos(a) * 170, 1080 + Math.sin(a) * 160];
  });
  const pop = (i: number) => interpolate(u, [S.impact + 0.2 + i * 0.07, S.impact + 0.45 + i * 0.07], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.4)) });
  return (
    <>
      <Stage style={{ opacity: roughFade, filter: `blur(${(1 - roughFade) * 6}px)` }}>
        <DrawPath d={smoothPath(roughen(blob, "mancha", 40, 3))} progress={draw} width={10} />
        {[0, 1, 2, 3].map((i) => (
          <DrawPath
            key={i}
            d={smoothPath(roughen(Array.from({ length: 6 }, (_, k) => [330 + i * 140 + Math.cos((k / 5) * 6.28) * 40, 1390 + Math.sin((k / 5) * 6.28) * 40] as Pt), `cor${i}`, 14, 2))}
            progress={(draw - 0.4 - i * 0.12) / 0.3}
            width={7}
          />
        ))}
      </Stage>
      <LaunchedDrop start={start} from={dot} to={[540, 1080]} size={dotSize * 0.8} />
      <Impact start={start} at={[540, 1080]} seed={2}>
        <Card />
        <Caption text="Identidade" />
        <div
          style={{
            position: "absolute",
            left: 540 - 150,
            top: 1080 - 150,
            width: 300,
            height: 300,
            borderRadius: 150,
            backgroundColor: ORANGE,
            color: "white",
            fontFamily: SERIF,
            fontSize: 250,
            lineHeight: "270px",
            textAlign: "center",
          }}
        >
          n
        </div>
        {[ORANGE, INK, "#F3EDE4", GRAY].map((c, i) => (
          <div
            key={c}
            style={{
              position: "absolute",
              left: 330 + i * 140 - 45,
              top: 1390 - 45,
              width: 90,
              height: 90,
              borderRadius: 45,
              backgroundColor: c,
              boxShadow: c === "#F3EDE4" ? "inset 0 0 0 2px #E2DACD" : undefined,
              scale: pop(i),
            }}
          />
        ))}
      </Impact>
    </>
  );
};

// 4. Site
const Site = ({ start, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { draw, roughFade } = sceneClock(t, start);
  const box = (x: number, y: number, w: number, h: number): Pt[] => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ];
  const sketches = [box(250, 880, 580, 600), [[250, 960], [830, 960]] as Pt[], box(300, 1020, 420, 50), box(300, 1090, 340, 50), box(300, 1200, 200, 70), box(300, 1310, 480, 130)];
  return (
    <>
      <Stage style={{ opacity: roughFade, filter: `blur(${(1 - roughFade) * 6}px)` }}>
        {sketches.map((pts, i) => (
          <DrawPath key={i} d={smoothPath(roughen(pts, `site${i}`, 14, 3))} progress={(draw - i * 0.1) / 0.5} width={7} />
        ))}
      </Stage>
      <LaunchedDrop start={start} from={dot} to={[400, 1235]} size={dotSize * 0.8} />
      <Impact start={start} at={[400, 1235]} seed={3}>
        <Caption text="Site" />
        <div style={{ position: "absolute", left: 250, top: 880, width: 580, height: 600, borderRadius: 24, backgroundColor: "white", boxShadow: "0 20px 60px rgba(0,0,0,0.10)", overflow: "hidden" }}>
          <div style={{ height: 80, borderBottom: "2px solid #EEEBE6", display: "flex", alignItems: "center", padding: "0 34px", fontFamily: SERIF, fontSize: 38 }}>nuvio</div>
          <div style={{ padding: "40px 34px 0", fontFamily: SERIF, fontSize: 60, lineHeight: "66px", color: INK }}>
            Sua agenda se organiza sozinha<span style={{ color: ORANGE }}>.</span>
          </div>
          <div style={{ margin: "34px", width: 200, height: 70, borderRadius: 35, backgroundColor: ORANGE, color: "white", fontFamily: SANS, fontWeight: 600, fontSize: 26, display: "flex", alignItems: "center", justifyContent: "center" }}>
            Começar
          </div>
        </div>
      </Impact>
    </>
  );
};

/** Cartão de notificação. */
const Notice = ({ title, sub, y, p }: { title: string; sub: string; y: number; p: number }) => (
  <div
    style={{
      position: "absolute",
      left: 170,
      top: y,
      width: 740,
      height: 150,
      borderRadius: 30,
      backgroundColor: "white",
      boxShadow: "0 24px 70px rgba(0,0,0,0.10), 0 3px 10px rgba(0,0,0,0.05)",
      display: "flex",
      alignItems: "center",
      gap: 26,
      padding: "0 36px",
      boxSizing: "border-box",
      opacity: p,
      translate: `0px ${(1 - p) * 60}px`,
    }}
  >
    <div style={{ width: 66, height: 66, borderRadius: 33, backgroundColor: ORANGE, flexShrink: 0 }} />
    <div>
      <div style={{ fontFamily: SANS, fontSize: 34, fontWeight: 600, color: INK }}>{title}</div>
      <div style={{ fontFamily: SANS, fontSize: 26, color: GRAY, marginTop: 4 }}>{sub}</div>
    </div>
  </div>
);

// 5. Lançamento
const Launch = ({ start, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u, draw, roughFade } = sceneClock(t, start);
  const arrow: Pt[] = [
    [380, 1400],
    [700, 1000],
  ];
  const second = interpolate(u, [S.impact + 0.25, S.impact + 0.6], [0, 1], { ...clamp, easing: expoOut });
  const pulse = interpolate(u, [S.impact, S.impact + 0.7], [0, 1], clamp);
  return (
    <>
      <Stage style={{ opacity: roughFade, filter: `blur(${(1 - roughFade) * 6}px)` }}>
        <DrawPath d={smoothPath(roughen(arrow, "lanca", 24, 5))} progress={draw} width={10} />
        <DrawPath d={smoothPath(roughen([[580, 1000], [700, 1000], [700, 1120]], "ponta", 12, 3))} progress={(draw - 0.7) / 0.3} width={10} />
      </Stage>
      <LaunchedDrop start={start} from={dot} to={[600, 1130]} size={dotSize * 0.8} />
      <Impact start={start} at={[600, 1130]} seed={4}>
        <Card />
        <Caption text="Lançamento" />
        <Stage>
          <circle cx={CX} cy={1150} r={120 + 260 * pulse} fill="none" stroke={ORANGE} strokeWidth={4} opacity={(1 - pulse) * 0.6} />
        </Stage>
        <Notice title="Seu site está no ar" sub="nuvio-x7k2p.adremai.com" y={980} p={1} />
        <Notice title="Novo cadastro" sub="nuvio · agora" y={1170} p={second} />
      </Impact>
    </>
  );
};

const SCENES = [Research, Naming, Identity, Site, Launch];

/** Fileira das entregas já feitas; no fim, elas voam para dentro da dupla. */
const Chips = ({ dot }: { dot: Pt }) => {
  const t = useSeconds();
  const icons = [
    <svg key="r" width={64} height={64} viewBox="0 0 64 64">
      <path d="M 6 52 L 22 36 L 34 42 L 58 14" fill="none" stroke={ORANGE} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>,
    <span key="n" style={{ fontFamily: SERIF, fontSize: 64, lineHeight: 1, color: INK }}>n</span>,
    <div key="i" style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: ORANGE }} />,
    <div key="s" style={{ width: 60, height: 70, borderRadius: 8, border: `4px solid ${INK}`, boxSizing: "border-box", position: "relative" }}>
      <div style={{ position: "absolute", left: 8, bottom: 9, width: 28, height: 12, borderRadius: 6, backgroundColor: ORANGE }} />
    </div>,
    <svg key="l" width={64} height={64} viewBox="0 0 64 64">
      <path d="M 14 34 L 27 47 L 52 18" fill="none" stroke={ORANGE} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round" />
    </svg>,
  ];
  return (
    <>
      {icons.map((icon, i) => {
        const landAt = T.scenes + i * T.sceneLength + S.fly[1] - 0.05;
        const p = interpolate(t, [landAt, landAt + 0.35], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.2)) });
        if (p <= 0) return null;
        const g0 = T.gather[0] + i * 0.05;
        const g = interpolate(t, [g0, g0 + 0.3], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
        const x = chipX(i) + (dot[0] - chipX(i)) * g;
        const y = CHIP_Y + (dot[1] - CHIP_Y) * g;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - 70,
              top: y - 70,
              width: 140,
              height: 140,
              borderRadius: 34,
              backgroundColor: "white",
              boxShadow: "0 18px 50px rgba(0,0,0,0.10), 0 2px 8px rgba(0,0,0,0.05)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              scale: p * (1 - g),
              opacity: g > 0.95 ? 0 : 1,
            }}
          >
            {icon}
          </div>
        );
      })}
    </>
  );
};

/** Pulso no ponto da dupla cada vez que ela recebe uma entrega. */
const DotPulse = ({ dot, size }: { dot: Pt; size: number }) => {
  const t = useSeconds();
  const hits = [0, 1, 2, 3, 4].map((i) => T.gather[0] + i * 0.05 + 0.3);
  const last = hits.filter((h) => t >= h).pop();
  if (last === undefined || t > T.toCenter[0]) return null;
  const p = interpolate(t, [last, last + 0.4], [0, 1], clamp);
  if (p >= 1) return null;
  return (
    <Stage>
      <circle cx={dot[0]} cy={dot[1]} r={size * (0.6 + 1.6 * p)} fill="none" stroke={ORANGE} strokeWidth={6 * (1 - p)} opacity={1 - p} />
    </Stage>
  );
};

const Middle = ({ layout }: { layout: Layout }) => {
  const { fps } = useVideoConfig();
  const t = useSeconds();
  const { scale, shiftY } = usePairTransform(layout);
  const top = pairGeometry(layout, PAIR_SCALE, PAIR_TOP_Y - (H / 2 + (pairGeometry(layout, 1, 0).center[1] - H / 2) * PAIR_SCALE));
  // Leve deriva de câmera em 3D durante as etapas.
  const drift = interpolate(t, [T.scenes, T.gather[1]], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <AbsoluteFill style={{ scale, translate: `0px ${shiftY}px` }}>
        <Freeze frame={Math.round(T.pairFreeze * fps)}>
          <LogoIntro tagline={TAGLINE} paint silent />
        </Freeze>
      </AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2400 }}>
        <AbsoluteFill style={{ transform: `rotateX(${Math.sin(drift * Math.PI * 2) * 3}deg) rotateY(${Math.sin(drift * Math.PI * 3) * 4}deg)` }}>
          {SCENES.map((Scene, i) => {
            const start = T.scenes + i * T.sceneLength;
            return (
              <Sequence key={i} from={0} layout="none" name={`Etapa ${i + 1}`}>
                {t >= start && t < start + T.sceneLength + 0.05 && <Scene start={start} index={i} dot={top.dot} dotSize={top.dotSize} />}
              </Sequence>
            );
          })}
        </AbsoluteFill>
      </AbsoluteFill>
      <Chips dot={top.dot} />
      <DotPulse dot={top.dot} size={top.dotSize} />
    </AbsoluteFill>
  );
};

export const ReelC2 = () => {
  const { fps, width, height } = useVideoConfig();
  const layout = useBrandLayout();
  const middleStart = Math.round(introLength * fps);
  const outroStart = Math.round(T.toCenter[1] * fps);
  if (!layout) return <AbsoluteFill style={{ backgroundColor: PAPER }} />;
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <Sequence durationInFrames={middleStart} name="Abertura: a dupla se forma">
        <Sequence from={-Math.round(T.introFrom * fps)}>
          <LogoIntro tagline={TAGLINE} paint />
        </Sequence>
      </Sequence>
      <Sequence from={middleStart} durationInFrames={outroStart - middleStart} name="Etapas">
        <Sequence from={-middleStart} layout="none">
          <HtmlInCanvasMotionBlur width={width} height={height} samples={8} shutterAngle={200}>
            <Middle layout={layout} />
          </HtmlInCanvasMotionBlur>
        </Sequence>
      </Sequence>
      <Sequence from={outroStart} name="Fechamento: adremai.">
        <Sequence from={-Math.round(T.pairFreeze * fps)}>
          <LogoIntro tagline={TAGLINE} paint />
        </Sequence>
      </Sequence>
      <Grain />

      <Sfx at={T.toTop[0]} src="whoosh.wav" volume={0.5} />
      {SCENES.map((_, i) => {
        const s0 = T.scenes + i * T.sceneLength;
        return (
          <Sequence key={i} layout="none" name={`Sons da etapa ${i + 1}`}>
            <Sfx at={s0} src="scribble.wav" volume={0.7} />
            <Sfx at={s0 + S.launch} src="whoosh.wav" volume={0.3} />
            <Sfx at={s0 + S.impact} src="splat-small.wav" volume={0.9} />
            <Sfx at={s0 + S.impact} src="pop-low.wav" volume={0.6} />
            <Sfx at={s0 + S.fly[0]} src="whoosh.wav" volume={0.25} />
            <Sfx at={s0 + S.fly[1]} src="pop.wav" volume={0.4} />
          </Sequence>
        );
      })}
      <Sfx at={T.scenes + 4 * T.sceneLength + S.impact + 0.05} src="ding.wav" volume={0.7} />
      <Sfx at={T.gather[0]} src="whoosh-long.wav" volume={0.5} />
      <Sfx at={T.gather[1]} src="boom.wav" volume={0.7} />
      <Sfx at={T.toCenter[0]} src="whoosh.wav" volume={0.45} />
    </AbsoluteFill>
  );
};

export const REEL_C2_SECONDS = T.end;
