// Reel C3 — "Tudo que seu cofundador faz": a mesma startup fictícia ("nuvio") do começo ao fim.
// Você traz a ideia (preto); o Adremai (laranja) escreve o negócio, cria a marca, coloca o site no ar,
// gerencia anúncios na Meta, posta no X e responde/prospecta por e-mail. As entregas se recolhem
// na dupla e ela vira "adremai.".
// Ritmo: transições rápidas, informação-chave parada ~1 s, legenda sempre no mesmo lugar.
import { HtmlInCanvasMotionBlur } from "@remotion/motion-blur";
import { AbsoluteFill, Easing, Freeze, interpolate, Sequence, useVideoConfig } from "remotion";
import { LogoIntro, useBrandLayout, type Layout } from "../LogoIntro";
import { Splash } from "../Paint";
import { clamp, expoOut, GRAY, Grain, INK, ORANGE, PAPER, type Pt, SANS, SERIF, Sfx, smooth, useSeconds } from "./kit";
import { PAIR_SCALE, PAIR_TOP_Y, pairGeometry } from "./ReelC2";

const W = 1080;
const H = 1920;
const CX = W / 2;
const LINE = "#EEEBE6";

// ---------- Linha do tempo ----------

const SCENES = [
  { key: "ideia", label: "Ideia", caption: "Você traz a ideia", length: 2.6 },
  { key: "negocio", label: "Negócio", caption: "Ele escreve o negócio", length: 3.6 },
  { key: "marca", label: "Marca", caption: "Cria a marca", length: 2.3 },
  { key: "site", label: "Site", caption: "Coloca o site no ar", length: 3.0 },
  { key: "ads", label: "Anúncios", caption: "Gerencia seus anúncios", length: 3.2 },
  { key: "x", label: "Posts", caption: "Posta por você", length: 2.8 },
  { key: "email", label: "E-mails", caption: "Responde e prospecta", length: 3.6 },
] as const;

const T = (() => {
  const introFrom = 0.5;
  const pairFreeze = 2.95;
  const scenes = 3.1;
  const starts: number[] = [];
  let at = scenes;
  for (const s of SCENES) {
    starts.push(at);
    at += s.length;
  }
  const gather = [at + 0.05, at + 0.45] as const;
  const toCenter = [at + 0.35, at + 1.05] as const;
  return {
    introFrom,
    pairFreeze,
    toTop: [2.45, 3.05] as const,
    starts,
    gather,
    toCenter,
    // Fechamento aprovado do 2,95 s ao fim da abertura da palavra + respiro.
    end: toCenter[1] + (5.35 - pairFreeze) + 1.6,
  };
})();

/** Fases de cada cena, relativas ao seu início. */
const PHASE = { launch: [0, 0.32] as const, enter: [0.28, 0.7] as const, exit: 0.38 };

const CONTENT: Pt = [CX, 1080];
const ICON_Y = 590;
const iconX = (i: number) => CX + (i - 3) * 118;

// ---------- Utilidades ----------

function sceneClock(t: number, i: number) {
  const start = T.starts[i];
  const end = start + SCENES[i].length;
  const u = t - start;
  return {
    u,
    start,
    active: t >= start && t < end + 0.05,
    enter: interpolate(u, [...PHASE.enter], [0, 1], { ...clamp, easing: expoOut }),
    exit: interpolate(t, [end - PHASE.exit, end], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }),
  };
}

/** Textos digitados: imagem e som de teclas usam a mesma especificação (cena, início, letras por segundo). */
type Typing = { scene: number; text: string; at: number; cps: number };
const TYPING = {
  ask: { scene: 0, text: "quero algo pra clínicas não perderem pacientes", at: 0.1, cps: 48 },
  reply: { scene: 0, text: "Deixa comigo.", at: 1.55, cps: 30 },
  name: { scene: 1, text: "nuvio", at: 0.5, cps: 11 },
  sub: { scene: 1, text: "Agenda inteligente para clínicas", at: 1.3, cps: 70 },
  post: { scene: 5, text: "Sua clínica perde pacientes por falta? A nuvio confirma cada consulta sozinha.", at: 0.45, cps: 70 },
  email: { scene: 6, text: "Olá! O plano custa R$ 89 por mês, com 14 dias grátis.", at: 0.7, cps: 75 },
} satisfies Record<string, Typing>;
const BUSINESS_ROW_AT = (r: number) => 1.7 + r * 0.15;

function typedSpec(spec: Typing, u: number) {
  return typed(spec.text, u, spec.at, spec.cps);
}

/** Texto que se digita: n caracteres por segundo, a partir de `at` (segundos da cena). */
function typed(text: string, u: number, at: number, cps = 38) {
  const n = Math.max(0, Math.floor((u - at) * cps));
  return { shown: text.slice(0, n), done: n >= text.length, typing: n > 0 && n < text.length };
}

function formatNumber(n: number) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

const Cursor = ({ on = true }: { on?: boolean }) => {
  const t = useSeconds();
  return (
    <span
      style={{
        display: "inline-block",
        width: "0.08em",
        height: "1em",
        marginLeft: "0.04em",
        verticalAlign: "-0.12em",
        backgroundColor: ORANGE,
        opacity: on ? (Math.floor(t * 3) % 2 === 0 ? 1 : 0.25) : 0,
      }}
    />
  );
};

const shadow = "0 30px 90px rgba(0,0,0,0.09), 0 4px 14px rgba(0,0,0,0.05)";

