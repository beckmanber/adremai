// Cena 5 (14 s): uma linha sai de "Você" para o Adremai, e dele saem seis trilhas de trabalho em paralelo, cada
// vez mais rápidas; embaixo, entregas, rotinas e empresas contando.
import { OfficialSymbol } from "../../../editorial/marks";
import { countUp, type Cue, DrawPath, Kicker, LightBg, outro, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const YOU = { x: 960, y: 470 };
const AG = { x: 1190, y: 470 };
const LANE_X0 = 1330;
const LANE_X1 = 1830;
const laneY = (i: number) => 200 + i * 108;
const LINK = 0.45;
const LANES = 1.0;
const OUT = secondsOf("escala") - 0.65;

export const cues: Cue[] = [
  { t: 0.2, sfx: "pop-low.wav", volume: 0.4 },
  { t: LINK, sfx: "scribble.wav", volume: 0.3 },
  { t: LINK + 0.6, sfx: "pop.wav", volume: 0.45 },
  ...UI.escala.lanes.map((_, i) => ({ t: LANES + i * 0.12, sfx: "tap-small.wav", volume: 0.25 })),
  ...[4.5, 6.5, 8.5, 10.5].map((t, i) => ({ t, sfx: `note-${4 + i}.wav`, volume: 0.3 })),
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

/** Posição (0→1) de cada item numa trilha: itens nascem cada vez mais rápido. */
function items(u: number, lane: number): number[] {
  const out: number[] = [];
  let t = LANES + 0.4 + lane * 0.17;
  let gap = 1.1;
  while (t < u) {
    const p = (u - t) / 1.3;
    if (p < 1.25) out.push(p);
    t += gap;
    gap = Math.max(0.28, gap * 0.9);
  }
  return out;
}

export const Escala = () => {
  const u = useT();
  const e = outro(u, OUT);
  const youK = Math.min(1, pop(u, 0.2, 13));
  const agK = Math.min(1, pop(u, LINK + 0.6, 12));
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 1000, 520], [2.5, 1.0, 960, 540], [16, 1.05, 1030, 555]]}>
      <Kicker text={UI.escala.kicker} color={C.ember} size={17} style={{ position: "absolute", left: 132, top: 350, opacity: prog(u, 0.2, 0.4) * (1 - e) }} />
      <Title copy={COPY.escala[0]} u={u} at={0.3} out={OUT} x={130} y={400} />
      <div style={{ opacity: 1 - e }}>
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
          <DrawPath d={`M${YOU.x + 60} ${YOU.y} L${AG.x - 64} ${AG.y}`} progress={prog(u, LINK, 0.6)} color={C.lineStrong} width={3} />
          {UI.escala.lanes.map((_, i) => (
            <DrawPath key={i} d={`M${AG.x + 64} ${AG.y} C ${AG.x + 120} ${AG.y}, ${LANE_X0 - 60} ${laneY(i)}, ${LANE_X0} ${laneY(i)} L ${LANE_X1} ${laneY(i)}`} progress={prog(u, LANES + i * 0.12, 0.8)} color={C.line} width={3} />
          ))}
        </svg>
        <div style={{ position: "absolute", left: YOU.x - 60, top: YOU.y - 60, width: 120, height: 120, borderRadius: 99, backgroundColor: C.sunken, border: `2px solid ${C.lineStrong}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.inkSoft, scale: youK }}>{UI.escala.you}</div>
        <div style={{ position: "absolute", left: AG.x - 64, top: AG.y - 64, width: 128, height: 128, borderRadius: 99, backgroundColor: "#fff", border: `3px solid ${C.ember}`, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", scale: agK, boxShadow: `0 0 0 ${10 + 6 * Math.sin(u * 4)}px rgba(189,98,70,0.12)` }}>
          <OfficialSymbol width={150} />
        </div>
        {UI.escala.lanes.map((lane, i) => (
          <div key={lane}>
            <div style={{ position: "absolute", left: LANE_X0, top: laneY(i) - 44, fontFamily: SANS, fontSize: 17, fontWeight: 650, letterSpacing: "0.08em", textTransform: "uppercase", color: C.muted, opacity: prog(u, LANES + i * 0.12 + 0.4, 0.4) }}>{lane}</div>
            {items(u, i).map((p, j) => {
              const x = LANE_X0 + Math.min(1, p) * (LANE_X1 - LANE_X0 - 40);
              const done = p >= 1;
              return <div key={j} style={{ position: "absolute", left: x, top: laneY(i) - 15, width: 30, height: 30, borderRadius: 9, backgroundColor: done ? C.olive : C.ember, opacity: done ? Math.max(0, 1 - (p - 1) * 4) : Math.min(1, p * 6), display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 16 }}>{done ? "✓" : ""}</div>;
            })}
          </div>
        ))}
        <div style={{ position: "absolute", left: 860, top: 880, width: 960, display: "flex", justifyContent: "space-between", opacity: prog(u, 2.2, 0.5), translate: `0 ${(1 - prog(u, 2.2, 0.5)) * 40}px` }}>
          {UI.escala.stats.map((s, i) => (
            <div key={s} style={{ width: 290, padding: "20px 26px", borderRadius: 16, backgroundColor: "#fff", border: `1.5px solid ${C.line}` }}>
              <div style={{ fontFamily: SANS, fontSize: 52, fontWeight: 700, letterSpacing: "-0.05em", color: i === 2 ? C.ember : C.ink, lineHeight: 1 }}>{[countUp(u, 2.4, 11, 24), countUp(u, 2.4, 2, 6), countUp(u, 4.5, 7, 3, 1)][i]}</div>
              <div style={{ fontFamily: SANS, fontSize: 18, color: C.muted, marginTop: 6 }}>{s}</div>
            </div>
          ))}
        </div>
      </div>
      </Plane>
    </LightBg>
  );
};
