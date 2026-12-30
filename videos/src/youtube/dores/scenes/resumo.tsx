// Cena 7 (8 s): as quatro dores são marcadas no ritmo do drop, cada uma com a sua prova ao lado; pulsam juntas,
// implodem no ponto ember enquanto o título cresce no centro; o ponto leva ao fecho escuro.
import { Easing } from "remotion";
import { type Cue, DotWipe, LightBg, lerp, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, DORES, UI } from "../copy";
import { secondsOf } from "../timeline";

const CHECK0 = 1.1;
const STEP = 0.55;
const PULSE = CHECK0 + 4 * STEP + 0.2;
const IMPLODE = 4.6;
const WIPE = secondsOf("resumo") - 0.95;
const ROW_Y = (i: number) => 360 + i * 120;

export const cues: Cue[] = [
  ...DORES.map((_, i) => ({ t: CHECK0 + i * STEP, sfx: "stamp.wav", volume: 0.45 })),
  ...DORES.map((_, i) => ({ t: CHECK0 + i * STEP + 0.2, sfx: "pop.wav", volume: 0.25 })),
  { t: IMPLODE, sfx: "whoosh.wav", volume: 0.45 },
  { t: IMPLODE + 0.7, sfx: "ding.wav", volume: 0.5 },
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Resumo = () => {
  const u = useT();
  const imp = prog(u, IMPLODE, 0.7, Easing.in(Easing.cubic));
  const titleY = track(u, [[IMPLODE, 150], [IMPLODE + 0.8, 380]], Easing.inOut(Easing.cubic));
  const titleS = track(u, [[IMPLODE, 1], [IMPLODE + 0.8, 1.35]], Easing.inOut(Easing.cubic));
  const dot = Math.min(1, pop(u, IMPLODE + 0.6, 10));
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 560], [IMPLODE, 1.0, 960, 540], [8, 1.04, 960, 540]]}>
        <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transformOrigin: "960px 540px", translate: `0 ${titleY - 150}px`, scale: titleS }}>
          <Title copy={COPY.resumo[0]} u={u} at={0.2} align="center" x={0} y={150} />
        </div>
        {DORES.map((d, i) => {
          const at = CHECK0 + i * STEP;
          const on = u >= at;
          const k = Math.min(1.15, pop(u, at, 9));
          const proof = Math.min(1, pop(u, at + 0.2, 12));
          const beat = u >= PULSE && u < IMPLODE ? Math.max(0, 1 - (((u - PULSE - i * 0.12) % 0.55 + 0.55) % 0.55) / 0.25) : 0;
          const enterK = prog(u, 0.4 + i * 0.08, 0.4);
          const x = lerp(560, 960 - 60, imp);
          const y = lerp(ROW_Y(i), 600, imp);
          return (
            <div key={d} style={{ position: "absolute", left: x, top: y, width: 800, transformOrigin: "60px 50%", display: "flex", alignItems: "center", gap: 28, padding: "20px 30px", borderRadius: 18, backgroundColor: on ? "#fff" : "transparent", border: `1.5px solid ${C.line}`, boxShadow: on ? "0 18px 40px rgba(25,27,24,0.07)" : "none", opacity: enterK * (1 - imp), scale: (1 + beat * 0.035) * lerp(1, 0.1, imp), translate: `${(1 - enterK) * -60}px 0` }}>
              <span style={{ width: 56, height: 56, borderRadius: 14, border: `2.5px solid ${on ? C.olive : C.lineStrong}`, backgroundColor: on ? C.olive : "transparent", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 30, fontWeight: 700 }}>
                <span style={{ scale: on ? k : 0, display: "inline-block" }}>✓</span>
              </span>
              <span style={{ fontFamily: SANS, fontSize: 48, fontWeight: 650, letterSpacing: "-0.045em", color: on ? C.ink : C.muted, flex: 1 }}>{d}</span>
              <span style={{ fontFamily: SANS, fontSize: 24, fontWeight: 700, color: C.ember, padding: "8px 16px", borderRadius: 99, backgroundColor: C.emberTint, scale: proof, opacity: proof, translate: `${(1 - proof) * 40}px 0` }}>{UI.resumo.proofs[i]}</span>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 960 - 30, top: 640 - 30, width: 60, height: 60, borderRadius: 99, backgroundColor: C.ember, scale: dot * (1 + 0.08 * Math.sin(u * 8)), boxShadow: "0 0 0 14px rgba(189,98,70,0.12)" }} />
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={640} to={C.dark} />
    </LightBg>
  );
};
