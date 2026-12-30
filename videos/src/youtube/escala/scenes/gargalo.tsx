// Cena 1 (escura, 9 s), "a fila do caixa": um círculo "Você" sozinho; os pedidos chegam como cartões e entram numa
// fila única até ele. Ele atende um por vez (✓), mas a fila cresce mais rápido do que anda. A câmera recua e mostra
// a fila enorme; volta para o "Você" — "Em você." — e o ponto ember dentro dele abre o claro.
import { Easing } from "remotion";
import { type Cue, DarkBg, DotWipe, lerp, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { ToolIcon } from "../../dores/icons";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const YOU = { x: 1300, y: 560, r: 100 };
const CARD_W = 300;
const CARD_H = 82;
const GAP = 22;
const FRONT_X = YOU.x - YOU.r - 40 - CARD_W;
const N = 44;
const arriveAt = (i: number) => 0.5 + 6.9 * Math.pow(i / N, 0.55);
const PROC0 = 1.4;
const PROC_STEP = 1.15;
const NPROC = 6;
const procAt = (k: number) => PROC0 + k * PROC_STEP;
const RECEDE = 3.6;
const WIDE = 6.3;
const BACK = 7.0;
const T2 = 7.35;
const WIPE = secondsOf("gargalo") - 0.95;
/** Câmera: [tempo, escala, x, y] — perto do "Você", recua para mostrar a fila, volta ao "Você". */
const CAMERA: [number, number, number, number][] = [
  [0, 1.25, 1060, 560],
  [RECEDE, 1.12, 1020, 560],
  [WIDE, 0.55, -60, 560],
  [BACK, 0.55, -60, 560],
  [BACK + 0.55, 1.0, YOU.x, YOU.y + 40],
  [9, 1.06, YOU.x, YOU.y + 40],
];

export const cues: Cue[] = [
  ...Array.from({ length: N }, (_, i) => ({ t: arriveAt(i), sfx: "tap-small.wav", volume: Math.min(0.32, 0.14 + i * 0.006) })),
  ...Array.from({ length: NPROC }, (_, k) => ({ t: procAt(k) + 0.35, sfx: "note-5.wav", volume: 0.3 })),
  { t: RECEDE, sfx: "whoosh-long.wav", volume: 0.4 },
  { t: BACK, sfx: "whoosh.wav", volume: 0.4 },
  { t: T2, sfx: "boom.wav", volume: 0.5 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.35 },
];

/** Quantos já foram atendidos, com a fila andando suave (0,35 s por passo). */
const served = (u: number) => Array.from({ length: NPROC }, (_, k) => prog(u, procAt(k), 0.35, Easing.inOut(Easing.cubic))).reduce((a, b) => a + b, 0);

export const Gargalo = () => {
  const u = useT();
  const done = served(u);
  const arrived = Array.from({ length: N }, (_, i) => i).filter((i) => u >= arriveAt(i)).length;
  const inQueue = Math.max(0, arrived - Math.floor(done + 0.01));
  const stress = prog(u, 2.5, 4.5, Easing.in(Easing.quad));
  const beat = Math.abs(Math.sin(u * (3 + stress * 6)));
  const dot = Math.min(1, pop(u, WIPE - 0.55, 10));
  return (
    <DarkBg glow={0.3 + stress * 0.35}>
      <Plane u={u} keys={CAMERA}>
        {Array.from({ length: N }, (_, i) => {
          const at = arriveAt(i);
          if (u < at) return null;
          const pos = i - done;
          if (pos <= -1) return null;
          const k = Math.min(1, pop(u, at, 14));
          const eaten = Math.max(0, -pos);
          const x = pos >= 0 ? FRONT_X - pos * (CARD_W + GAP) : lerp(FRONT_X, YOU.x - CARD_W / 2, eaten);
          const y = YOU.y - CARD_H / 2 - (1 - k) * 220;
          const jitter = Math.sin(u * 23 + i * 1.7) * stress * 2.5;
          return (
            <div key={i} style={{ position: "absolute", left: x, top: y + jitter, width: CARD_W, height: CARD_H, borderRadius: 14, backgroundColor: C.darkRaised, border: `1.5px solid ${C.darkLine}`, display: "flex", alignItems: "center", gap: 12, padding: "0 14px", boxShadow: "0 14px 30px rgba(0,0,0,0.45)", opacity: Math.min(1, k * 2) * (1 - eaten), scale: lerp(0.85, 1, k) * (1 - eaten * 0.6) }}>
              <ToolIcon i={i % 12} size={44} style={{ borderRadius: 11, boxShadow: "none" }} />
              <span style={{ fontFamily: SANS, fontSize: 25, fontWeight: 620, color: C.onDark, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{UI.gargalo.requests[i % UI.gargalo.requests.length]}</span>
            </div>
          );
        })}
        {Array.from({ length: NPROC }, (_, k) => {
          const at = procAt(k) + 0.35;
          if (u < at || u > at + 1.0) return null;
          const f = prog(u, at, 1.0, Easing.out(Easing.cubic));
          return <span key={k} style={{ position: "absolute", left: YOU.x - 24, top: YOU.y - YOU.r - 64 - f * 70, width: 48, height: 48, borderRadius: 99, backgroundColor: C.olive, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, opacity: 1 - f, scale: Math.min(1, pop(u, at, 10)) }}>✓</span>;
        })}
        <div style={{ position: "absolute", left: YOU.x - YOU.r, top: YOU.y - YOU.r, width: YOU.r * 2, height: YOU.r * 2, borderRadius: 99, backgroundColor: C.darkRaised, border: `3px solid ${stress > 0.5 ? "#c2412f" : C.lineStrong}`, boxShadow: `0 0 0 ${8 + beat * 16 * stress}px rgba(194,65,47,${0.08 + stress * 0.22})`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 34, fontWeight: 650, color: C.onDark, scale: Math.min(1, pop(u, 0.2, 12)) }}>
          {UI.gargalo.you}
          <div style={{ position: "absolute", width: 54, height: 54, borderRadius: 99, backgroundColor: C.ember, scale: dot }} />
        </div>
      </Plane>
      <div style={{ position: "absolute", right: 90, top: 70, textAlign: "right", opacity: prog(u, 1.0, 0.4) * (1 - prog(u, BACK, 0.3)) }}>
        <div style={{ fontFamily: SANS, fontSize: 96, fontWeight: 700, letterSpacing: "-0.05em", color: C.copper, lineHeight: 1 }}>{inQueue}</div>
        <div style={{ fontFamily: SANS, fontSize: 22, color: C.onDarkMuted, marginTop: 6 }}>{UI.gargalo.queue}</div>
      </div>
      <Title copy={COPY.gargalo[0]} u={u} at={0.25} out={BACK - 0.35} dark align="center" x={0} y={110} />
      <Title copy={COPY.gargalo[1]} u={u} at={T2} dark align="center" x={0} y={740} stagger={0.12} />
      <DotWipe u={u} at={WIPE} x={960} y={498} to={C.paper} />
    </DarkBg>
  );
};
