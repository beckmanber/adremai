// Cena 7 (9 s): o ciclo — Pedir → Aprovar → Rodar → Ajustar → Relatar — em volta do Adremai, com o destaque girando;
// "Você aprova. Ele cuida do resto."; ponto ember leva ao fecho escuro.
import { OfficialSymbol } from "../../../editorial/marks";
import { type Cue, DotWipe, LightBg, Plane, pop, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const WIPE = secondsOf("montagem") - 0.95;
const CX = 960;
const CY = 610;
const R = 300;
const STEP = 0.75;

export const cues: Cue[] = [
  { t: 0.5, sfx: "pop-low.wav", volume: 0.4 },
  ...Array.from({ length: 9 }, (_, i) => ({ t: 1.0 + i * STEP, sfx: i === 1 || i === 6 ? "click.wav" : "tap-small.wav", volume: 0.3 })),
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Montagem = () => {
  const u = useT();
  const active = u < 1.0 ? -1 : Math.floor((u - 1.0) / STEP) % UI.montagem.length;
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 580], [9, 1.0, 960, 560]]}>
        <Title copy={COPY.montagem[0]} u={u} at={0.3} align="center" x={0} y={90} />
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
          <circle cx={CX} cy={CY} r={R} fill="none" stroke={C.line} strokeWidth={4} strokeDasharray="8 12" />
        </svg>
        <div style={{ position: "absolute", left: CX - 80, top: CY - 80, width: 160, height: 160, borderRadius: 99, backgroundColor: "#fff", border: `4px solid ${C.ember}`, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 ${12 + 6 * Math.sin(u * 4)}px rgba(189,98,70,0.12)` }}>
          <OfficialSymbol width={190} />
        </div>
        {UI.montagem.map((s, i) => {
          const a = (i / UI.montagem.length) * Math.PI * 2 - Math.PI / 2;
          const k = Math.min(1, pop(u, 0.5 + i * 0.12, 13));
          const on = i === active;
          const founder = i === 0 || i === 1;
          return (
            <div key={s} style={{ position: "absolute", left: CX + Math.cos(a) * R - 110, top: CY + Math.sin(a) * R - 42, width: 220, height: 84, borderRadius: 99, backgroundColor: on ? (founder ? C.ember : C.olive) : "#fff", border: `2px solid ${on ? "transparent" : C.line}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 30, fontWeight: 700, color: on ? "#fff" : C.ink, opacity: k, scale: (0.8 + 0.2 * k) * (on ? 1.08 : 1), boxShadow: on ? "0 18px 40px rgba(25,27,24,0.18)" : "0 8px 20px rgba(25,27,24,0.06)" }}>{s}</div>
          );
        })}
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={610} to={C.dark} />
    </LightBg>
  );
};