const Panel = ({ x, y, w, h, children, style }: { x: number; y: number; w: number; h: number; children?: React.ReactNode; style?: React.CSSProperties }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 32, backgroundColor: "white", boxShadow: shadow, overflow: "hidden", ...style }}>
    {children}
  </div>
);

const Pop = ({ u, at, children, style }: { u: number; at: number; children: React.ReactNode; style?: React.CSSProperties }) => {
  const p = interpolate(u, [at, at + 0.35], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.2)) });
  return <div style={{ scale: p, opacity: Math.min(1, p * 2), ...style }}>{children}</div>;
};

const Rise = ({ u, at, children, style }: { u: number; at: number; children: React.ReactNode; style?: React.CSSProperties }) => {
  const p = interpolate(u, [at, at + 0.45], [0, 1], { ...clamp, easing: expoOut });
  return <div style={{ opacity: p, translate: `0px ${(1 - p) * 40}px`, filter: `blur(${(1 - p) * 6}px)`, ...style }}>{children}</div>;
};

const Check = ({ size = 34, color = "white" }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 34 34">
    <path d="M 7 18 L 14 25 L 27 10" fill="none" stroke={color} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const NuvioMark = ({ size }: { size: number }) => (
  <div
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: ORANGE,
      color: "white",
      fontFamily: SERIF,
      fontSize: size * 0.84,
      lineHeight: `${size * 0.9}px`,
      textAlign: "center",
      flexShrink: 0,
    }}
  >
    n
  </div>
);

const XLogo = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path
      fill={INK}
      d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
    />
  </svg>
);

const MetaLogo = ({ size }: { size: number }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.25 }}>
    <svg width={size * 1.6} height={size} viewBox="0 0 48 30">
      <defs>
        <linearGradient id="meta" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#0064E0" />
          <stop offset="1" stopColor="#0082FB" />
        </linearGradient>
      </defs>
      <path
        d="M 6 21 C 6 9, 13 5, 19 12 C 23 17, 26 23, 31 23 C 37 23, 42 19, 42 14 C 42 9, 38 6, 34 6 C 28 6, 24 13, 20 19 C 17 24, 14 26, 11 26 C 8 26, 6 24, 6 21 Z"
        fill="none"
        stroke="url(#meta)"
        strokeWidth={4.5}
        strokeLinejoin="round"
      />
    </svg>
    <span style={{ fontFamily: SANS, fontWeight: 600, fontSize: size * 0.72, color: "#1C2B33" }}>Meta</span>
  </div>
);

// ---------- Guia laranja: a gota viaja até onde o trabalho vai acontecer ----------

const GuideDrop = ({ i, from, to, size }: { i: number; from: Pt; to: Pt; size: number }) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  if (u < PHASE.launch[0] || u > PHASE.launch[1]) return null;
  const p = interpolate(u, [...PHASE.launch], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
  const apex = Math.min(from[1], to[1]) - 160;
  const x = from[0] + (to[0] - from[0]) * p;
  const y = from[1] + (to[1] - from[1]) * p - 4 * (Math.min(from[1], to[1]) - apex) * p * (1 - p);
  const s = size * (0.6 + 0.6 * p);
  return <div style={{ position: "absolute", left: x - s / 2, top: y - s / 2, width: s, height: s, borderRadius: "50%", backgroundColor: ORANGE }} />;
};

/** Respingo curto no ponto onde a gota chega. */
const Landing = ({ i, at }: { i: number; at: Pt }) => {
  const t = useSeconds();
  const { u, start } = sceneClock(t, i);
  if (u < PHASE.launch[1] || u > PHASE.launch[1] + 0.7) return null;
  return (
    <div style={{ position: "absolute", left: 0, top: at[1], width: W, height: 0, opacity: interpolate(u, [PHASE.launch[1] + 0.35, PHASE.launch[1] + 0.7], [1, 0], clamp) }}>
      <Splash spec={{ at: start + PHASE.launch[1], x: at[0], y: -6, count: 9, seed: 500 + i, speed: [700, 1700], angle: [25, 80], radius: [3, 9] }} t={t} />
    </div>
  );
};

/** Moldura de cena: entra crescendo de onde a gota pousou e sai encolhendo para o ícone no topo. */
const SceneFrame = ({ i, origin, children }: { i: number; origin: Pt; children: React.ReactNode }) => {
  const t = useSeconds();
  const { enter, exit } = sceneClock(t, i);
  const dx = (iconX(i) - CONTENT[0]) * exit;
  const dy = (ICON_Y - CONTENT[1]) * exit;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        transformOrigin: `${origin[0]}px ${origin[1]}px`,
        scale: 0.6 + 0.4 * enter,
        opacity: enter,
        filter: `blur(${(1 - enter) * 10}px)`,
      }}
    >
      <div style={{ position: "absolute", inset: 0, transformOrigin: `${CONTENT[0]}px ${CONTENT[1]}px`, translate: `${dx}px ${dy}px`, scale: 1 - 0.9 * exit, opacity: exit > 0.95 ? 0 : 1 }}>
        {children}
      </div>
    </div>
  );
};

// ---------- Cenas ----------

type SceneProps = { i: number; dot: Pt; dotSize: number; aPos: Pt };

