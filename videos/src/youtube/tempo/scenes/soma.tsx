// Cena 6 (10 s): "As mesmas 24 horas. Outro dia." Duas colunas (Sozinho / Com o Adremai) com barras ilustrativas,
// sem números: sozinho, a operação engole o dia; com o Adremai, o que importa ocupa o dia.
import { Easing } from "remotion";
import { type Cue, Kicker, LightBg, outro, Plane, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("soma") - 0.6;
const COLS = [
  { x: 260, bars: [0.88, 0.14], tone: ["#b3402f", C.lineStrong] },
  { x: 1020, bars: [0.18, 0.86], tone: [C.lineStrong, C.olive] },
];

export const cues: Cue[] = [
  { t: 0.3, sfx: "pop-low.wav", volume: 0.4 },
  { t: 1.6, sfx: "scribble.wav", volume: 0.3 },
  { t: 3.4, sfx: "scribble.wav", volume: 0.3 },
  { t: 5.6, sfx: "ding.wav", volume: 0.45 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

export const Soma = () => {
  const u = useT();
  const e = outro(u, OUT);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.05, 960, 560], [9, 1.0, 960, 540]]}>
        <Title copy={COPY.soma[0]} u={u} at={0.3} out={OUT} align="center" x={0} y={150} />
        {COLS.map((col, c) => (
          <div key={c} style={{ position: "absolute", left: col.x, top: 380, width: 640, opacity: prog(u, 1.0 + c * 1.8, 0.4) * (1 - e) }}>
            <Kicker text={UI.sides[c]} size={20} color={c ? C.ember : C.muted} />
            {[UI.soma.operation, UI.soma.matters].map((label, b) => {
              const k = prog(u, 1.6 + c * 1.8 + b * 0.4, 1.2, Easing.out(Easing.cubic));
              const glow = c === 1 && b === 1 && u >= 5.6 ? 0.5 + 0.5 * Math.sin((u - 5.6) * 4) : 0;
              return (
                <div key={label} style={{ marginTop: 34 }}>
                  <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.ink }}>{label}</div>
                  <div style={{ marginTop: 12, height: 44, borderRadius: 12, backgroundColor: C.sunken, overflow: "hidden" }}>
                    <div style={{ width: `${col.bars[b] * 100 * k}%`, height: "100%", borderRadius: 12, backgroundColor: col.tone[b], boxShadow: glow ? `0 0 ${20 * glow}px rgba(70,82,56,0.5)` : "none" }} />
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </Plane>
    </LightBg>
  );
};
