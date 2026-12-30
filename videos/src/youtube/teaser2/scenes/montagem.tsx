// Cena 7 (10 s): seis pedidos pequenos aparecem em grade e, um a um, viram "Entregue"; "Você pede. Ele entrega.".
// Termina no ponto ember levando ao fecho escuro.
import { Badge, type Cue, DotWipe, LightBg, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const IN0 = 0.6;
const DONE0 = 2.2;
const STEP = 0.75;
const WIPE = secondsOf("montagem") - 0.95;

export const cues: Cue[] = [
  ...UI.montagem.map((_, i) => ({ t: IN0 + i * 0.12, sfx: "pop.wav", volume: 0.25 })),
  ...UI.montagem.map((_, i) => ({ t: DONE0 + i * STEP, sfx: "stamp.wav", volume: 0.35 })),
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Montagem = () => {
  const u = useT();
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 580], [10, 1.0, 960, 560]]}>
        <Title copy={COPY.montagem[0]} u={u} at={0.3} align="center" x={0} y={110} />
        {UI.montagem.map((m, i) => {
          const k = Math.min(1, pop(u, IN0 + i * 0.12, 14));
          const done = u >= DONE0 + i * STEP;
          return (
            <div key={m} style={{ position: "absolute", left: 230 + (i % 3) * 500, top: 360 + Math.floor(i / 3) * 250, width: 460, height: 200, borderRadius: 22, backgroundColor: "#fff", border: `2px solid ${done ? C.olive : C.line}`, boxShadow: "0 24px 60px rgba(25,27,24,0.08)", padding: 28, display: "flex", flexDirection: "column", justifyContent: "space-between", opacity: k, scale: (0.9 + 0.1 * k) * (done ? 1 + 0.04 * (1 - prog(u, DONE0 + i * STEP, 0.3)) : 1) }}>
              <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, letterSpacing: "-0.03em", color: C.ink }}>{m}</div>
              <div>{done ? <Badge label={`✓ ${UI.delivered}`} tone="olive" size={20} style={{ scale: Math.min(1.1, pop(u, DONE0 + i * STEP, 9)) }} /> : <span style={{ display: "inline-block", width: 22, height: 22, borderRadius: 99, border: `3px solid ${C.line}`, borderTopColor: C.ember, rotate: `${u * 400}deg` }} />}</div>
            </div>
          );
        })}
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