// 1. Ideia: você escreve (preto), ele responde (laranja).
const Idea = ({ i, dot, dotSize, aPos }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const ask = typedSpec(TYPING.ask, u);
  const bubbleIn = interpolate(u, [0, 0.3], [0, 1], { ...clamp, easing: expoOut });
  const replyAt = 1.35;
  const reply = interpolate(u, [replyAt, replyAt + 0.45], [0, 1], { ...clamp, easing: Easing.out(Easing.back(1.6)) });
  const replyText = typedSpec(TYPING.reply, u);
  return (
    <SceneFrame i={i} origin={aPos}>
      <div
        style={{
          position: "absolute",
          left: 110,
          top: 820,
          maxWidth: 760,
          padding: "34px 40px",
          borderRadius: "40px 40px 40px 10px",
          backgroundColor: INK,
          color: "white",
          fontFamily: SANS,
          fontSize: 46,
          lineHeight: "60px",
          opacity: bubbleIn,
          translate: `0px ${(1 - bubbleIn) * 40}px`,
          transformOrigin: "0% 100%",
          scale: 0.9 + 0.1 * bubbleIn,
        }}
      >
        {ask.shown}
        {!ask.done && <span style={{ opacity: 0.5 }}>|</span>}
      </div>
      <div
        style={{
          position: "absolute",
          right: 110,
          top: 1180,
          padding: "30px 42px",
          borderRadius: "40px 40px 10px 40px",
          backgroundColor: ORANGE,
          color: "white",
          fontFamily: SANS,
          fontWeight: 600,
          fontSize: 50,
          transformOrigin: "100% 100%",
          scale: reply,
          opacity: Math.min(1, reply * 2),
        }}
      >
        {replyText.shown || " "}
      </div>
      <GuideDrop i={i} from={dot} to={[860, 1240]} size={dotSize} />
    </SceneFrame>
  );
};

// 2. O negócio: um documento que se escreve.
const BUSINESS_ROWS = [
  ["Público", "clínicas pequenas"],
  ["Problema", "faltas e remarcações"],
  ["Oferta", "agenda que confirma sozinha"],
  ["Preço", "R$ 89 por mês"],
];
const Business = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const name = typedSpec(TYPING.name, u);
  const sub = typedSpec(TYPING.sub, u);
  return (
    <SceneFrame i={i} origin={[170, 820]}>
      <Panel x={110} y={720} w={860} h={760}>
        <div style={{ padding: "56px 60px" }}>
          <div style={{ fontFamily: SANS, fontSize: 24, letterSpacing: "0.12em", color: GRAY }}>PLANO DE NEGÓCIO</div>
          <div style={{ fontFamily: SERIF, fontSize: 150, lineHeight: "170px", color: INK, marginTop: 6 }}>
            {name.shown}
            {(name.typing || (u > 0.3 && !name.done)) && <Cursor />}
            {name.done && <span style={{ color: ORANGE }}>.</span>}
          </div>
          <div style={{ fontFamily: SANS, fontSize: 36, color: GRAY, height: 50 }}>
            {sub.shown}
            {sub.typing && <Cursor />}
          </div>
          <div style={{ marginTop: 34, borderTop: `2px solid ${LINE}` }}>
            {BUSINESS_ROWS.map(([k, v], r) => {
              const at = BUSINESS_ROW_AT(r);
              const val = typed(v, u, at + 0.06, 90);
              return (
                <Rise key={k} u={u} at={at} style={{ display: "flex", justifyContent: "space-between", padding: "22px 0", borderBottom: `2px solid ${LINE}` }}>
                  <span style={{ fontFamily: SANS, fontSize: 32, fontWeight: 600, color: INK }}>{k}</span>
                  <span style={{ fontFamily: SANS, fontSize: 32, color: INK }}>{val.shown}</span>
                </Rise>
              );
            })}
          </div>
        </div>
      </Panel>
      <GuideDrop i={i} from={dot} to={[180, 900]} size={dotSize} />
    </SceneFrame>
  );
};

// 3. Marca
const Brand = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const ring = interpolate(u, [0.32, 0.9], [0, 1], clamp);
  return (
    <SceneFrame i={i} origin={[CX, 1000]}>
      <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
        <circle cx={CX} cy={980} r={160 + 340 * ring} fill="none" stroke={ORANGE} strokeWidth={10 * (1 - ring)} opacity={1 - ring} />
      </svg>
      <Pop u={u} at={0.32} style={{ position: "absolute", left: CX - 160, top: 820 }}>
        <NuvioMark size={320} />
      </Pop>
      <Rise u={u} at={0.6} style={{ position: "absolute", left: 0, right: 0, top: 1170, textAlign: "center", fontFamily: SERIF, fontSize: 110, color: INK }}>
        nuvio<span style={{ color: ORANGE }}>.</span>
      </Rise>
      <div style={{ position: "absolute", left: 0, right: 0, top: 1350, display: "flex", justifyContent: "center", gap: 30 }}>
        {[ORANGE, INK, "#F3EDE4", GRAY, "#2E6B5E"].map((c, k) => (
          <Pop key={c} u={u} at={0.85 + k * 0.08}>
            <div style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: c, boxShadow: c === "#F3EDE4" ? "inset 0 0 0 2px #E2DACD" : undefined }} />
          </Pop>
        ))}
      </div>
      <Landing i={i} at={[CX, 980]} />
      <GuideDrop i={i} from={dot} to={[CX, 980]} size={dotSize} />
    </SceneFrame>
  );
};

