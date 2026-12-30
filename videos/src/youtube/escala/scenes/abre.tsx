// Cena 2 (14 s): a fila travada escoa para o Adremai, que a divide em seis trilhas; cada pedido corre a sua trilha
// e vira ✓; o contador da fila vai de 38 a 0; o terminal escuro embaixo não para.
import { Easing } from "remotion";
import { OfficialSymbol } from "../../../editorial/marks";
import { Badge, type Cue, DrawPath, Kicker, LightBg, lerp, Mono, outro, Panel, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { ToolIcon } from "../../dores/icons";
import { COPY, LANES, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("abre") - 0.65;
const Q = { x: 880, y: 160 };
const AG = { x: 1180, y: 450 };
const LANE_X0 = 1290;
const LANE_X1 = 1820;
const laneY = (i: number) => 175 + i * 100;
const FLOW0 = 2.0;
const FLOW_STEP = 0.27;
const TOTAL = 38;
const LOG0 = 1.6;
const LOG_STEP = 1.1;
const ZERO = FLOW0 + TOTAL * FLOW_STEP + 0.4;

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  { t: 1.0, sfx: "pop.wav", volume: 0.45 },
  ...LANES.map((_, i) => ({ t: 1.4 + i * 0.1, sfx: "tap-small.wav", volume: 0.25 })),
  ...Array.from({ length: TOTAL }, (_, j) => ({ t: FLOW0 + j * FLOW_STEP + 0.9, sfx: `note-${(j % 7) + 1}.wav`, volume: 0.12 })),
  { t: ZERO, sfx: "ding.wav", volume: 0.6 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Abre = () => {
  const u = useT();
  const e = outro(u, OUT);
  const left = Math.max(0, TOTAL - Math.max(0, Math.floor((u - FLOW0) / FLOW_STEP) + 1));
  const agK = Math.min(1, pop(u, 1.0, 12));
  const shown = UI.abre.log.map((l, i) => ({ l, i, at: LOG0 + i * LOG_STEP })).filter((x) => u >= x.at);
  const scroll = Math.max(0, shown.length - 3) * 40;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 1000, 500], [2.0, 1.0, 960, 540], [14, 1.04, 1000, 540]]}>
        <Title copy={COPY.abre[0]} u={u} at={0.3} out={OUT} x={130} y={400} />
        <div style={{ opacity: 1 - e }}>
          <div style={{ position: "absolute", left: Q.x, top: Q.y - 50, opacity: prog(u, 0.4, 0.4) }}>
            <Kicker text={UI.gargalo.queue} size={14} />
            <div style={{ fontFamily: SANS, fontSize: 64, fontWeight: 700, letterSpacing: "-0.05em", color: left === 0 ? C.olive : C.ember, lineHeight: 1, marginTop: 6 }}>{left}</div>
          </div>
          {Array.from({ length: 8 }, (_, j) => {
            const visible = left > j;
            const k = Math.min(1, pop(u, 0.4 + j * 0.05, 14));
            return visible ? <div key={j} style={{ position: "absolute", left: Q.x, top: Q.y + 70 + j * 52, width: 190, height: 42, borderRadius: 10, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, padding: "0 10px", opacity: k, boxShadow: "0 6px 14px rgba(25,27,24,0.06)" }}><ToolIcon i={j} size={22} style={{ borderRadius: 6, boxShadow: "none" }} /><span style={{ fontFamily: SANS, fontSize: 14, fontWeight: 600, color: C.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{UI.gargalo.requests[(j + Math.max(0, TOTAL - left)) % UI.gargalo.requests.length]}</span></div> : null;
          })}
          <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
            <DrawPath d={`M${Q.x + 200} ${AG.y} L${AG.x - 64} ${AG.y}`} progress={prog(u, 0.9, 0.4)} color={C.lineStrong} width={3} />
            {LANES.map((_, i) => (
              <DrawPath key={i} d={`M${AG.x + 64} ${AG.y} C ${AG.x + 110} ${AG.y}, ${LANE_X0 - 50} ${laneY(i)}, ${LANE_X0} ${laneY(i)} L ${LANE_X1} ${laneY(i)}`} progress={prog(u, 1.4 + i * 0.1, 0.7)} color={C.line} width={3} />
            ))}
          </svg>
          <div style={{ position: "absolute", left: AG.x - 64, top: AG.y - 64, width: 128, height: 128, borderRadius: 99, backgroundColor: "#fff", border: `3px solid ${C.ember}`, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", scale: agK, boxShadow: `0 0 0 ${10 + 6 * Math.sin(u * 5)}px rgba(189,98,70,0.12)` }}>
            <OfficialSymbol width={150} />
          </div>
          {LANES.map((lane, i) => (
            <div key={lane} style={{ position: "absolute", left: LANE_X0, top: laneY(i) - 40, fontFamily: SANS, fontSize: 15, fontWeight: 650, letterSpacing: "0.08em", textTransform: "uppercase", color: C.muted, opacity: prog(u, 1.8 + i * 0.1, 0.4) }}>{lane}</div>
          ))}
          {Array.from({ length: TOTAL }, (_, j) => {
            const at = FLOW0 + j * FLOW_STEP;
            if (u < at) return null;
            const lane = j % LANES.length;
            const p = prog(u, at, 1.0, Easing.inOut(Easing.cubic));
            const done = u >= at + 1.0;
            const fade = prog(u, at + 1.2, 0.3);
            if (fade >= 1) return null;
            const x = p < 0.25 ? lerp(Q.x + 200, AG.x, p / 0.25) : lerp(LANE_X0, LANE_X1 - 34, (p - 0.25) / 0.75);
            const y = p < 0.25 ? lerp(Q.y + 90, AG.y, p / 0.25) : laneY(lane);
            return <div key={j} style={{ position: "absolute", left: x, top: y - 15, width: 30, height: 30, borderRadius: 9, backgroundColor: done ? C.olive : C.ember, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16, opacity: (p < 0.25 ? 0.6 : 1) * (1 - fade), scale: done ? 1 + 0.2 * (1 - prog(u, at + 1.0, 0.2)) : 1 }}>{done ? "✓" : ""}</div>;
          })}
          {u >= ZERO ? <div style={{ position: "absolute", left: Q.x, top: Q.y + 40, scale: Math.min(1.1, pop(u, ZERO, 9)) }}><Badge label={UI.abre.zero} tone="olive" size={18} /></div> : null}
          <Panel u={u} at={1.2} x={880} y={790} w={940} h={210} dark title={UI.abre.terminal} pad={22}>
            <div style={{ position: "absolute", inset: "14px 22px", overflow: "hidden" }}>
              <div style={{ translate: `0 ${-scroll}px` }}>
                {shown.map(({ l, i, at }) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", height: 40, opacity: prog(u, at, 0.25) }}>
                    <span style={{ width: 28, color: "#8fb07a", fontFamily: SANS, fontSize: 18 }}>✓</span>
                    <Mono size={19} color={C.onDark}>{l}</Mono>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </Plane>
    </LightBg>
  );
};
