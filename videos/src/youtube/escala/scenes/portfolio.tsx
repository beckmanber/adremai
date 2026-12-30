// Cena 7 (14 s): o mesmo "Você" no topo liga a um Adremai por empresa; a câmera começa colada na Sondo e recua
// enquanto Trilho e Kora entram, cada uma com as suas seis trilhas correndo e o contador de entregas do dia.
import { OfficialSymbol } from "../../../editorial/marks";
import { Badge, countUp, type Cue, DotWipe, DrawPath, LightBg, lerp, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS, SONDO } from "../../theme";
import { COPY, LANES, UI } from "../copy";
import { secondsOf } from "../timeline";

const WIPE = secondsOf("portfolio") - 0.95;
const YOU = { x: 960, y: 260 };
const COMP_X = [960, 420, 1500];
const COMP_AT = [0.8, 2.3, 3.3];
const RUSH = 3.2;
const NODE_Y = 450;
const MARKS = [
  { bg: SONDO.petrol, fg: SONDO.mint },
  { bg: "#2f3a2a", fg: "#d9c37a" },
  { bg: "#3b2f4f", fg: "#f0b8c8" },
];
const TOTALS = [14, 9, 11];

export const cues: Cue[] = [
  { t: 0.5, sfx: "pop-low.wav", volume: 0.45 },
  ...COMP_AT.map((t) => ({ t, sfx: "whoosh.wav", volume: 0.35 })),
  ...COMP_AT.map((t) => ({ t: t + 0.4, sfx: "pop.wav", volume: 0.45 })),
  ...COMP_AT.map((t, i) => ({ t: t + 1.2, sfx: `note-${3 + i * 2}.wav`, volume: 0.35 })),
  { t: RUSH - 0.2, sfx: "swell.wav", volume: 0.35 },
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

const Company = ({ u, i }: { u: number; i: number }) => {
  const at = COMP_AT[i];
  if (u < at) return null;
  const x = COMP_X[i];
  const k = Math.min(1, pop(u, at + 0.4, 13));
  const card = Math.min(1, pop(u, at + 0.6, 14));
  const [name, desc] = UI.portfolio.companies[i];
  const speed = 1 + prog(u, RUSH, 1.5) * 1.6;
  return (
    <>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        <DrawPath d={`M${YOU.x} ${YOU.y + 60} C ${YOU.x} ${YOU.y + 130}, ${x} ${NODE_Y - 140}, ${x} ${NODE_Y - 56}`} progress={prog(u, at, 0.5)} color={C.lineStrong} width={3} />
      </svg>
      <div style={{ position: "absolute", left: x - 56, top: NODE_Y - 56, width: 112, height: 112, borderRadius: 99, backgroundColor: "#fff", border: `3px solid ${C.ember}`, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", scale: k, boxShadow: `0 0 0 ${8 + 5 * Math.sin(u * 5 + i)}px rgba(189,98,70,0.12)` }}>
        <OfficialSymbol width={130} />
      </div>
      <div style={{ position: "absolute", left: x - 230, top: NODE_Y + 80, width: 460, padding: 24, borderRadius: 20, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.09)", opacity: card, translate: `0 ${(1 - card) * 40}px` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ width: 50, height: 50, borderRadius: 14, backgroundColor: MARKS[i].bg, color: MARKS[i].fg, fontFamily: SANS, fontWeight: 750, fontSize: 24, display: "flex", alignItems: "center", justifyContent: "center" }}>{name[0]}</span>
          <div style={{ flex: 1 }}>
            <div style={{ fontFamily: SANS, fontSize: 28, fontWeight: 700, letterSpacing: "-0.04em", color: C.ink }}>{name}</div>
            <div style={{ fontFamily: SANS, fontSize: 16, color: C.muted }}>{desc}</div>
          </div>
        </div>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 9 }}>
          {LANES.map((lane, j) => (
            <div key={lane} style={{ position: "relative", height: 16, borderRadius: 9, backgroundColor: C.paper, overflow: "hidden" }}>
              {[0, 1, 2].map((d) => {
                const p = (((u - at) * 0.45 * speed + j * 0.17 + d / 3) % 1 + 1) % 1;
                return <span key={d} style={{ position: "absolute", left: `${p * 94}%`, top: 3, width: 10, height: 10, borderRadius: 3, backgroundColor: p > 0.85 ? C.olive : C.ember, opacity: prog(u, at + 0.8 + j * 0.05, 0.3) }} />;
              })}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 16, display: "flex", alignItems: "baseline", gap: 10 }}>
          <span style={{ fontFamily: SANS, fontSize: 42, fontWeight: 700, letterSpacing: "-0.05em", color: C.ink }}>{countUp(u, at + 1.0, 8.5 - at, TOTALS[i])}</span>
          <span style={{ fontFamily: SANS, fontSize: 17, color: C.muted }}>{UI.portfolio.deliveries}</span>
          <span style={{ marginLeft: "auto" }}><Badge label={UI.portfolio.live} tone="olive" size={14} /></span>
        </div>
      </div>
    </>
  );
};

export const Portfolio = () => {
  const u = useT();
  const youK = Math.min(1, pop(u, 0.5, 12));
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.35, 960, 560], [COMP_AT[1] - 0.1, 1.2, 960, 560], [COMP_AT[2] + 0.9, 0.95, 960, 570], [10.5, 0.9, 960, 575]]}>
        {[0, 1, 2].map((i) => <Company key={i} u={u} i={i} />)}
        <div style={{ position: "absolute", left: YOU.x - 60, top: YOU.y - 60, width: 120, height: 120, borderRadius: 99, backgroundColor: C.sunken, border: `2px solid ${C.lineStrong}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.inkSoft, scale: lerp(0.4, 1, youK), opacity: youK }}>{UI.portfolio.you}</div>
      </Plane>
      <Title copy={COPY.portfolio[0]} u={u} at={0.3} align="center" x={0} y={36} />
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
