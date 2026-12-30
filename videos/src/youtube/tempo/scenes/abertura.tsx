// Cena 1 (escura, 7 s): um relógio de 24 segmentos se acende hora a hora; "Todo founder tem 24 horas." Os segmentos
// se dividem em dois tons ("A diferença é onde elas vão.") e o ponto ember abre o claro.
import { type Cue, DarkBg, DotWipe, Plane, prog, Title, useT } from "../../kit";
import { C } from "../../theme";
import { COPY } from "../copy";
import { secondsOf } from "../timeline";

const SEG0 = 0.4;
const SEG_STEP = 0.11;
const T2 = 3.6;
const WIPE = secondsOf("abertura") - 0.95;
const R = 230;

export const cues: Cue[] = [
  ...Array.from({ length: 24 }, (_, i) => ({ t: SEG0 + i * SEG_STEP, sfx: "tap-small.wav", volume: 0.12 })),
  { t: T2, sfx: "note-3.wav", volume: 0.35 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.35 },
];

export const Abertura = () => {
  const u = useT();
  const split = prog(u, T2 + 0.3, 1.0);
  return (
    <DarkBg glow={0.35}>
      <Plane u={u} keys={[[0, 1.18, 960, 640], [7, 0.98, 960, 600]]}>
        <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
          {Array.from({ length: 24 }, (_, i) => {
            const a0 = (i / 24) * Math.PI * 2 - Math.PI / 2 + 0.03;
            const a1 = ((i + 1) / 24) * Math.PI * 2 - Math.PI / 2 - 0.03;
            const on = prog(u, SEG0 + i * SEG_STEP, 0.2);
            const op = i < 17;
            const color = split > 0 ? (op ? `rgba(160,163,154,${0.5 + 0.5 * (1 - split)})` : C.copper) : C.onDark;
            const cx = 960;
            const cy = 640;
            const p = (a: number, r: number) => `${cx + Math.cos(a) * r} ${cy + Math.sin(a) * r}`;
            return <path key={i} d={`M${p(a0, R)} A${R} ${R} 0 0 1 ${p(a1, R)} L${p(a1, R - 46)} A${R - 46} ${R - 46} 0 0 0 ${p(a0, R - 46)} Z`} fill={color} opacity={on * (split > 0 && op ? 0.6 : 1)} />;
          })}
        </svg>
      </Plane>
      <Title copy={COPY.abertura[0]} u={u} at={0.3} out={T2 - 0.4} dark align="center" x={0} y={120} />
      <Title copy={COPY.abertura[1]} u={u} at={T2} dark align="center" x={0} y={120} />
      <DotWipe u={u} at={WIPE} x={960} y={640} to={C.paper} />
    </DarkBg>
  );
};