// 4. Site
const Site = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const tilt = interpolate(u, [0.3, 2.6], [1, 0], { ...clamp, easing: smooth });
  const live = interpolate(u, [1.7, 2.1], [0, 1], { ...clamp, easing: Easing.out(Easing.back(1.8)) });
  return (
    <SceneFrame i={i} origin={[CX, 1000]}>
      <div style={{ position: "absolute", inset: 0, perspective: 2200 }}>
        <div style={{ position: "absolute", inset: 0, transform: `rotateX(${14 * tilt}deg) rotateY(${-16 * tilt}deg)` }}>
          <Panel x={150} y={700} w={780} h={700}>
            <div style={{ height: 90, borderBottom: `2px solid ${LINE}`, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 40px" }}>
              <span style={{ fontFamily: SERIF, fontSize: 44 }}>nuvio</span>
              <span style={{ fontFamily: SANS, fontSize: 24, color: GRAY }}>Produto · Preços</span>
            </div>
            <div style={{ padding: "50px 40px 0" }}>
              {["Sua agenda se", "organiza sozinha"].map((line, k) => (
                <Rise key={line} u={u} at={0.45 + k * 0.1}>
                  <div style={{ fontFamily: SERIF, fontSize: 78, lineHeight: "88px", color: INK }}>
                    {line}
                    {k === 1 && <span style={{ color: ORANGE }}>.</span>}
                  </div>
                </Rise>
              ))}
              <Rise u={u} at={0.75}>
                <div style={{ fontFamily: SANS, fontSize: 30, color: GRAY, marginTop: 18 }}>Agendamentos para clínicas, sem planilha.</div>
              </Rise>
              <Pop u={u} at={0.95} style={{ transformOrigin: "0% 50%", marginTop: 40 }}>
                <div style={{ width: 250, height: 84, borderRadius: 42, backgroundColor: ORANGE, color: "white", fontFamily: SANS, fontWeight: 600, fontSize: 30, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  Começar
                </div>
              </Pop>
              <div style={{ display: "flex", gap: 16, marginTop: 44 }}>
                {[0, 1, 2].map((k) => (
                  <Rise key={k} u={u} at={1.1 + k * 0.08} style={{ flex: 1, height: 120, borderRadius: 18, backgroundColor: "#F6F2EC" }}>
                    <span />
                  </Rise>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          left: CX - 330,
          top: 1330,
          width: 660,
          height: 110,
          borderRadius: 55,
          backgroundColor: INK,
          color: "white",
          display: "flex",
          alignItems: "center",
          gap: 18,
          padding: "0 34px",
          boxSizing: "border-box",
          scale: live,
          opacity: Math.min(1, live * 2),
        }}
      >
        <div style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: ORANGE, boxShadow: `0 0 0 ${8 * ((t * 1.5) % 1)}px rgba(217,119,87,${0.5 * (1 - ((t * 1.5) % 1))})` }} />
        <span style={{ fontFamily: SANS, fontSize: 28, fontWeight: 600 }}>No ar</span>
        <span style={{ fontFamily: SANS, fontSize: 28, opacity: 0.7 }}>nuvio-x7k2p.adremai.com</span>
      </div>
      <Landing i={i} at={[CX, 1000]} />
      <GuideDrop i={i} from={dot} to={[CX, 1000]} size={dotSize} />
    </SceneFrame>
  );
};

// 5. Anúncios na Meta
const Ads = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const budget = interpolate(u, [0.9, 1.5], [0, 1], { ...clamp, easing: smooth });
  const approved = interpolate(u, [1.6, 1.95], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
  const grow = interpolate(u, [1.9, 2.9], [0, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  const metrics: [string, number][] = [
    ["Alcance", 12480],
    ["Cliques", 846],
    ["Agendamentos", 37],
  ];
  return (
    <SceneFrame i={i} origin={[CX, 900]}>
      <Rise u={u} at={0.3} style={{ position: "absolute", left: 110, top: 700 }}>
        <MetaLogo size={54} />
      </Rise>
      {/* Criativo */}
      <Panel x={110} y={800} w={430} h={620} style={{ rotate: `${-3 * (1 - interpolate(u, [0.35, 0.9], [0, 1], clamp))}deg` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "22px 24px" }}>
          <NuvioMark size={50} />
          <div>
            <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 600 }}>nuvio</div>
            <div style={{ fontFamily: SANS, fontSize: 18, color: GRAY }}>Patrocinado</div>
          </div>
        </div>
        <div style={{ height: 350, background: `linear-gradient(160deg, #F2A488, ${ORANGE} 60%, #B95C3F)`, display: "flex", alignItems: "flex-end", padding: 28, boxSizing: "border-box" }}>
          <Rise u={u} at={0.55}>
            <div style={{ fontFamily: SERIF, fontSize: 50, lineHeight: "56px", color: "white" }}>Nenhuma consulta esquecida.</div>
          </Rise>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "22px 24px" }}>
          <span style={{ fontFamily: SANS, fontSize: 19, color: GRAY, whiteSpace: "nowrap" }}>nuvio-x7k2p.adremai.com</span>
          <span style={{ fontFamily: SANS, fontSize: 20, fontWeight: 600, padding: "10px 14px", borderRadius: 10, backgroundColor: "#F0F0F0", whiteSpace: "nowrap" }}>Saiba mais</span>
        </div>
      </Panel>
      {/* Painel de campanha */}
      <Panel x={570} y={800} w={400} h={620}>
        <div style={{ padding: "30px 30px" }}>
          <div style={{ fontFamily: SANS, fontSize: 22, letterSpacing: "0.1em", color: GRAY }}>ORÇAMENTO DIÁRIO</div>
          <div style={{ fontFamily: SERIF, fontSize: 64, color: INK, marginTop: 6 }}>R$ {Math.round(50 * budget)}</div>
          <div style={{ position: "relative", height: 10, borderRadius: 5, backgroundColor: LINE, marginTop: 14 }}>
            <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${budget * 62}%`, borderRadius: 5, backgroundColor: ORANGE }} />
            <div style={{ position: "absolute", left: `calc(${budget * 62}% - 16px)`, top: -11, width: 32, height: 32, borderRadius: 16, backgroundColor: ORANGE, boxShadow: "0 4px 10px rgba(0,0,0,0.15)" }} />
          </div>
          <div style={{ fontFamily: SANS, fontSize: 20, color: GRAY, marginTop: 12 }}>Teto aprovado: R$ 50/dia</div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              marginTop: 24,
              padding: "14px 18px",
              borderRadius: 16,
              backgroundColor: INK,
              color: "white",
              fontFamily: SANS,
              fontSize: 22,
              fontWeight: 600,
              scale: approved,
              transformOrigin: "0% 50%",
              opacity: Math.min(1, approved * 2),
            }}
          >
            <Check size={26} /> Aprovado por você
          </div>
          <div style={{ marginTop: 26 }}>
            {metrics.map(([k, v]) => (
              <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", borderBottom: `2px solid ${LINE}`, fontFamily: SANS, fontSize: 24 }}>
                <span style={{ color: GRAY }}>{k}</span>
                <span style={{ fontWeight: 600, color: INK }}>{formatNumber(v * grow)}</span>
              </div>
            ))}
          </div>
        </div>
      </Panel>
      <GuideDrop i={i} from={dot} to={[640, 1000]} size={dotSize} />
    </SceneFrame>
  );
};

// 6. Posts no X
const Posts = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const text = typedSpec(TYPING.post, u);
  const press = interpolate(u, [1.65, 1.75, 1.9], [1, 0.9, 1], clamp);
  const posted = interpolate(u, [1.8, 2.15], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
  const likes = interpolate(u, [1.9, 2.8], [0, 1], { ...clamp, easing: Easing.out(Easing.quad) });
  return (
    <SceneFrame i={i} origin={[CX, 900]}>
      <Panel x={110} y={760} w={860} h={560}>
        <div style={{ padding: "40px 44px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <NuvioMark size={78} />
              <div>
                <div style={{ fontFamily: SANS, fontSize: 32, fontWeight: 700, color: INK }}>nuvio</div>
                <div style={{ fontFamily: SANS, fontSize: 26, color: GRAY }}>@nuvio</div>
              </div>
            </div>
            <XLogo size={50} />
          </div>
          <div style={{ fontFamily: SANS, fontSize: 40, lineHeight: "54px", color: INK, marginTop: 30, minHeight: 170 }}>
            {text.shown}
            {!text.done && u > 0.4 && <Cursor />}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 30 }}>
            <div style={{ display: "flex", gap: 40, fontFamily: SANS, fontSize: 28, color: GRAY, opacity: posted }}>
              <span>♡ {formatNumber(128 * likes)}</span>
              <span>⇄ {formatNumber(24 * likes)}</span>
            </div>
            <div
              style={{
                padding: "16px 34px",
                borderRadius: 40,
                backgroundColor: posted > 0.5 ? INK : ORANGE,
                color: "white",
                fontFamily: SANS,
                fontSize: 28,
                fontWeight: 700,
                scale: press,
                display: "flex",
                alignItems: "center",
                gap: 10,
              }}
            >
              {posted > 0.5 ? (
                <>
                  <Check size={24} /> Publicado
                </>
              ) : (
                "Postar"
              )}
            </div>
          </div>
        </div>
      </Panel>
      <GuideDrop i={i} from={dot} to={[810, 1240]} size={dotSize} />
    </SceneFrame>
  );
};

// 7. E-mails: responde e prospecta
const LEADS = ["Clínica Sorriso", "Odonto Prime", "Clínica Bem-Estar"];
const Email = ({ i, dot, dotSize }: SceneProps) => {
  const t = useSeconds();
  const { u } = sceneClock(t, i);
  const reply = typedSpec(TYPING.email, u);
  const sent = interpolate(u, [1.55, 1.85], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
  const inboxOut = interpolate(u, [1.9, 2.2], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  return (
    <SceneFrame i={i} origin={[CX, 900]}>
      {/* Resposta */}
      <div style={{ position: "absolute", inset: 0, opacity: 1 - inboxOut, translate: `0px ${-80 * inboxOut}px`, filter: `blur(${inboxOut * 8}px)` }}>
        <Panel x={110} y={720} w={860} h={640}>
          <div style={{ padding: "38px 44px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: ORANGE }} />
              <span style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, color: INK }}>Clínica Vida</span>
              <span style={{ fontFamily: SANS, fontSize: 26, color: GRAY, marginLeft: "auto" }}>agora</span>
            </div>
            <div style={{ fontFamily: SANS, fontSize: 30, color: INK, marginTop: 10 }}>Dúvida sobre preços</div>
            <div style={{ fontFamily: SANS, fontSize: 26, color: GRAY, marginTop: 6 }}>Quanto custa para uma clínica com 3 salas?</div>
            <div style={{ height: 2, backgroundColor: LINE, margin: "30px 0" }} />
            <div style={{ fontFamily: SANS, fontSize: 24, color: GRAY }}>Resposta</div>
            <div style={{ fontFamily: SANS, fontSize: 36, lineHeight: "50px", color: INK, marginTop: 10, minHeight: 110 }}>
              {reply.shown}
              {!reply.done && u > 0.6 && <Cursor />}
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                marginTop: 26,
                padding: "14px 30px",
                borderRadius: 40,
                backgroundColor: sent > 0.5 ? INK : ORANGE,
                color: "white",
                fontFamily: SANS,
                fontSize: 28,
                fontWeight: 700,
              }}
            >
              {sent > 0.5 ? (
                <>
                  <Check size={24} /> Enviado
                </>
              ) : (
                "Enviar"
              )}
            </div>
          </div>
        </Panel>
      </div>
      {/* Prospecção: três e-mails saem em leque */}
      {LEADS.map((lead, k) => {
        const at = 2.15 + k * 0.14;
        const p = interpolate(u, [at, at + 0.5], [0, 1], { ...clamp, easing: expoOut });
        const ok = interpolate(u, [at + 0.45, at + 0.7], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2)) });
        return (
          <div
            key={lead}
            style={{
              position: "absolute",
              left: 110,
              top: 790 + k * 200,
              width: 860,
              height: 170,
              borderRadius: 30,
              backgroundColor: "white",
              boxShadow: shadow,
              display: "flex",
              alignItems: "center",
              gap: 24,
              padding: "0 40px",
              boxSizing: "border-box",
              opacity: p,
              translate: `${(1 - p) * -260}px ${(1 - p) * 60}px`,
              rotate: `${(1 - p) * -6}deg`,
            }}
          >
            <svg width={64} height={48} viewBox="0 0 64 48">
              <rect x={2} y={2} width={60} height={44} rx={8} fill="none" stroke={INK} strokeWidth={4} />
              <path d="M 4 6 L 32 28 L 60 6" fill="none" stroke={ORANGE} strokeWidth={4} strokeLinejoin="round" />
            </svg>
            <div>
              <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, color: INK }}>{lead}</div>
              <div style={{ fontFamily: SANS, fontSize: 24, color: GRAY }}>Menos faltas na sua agenda</div>
            </div>
            <div style={{ marginLeft: "auto", width: 56, height: 56, borderRadius: 28, backgroundColor: INK, display: "flex", alignItems: "center", justifyContent: "center", scale: ok }}>
              <Check size={30} />
            </div>
          </div>
        );
      })}
      <GuideDrop i={i} from={dot} to={[260, 1270]} size={dotSize} />
    </SceneFrame>
  );
};

const SCENE_COMPONENTS = [Idea, Business, Brand, Site, Ads, Posts, Email];

// ---------- Legenda fixa ----------

/** Texto em onda: cada letra entra e sai com desfoque, da esquerda para a direita, sem máscara cortando. */
export const Wave = ({ text, u, inAt, outAt, stagger }: { text: string; u: number; inAt: number; outAt: number; stagger: number }) => (
  <>
    {[...text].map((ch, k) => {
      const pin = interpolate(u, [inAt + k * stagger, inAt + k * stagger + 0.5], [0, 1], { ...clamp, easing: expoOut });
      const pout = interpolate(u, [outAt + k * stagger * 0.6, outAt + k * stagger * 0.6 + 0.3], [0, 1], { ...clamp, easing: Easing.in(Easing.quad) });
      return (
        <span
          key={k}
          style={{
            display: "inline-block",
            whiteSpace: "pre",
            opacity: pin * (1 - pout),
            filter: `blur(${(1 - pin) * 10 + pout * 12}px)`,
            translate: `0px ${(1 - pin) * 0.3 - pout * 0.22}em`,
            color: ch === "." ? ORANGE : undefined,
          }}
        >
          {ch}
        </span>
      );
    })}
  </>
);

const Caption = () => {
  const t = useSeconds();
  const i = T.starts.findLastIndex((s) => t >= s);
  if (i < 0 || i >= SCENES.length) return null;
  const { u } = sceneClock(t, i);
  const len = SCENES[i].length;
  const outAt = len - 0.45;
  return (
    <div style={{ position: "absolute", left: 110, right: 110, top: 1560 }}>
      <div style={{ fontFamily: SANS, fontSize: 28, letterSpacing: "0.12em", color: GRAY, height: 40 }}>
        <Wave text={`${String(i + 1).padStart(2, "0")} — ${SCENES[i].label.toUpperCase()}`} u={u} inAt={0.05} outAt={outAt} stagger={0.012} />
      </div>
      <div style={{ fontFamily: SERIF, fontSize: 74, lineHeight: "104px", whiteSpace: "nowrap", color: INK, marginTop: 6 }}>
        <Wave text={`${SCENES[i].caption}.`} u={u} inAt={0.12} outAt={outAt} stagger={0.018} />
      </div>
    </div>
  );
};

// ---------- Ícones das entregas (topo) ----------

const ICONS = [
  <div key="i" style={{ width: 40, height: 30, borderRadius: "14px 14px 14px 4px", backgroundColor: INK }} />,
  <span key="n" style={{ fontFamily: SERIF, fontSize: 52, lineHeight: 1, color: INK }}>
    n<span style={{ color: ORANGE }}>.</span>
  </span>,
  <div key="m" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: ORANGE }} />,
  <div key="s" style={{ width: 40, height: 48, borderRadius: 6, border: `4px solid ${INK}`, boxSizing: "border-box", position: "relative" }}>
    <div style={{ position: "absolute", left: 5, bottom: 6, width: 18, height: 8, borderRadius: 4, backgroundColor: ORANGE }} />
  </div>,
  <MetaLogo key="a" size={22} />,
  <XLogo key="x" size={40} />,
  <svg key="e" width={48} height={36} viewBox="0 0 64 48">
    <rect x={2} y={2} width={60} height={44} rx={8} fill="none" stroke={INK} strokeWidth={5} />
    <path d="M 4 6 L 32 28 L 60 6" fill="none" stroke={ORANGE} strokeWidth={5} strokeLinejoin="round" />
  </svg>,
];

const Icons = ({ dot }: { dot: Pt }) => {
  const t = useSeconds();
  return (
    <>
      {ICONS.map((icon, i) => {
        const landAt = T.starts[i] + SCENES[i].length - 0.06;
        const p = interpolate(t, [landAt, landAt + 0.3], [0, 1], { ...clamp, easing: Easing.out(Easing.back(2.2)) });
        if (p <= 0) return null;
        const g0 = T.gather[0] + i * 0.04;
        const g = interpolate(t, [g0, g0 + 0.3], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
        const x = iconX(i) + (dot[0] - iconX(i)) * g;
        const y = ICON_Y + (dot[1] - ICON_Y) * g;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x - 50,
              top: y - 50,
              width: 100,
              height: 100,
              borderRadius: 26,
              backgroundColor: "white",
              boxShadow: "0 14px 40px rgba(0,0,0,0.09), 0 2px 6px rgba(0,0,0,0.05)",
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

const GatherPulse = ({ dot, size }: { dot: Pt; size: number }) => {
  const t = useSeconds();
  if (t > T.toCenter[0]) return null;
  const hits = ICONS.map((_, i) => T.gather[0] + i * 0.04 + 0.3);
  const last = hits.filter((h) => t >= h).pop();
  if (last === undefined) return null;
  const p = interpolate(t, [last, last + 0.35], [0, 1], clamp);
  if (p >= 1) return null;
  return (
    <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      <circle cx={dot[0]} cy={dot[1]} r={size * (0.6 + 1.6 * p)} fill="none" stroke={ORANGE} strokeWidth={6 * (1 - p)} opacity={1 - p} />
    </svg>
  );
};

// ---------- Montagem ----------

function usePairTransform(layout: Layout) {
  const t = useSeconds();
  const base = pairGeometry(layout, 1, 0);
  const shiftEnd = PAIR_TOP_Y - (H / 2 + (base.center[1] - H / 2) * PAIR_SCALE);
  const up = interpolate(t, [...T.toTop], [0, 1], { ...clamp, easing: smooth });
  const down = interpolate(t, [...T.toCenter], [0, 1], { ...clamp, easing: smooth });
  const k = up * (1 - down);
  return { scale: interpolate(k, [0, 1], [1, PAIR_SCALE], { output: "perceptual-scale" }), shiftY: shiftEnd * k };
}

const Middle = ({ layout }: { layout: Layout }) => {
  const { fps } = useVideoConfig();
  const t = useSeconds();
  const { scale, shiftY } = usePairTransform(layout);
  const base = pairGeometry(layout, 1, 0);
  const top = pairGeometry(layout, PAIR_SCALE, PAIR_TOP_Y - (H / 2 + (base.center[1] - H / 2) * PAIR_SCALE));
  // Câmera nunca parada: deriva lenta em 3D durante as cenas.
  const drift = t - T.starts[0];
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <AbsoluteFill style={{ scale, translate: `0px ${shiftY}px` }}>
        <Freeze frame={Math.round(T.pairFreeze * fps)}>
          <LogoIntro tagline={null} paint silent />
        </Freeze>
      </AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2400 }}>
        <AbsoluteFill
          style={{
            transform: `rotateX(${Math.sin(drift * 0.9) * 2.5}deg) rotateY(${Math.sin(drift * 0.6 + 1) * 3.5}deg) translateY(${Math.sin(drift * 1.1) * 8}px)`,
          }}
        >
          {SCENE_COMPONENTS.map((Scene, i) =>
            sceneClock(t, i).active ? <Scene key={i} i={i} dot={top.dot} dotSize={top.dotSize} aPos={top.a} /> : null,
          )}
        </AbsoluteFill>
      </AbsoluteFill>
      <Caption />
      <Icons dot={top.dot} />
      <GatherPulse dot={top.dot} size={top.dotSize} />
    </AbsoluteFill>
  );
};

// ---------- Desenho de som ----------

const at = (scene: number, u: number) => T.starts[scene] + u;

/** Clique de tecla a cada `every` letras digitadas, alternando três teclas. */
function keystrokes(spec: Typing, every: number, volume: number) {
  const out: React.ReactNode[] = [];
  for (let k = 0; k < spec.text.length; k += every) {
    if (spec.text[k] === " ") continue;
    out.push(<Sfx key={`${spec.text}-${k}`} at={at(spec.scene, spec.at + k / spec.cps)} src={`key-${(k % 3) + 1}.wav`} volume={volume} />);
  }
  return out;
}

/** Tiques acelerando/desacelerando enquanto um número conta. */
function ticks(scene: number, from: number, to: number, count: number, volume: number) {
  return Array.from({ length: count }, (_, k) => {
    // Distribuição com desaceleração (como Easing.out(quad)).
    const p = 1 - Math.sqrt(1 - k / count);
    return <Sfx key={`tick-${scene}-${from}-${k}`} at={at(scene, from + (to - from) * p)} src="tick.wav" volume={volume} />;
  });
}

const SoundDesign = () => (
  <>
    <Sfx at={T.toTop[0]} src="whoosh.wav" volume={0.5} />

    {/* Transições: a gota sai da dupla e pousa; a cena sai para o topo. */}
    {SCENES.map((s, i) => (
      <Sequence key={s.key} layout="none" name={`Transição: ${s.label}`}>
        <Sfx at={at(i, 0)} src="whoosh.wav" volume={0.22} />
        <Sfx at={at(i, PHASE.launch[1])} src="splat-small.wav" volume={0.55} />
        <Sfx at={at(i, s.length - PHASE.exit)} src="whoosh.wav" volume={0.2} />
        {/* Cada entrega que chega no topo toca uma nota, subindo a escala. */}
        <Sfx at={at(i, s.length - 0.06)} src={`note-${i + 1}.wav`} volume={0.55} />
      </Sequence>
    ))}

    {/* 1. Ideia: você digita e envia; ele responde. */}
    {keystrokes(TYPING.ask, 2, 0.5)}
    <Sfx at={at(0, TYPING.ask.at + TYPING.ask.text.length / TYPING.ask.cps)} src="send.wav" volume={0.7} />
    <Sfx at={at(0, 1.35)} src="receive.wav" volume={0.75} />
    {keystrokes(TYPING.reply, 1, 0.35)}

    {/* 2. Negócio: o nome batido letra a letra, depois o resto em rajada. */}
    {keystrokes(TYPING.name, 1, 0.9)}
    <Sfx at={at(1, TYPING.name.at + TYPING.name.text.length / TYPING.name.cps)} src="pop-low.wav" volume={0.6} />
    {keystrokes(TYPING.sub, 3, 0.35)}
    {BUSINESS_ROWS.map((_, r) => (
      <Sfx key={r} at={at(1, BUSINESS_ROW_AT(r))} src="tick.wav" volume={0.7} />
    ))}

    {/* 3. Marca: logo com peso, nome, paleta em notas. */}
    <Sfx at={at(2, 0.32)} src="pop-low.wav" volume={0.8} />
    <Sfx at={at(2, 0.32)} src="boom.wav" volume={0.3} />
    <Sfx at={at(2, 0.6)} src="fwip.wav" volume={0.4} />
    {[0, 1, 2, 3, 4].map((k) => (
      <Sfx key={k} at={at(2, 0.85 + k * 0.08)} src={`note-${k + 1}.wav`} volume={0.32} />
    ))}

    {/* 4. Site: blocos assentando, botão, "no ar". */}
    {[0.45, 0.55, 0.75, 1.1, 1.18, 1.26].map((u) => (
      <Sfx key={u} at={at(3, u)} src="tick.wav" volume={0.45} />
    ))}
    <Sfx at={at(3, 0.95)} src="pop.wav" volume={0.5} />
    <Sfx at={at(3, 1.7)} src="ding.wav" volume={0.55} />

    {/* 5. Anúncios: catraca do orçamento, carimbo da aprovação, números contando. */}
    {ticks(4, 0.9, 1.5, 12, 0.4)}
    <Sfx at={at(4, 1.6)} src="stamp.wav" volume={0.75} />
    {ticks(4, 1.9, 2.9, 16, 0.3)}

    {/* 6. Posts: digitação, clique em "Postar", publicado, curtidas. */}
    {keystrokes(TYPING.post, 2, 0.4)}
    <Sfx at={at(5, 1.65)} src="click.wav" volume={0.8} />
    <Sfx at={at(5, 1.82)} src="receive.wav" volume={0.55} />
    {ticks(5, 1.9, 2.8, 12, 0.28)}

    {/* 7. E-mails: resposta, enviar, três prospecções saindo. */}
    {keystrokes(TYPING.email, 2, 0.4)}
    <Sfx at={at(6, 1.5)} src="click.wav" volume={0.7} />
    <Sfx at={at(6, 1.55)} src="fwip.wav" volume={0.6} />
    {LEADS.map((_, k) => (
      <Sequence key={k} layout="none" name={`Prospecção ${k + 1}`}>
        <Sfx at={at(6, 2.15 + k * 0.14)} src="fwip.wav" volume={0.45} />
        <Sfx at={at(6, 2.6 + k * 0.14)} src="tick.wav" volume={0.6} />
      </Sequence>
    ))}

    {/* Tudo junto: as entregas entram na dupla em arpejo, e o fechamento assume. */}
    <Sfx at={T.gather[0]} src="whoosh-long.wav" volume={0.45} />
    {ICONS.map((_, i) => (
      <Sfx key={i} at={T.gather[0] + i * 0.04 + 0.3} src={`note-${i + 1}.wav`} volume={0.3} />
    ))}
    <Sfx at={T.gather[1]} src="boom.wav" volume={0.65} />
    <Sfx at={T.toCenter[0]} src="whoosh.wav" volume={0.45} />
  </>
);

export const ReelC3 = () => {
  const { fps, width, height } = useVideoConfig();
  const layout = useBrandLayout();
  const middleStart = Math.round((T.pairFreeze - T.introFrom) * fps);
  const outroStart = Math.round(T.toCenter[1] * fps);
  if (!layout) return <AbsoluteFill style={{ backgroundColor: PAPER }} />;
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <Sequence durationInFrames={middleStart} name="Abertura: a dupla se forma">
        <Sequence from={-Math.round(T.introFrom * fps)}>
          <LogoIntro tagline={null} paint />
        </Sequence>
      </Sequence>
      <Sequence from={middleStart} durationInFrames={outroStart - middleStart} name="Tudo que ele faz">
        <Sequence from={-middleStart} layout="none">
          <HtmlInCanvasMotionBlur width={width} height={height} samples={8} shutterAngle={200}>
            <Middle layout={layout} />
          </HtmlInCanvasMotionBlur>
        </Sequence>
      </Sequence>
      <Sequence from={outroStart} name="Fechamento: adremai.">
        <Sequence from={-Math.round(T.pairFreeze * fps)}>
          <LogoIntro tagline={null} paint />
        </Sequence>
      </Sequence>
      <Grain />

      <SoundDesign />
    </AbsoluteFill>
  );
};

export const REEL_C3_SECONDS = T.end;
