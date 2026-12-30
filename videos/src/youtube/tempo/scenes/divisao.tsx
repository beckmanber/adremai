// Cena 2 (6 s): um "Você" no centro; uma linha divide a tela e o "Você" vira dois — à esquerda "Sozinho", à direita
// "Com o Adremai"; o relógio do dia aparece no topo marcando 08:00.
import { Easing } from "remotion";
import { type Cue, LightBg, lerp, outro, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";
import { HALF, Split } from "../split";

const CUT = 1.0;
const OUT = secondsOf("divisao") - 0.4;

export const cues: Cue[] = [
  { t: 0.3, sfx: "pop-low.wav", volume: 0.4 },
  { t: CUT, sfx: "fwip.wav", volume: 0.45 },
  { t: CUT + 0.5, sfx: "pop.wav", volume: 0.4 },
  { t: 2.4, sfx: "tap-small.wav", volume: 0.35 },
];

const Avatar = ({ x, k }: { x: number; k: number }) => (
  <div style={{ position: "absolute", left: x - 70, top: 470, width: 140, height: 140, borderRadius: 99, backgroundColor: C.sunken, border: `3px solid ${C.lineStrong}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 32, fontWeight: 650, color: C.inkSoft, scale: k }}>{UI.you}</div>
);

export const Divisao = () => {
  const u = useT();
  const line = prog(u, CUT, 0.5, Easing.inOut(Easing.cubic));
  const apart = track(u, [[CUT + 0.3, 0], [CUT + 1.1, 1]], Easing.inOut(Easing.cubic));
  const bg = prog(u, CUT + 0.5, 0.6);
  const e = outro(u, OUT, 0.35);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.08, 960, 540], [6, 1.0, 960, 540]]}>
      <div style={{ opacity: bg }}>
        <Split clock="08:00" labels={prog(u, 2.2, 0.4)} left={null} right={null} />
      </div>
      <div style={{ position: "absolute", left: HALF - 1, top: 0, width: 2, height: 1080 * line, backgroundColor: C.lineStrong }} />
      <Avatar x={lerp(960, HALF / 2, apart)} k={Math.min(1, pop(u, 0.2, 12)) * (1 - e)} />
      <Avatar x={lerp(960, HALF + HALF / 2, apart)} k={Math.min(1, pop(u, 0.2, 12)) * (1 - e)} />
      <Title copy={COPY.divisao[0]} u={u} at={2.4} out={OUT - 0.3} align="center" x={0} y={760} />
      </Plane>
    </LightBg>
  );
};
