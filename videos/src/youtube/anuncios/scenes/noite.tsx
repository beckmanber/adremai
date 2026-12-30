// Cena 5 (escura, 9 s): o registro da madrugada — cada ajuste com horário, todos "dentro do teto aprovado".
import { Badge, type Cue, DarkBg, DotWipe, Mono, Plane, pop, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const L0 = 1.6;
const STEP = 1.4;
const WIPE = secondsOf("noite") - 0.95;

export const cues: Cue[] = [
  { t: 0.3, sfx: "note-1.wav", volume: 0.35 },
  ...UI.noite.log.map((_, i) => ({ t: L0 + i * STEP, sfx: `note-${3 + i}.wav`, volume: 0.3 })),
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.3 },
];

export const Noite = () => {
  const u = useT();
  return (
    <DarkBg glow={0.4}>
      <Plane u={u} keys={[[0, 1.04, 960, 540], [9, 1.0, 960, 540]]}>
        <Title copy={COPY.noite[0]} u={u} at={0.3} dark x={130} y={160} stagger={0.07} />
        <div style={{ position: "absolute", left: 130, top: 470, width: 1660, display: "flex", flexDirection: "column", gap: 16 }}>
          {UI.noite.log.map(([time, text], i) => {
            const at = L0 + i * STEP;
            if (u < at) return null;
            const k = Math.min(1, pop(u, at, 14));
            return (
              <div key={time} style={{ display: "flex", alignItems: "center", gap: 26, height: 84, padding: "0 30px", borderRadius: 16, backgroundColor: C.darkRaised, border: `1.5px solid ${C.darkLine}`, opacity: k, translate: `${(1 - k) * 60}px 0` }}>
                <Mono size={30} color={C.copper} style={{ fontWeight: 700 }}>{time}</Mono>
                <span style={{ fontFamily: SANS, fontSize: 30, fontWeight: 620, color: C.onDark, flex: 1 }}>{text}</span>
                <Badge label={`✓ ${UI.noite.cap}`} tone="dark" size={17} />
              </div>
            );
          })}
        </div>
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
