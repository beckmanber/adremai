// Cena 0 (escura, 7 s): a frase se digita, sai, entra "Agora não precisa." e o ponto ember abre o claro.
import { COPY } from "../copy";
import { type Cue, DarkBg, DotWipe, outro, Title, typedCount, Typing, typingCues, useT } from "../kit";
import { C, SANS, TRACK } from "../theme";

const [L1, L2] = COPY.abertura[0].lines;
const T1 = 0.5;
const CPS = 24;
const T2 = T1 + L1.length / CPS + 0.15;
const OUT = 3.9;
const NEXT = 4.25;
const WIPE = 6.05;

export const cues: Cue[] = [
  ...typingCues(L1, T1, CPS),
  ...typingCues(L2, T2, CPS),
  { t: OUT, sfx: "fwip.wav", volume: 0.35 },
  { t: NEXT + 0.1, sfx: "boom.wav", volume: 0.45 },
  { t: WIPE + 0.1, sfx: "swell.wav", volume: 0.35 },
];

export const Abertura = () => {
  const u = useT();
  const e = outro(u, OUT, 0.35);
  const { size } = COPY.abertura[0];
  const line = { fontFamily: SANS, fontSize: size, fontWeight: 620, letterSpacing: TRACK, color: C.onDark, lineHeight: 1.12, whiteSpace: "nowrap" } as const;
  return (
    <DarkBg glow={0.3 + 0.5 * Math.min(1, u / 6)}>
      <div style={{ position: "absolute", left: 210, top: 410, translate: `0 ${-e * 60}px`, opacity: 1 - e }}>
        <div style={line}>
          <Typing text={L1} u={u} at={T1} cps={CPS} caret={typedCount(L1, u, T1, CPS) < L1.length} />
        </div>
        <div style={{ ...line, color: C.onDarkMuted }}>
          <Typing text={L2} u={u} at={T2} cps={CPS} caret={u >= T2 - 0.05} />
        </div>
      </div>
      <Title copy={COPY.abertura[1]} u={u} at={NEXT} dark align="center" x={0} y={455} stagger={0.09} />
      <DotWipe u={u} at={WIPE} x={1572} y={588} to={C.paper} />
    </DarkBg>
  );
};
