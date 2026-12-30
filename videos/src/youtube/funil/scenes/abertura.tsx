// Cena 1 (escura, 8 s): o contorno de um funil vazio se desenha; algumas bolinhas caem e se perdem pelos lados
// (ninguém cuidando). Termina no ponto ember na boca de baixo, abrindo o claro.
import { type Cue, DarkBg, DotWipe, Plane, Title, useT } from "../../kit";
import { C } from "../../theme";
import { COPY } from "../copy";
import { Drops, Funnel, type Geo } from "../funnel";
import { secondsOf } from "../timeline";

const G: Geo = { cx: 960, top: 330, h: 470, topW: 760, botW: 140, spout: 60 };
const T2 = 4.2;
const WIPE = secondsOf("abertura") - 0.95;

export const cues: Cue[] = [
  { t: 0.3, sfx: "pop-low.wav", volume: 0.4 },
  { t: 0.7, sfx: "scribble.wav", volume: 0.3 },
  
  { t: T2, sfx: "note-1.wav", volume: 0.35 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.35 },
];

export const Abertura = () => {
  const u = useT();
  return (
    <DarkBg glow={0.35}>
      <Plane u={u} keys={[[0, 1.18, 960, 520], [4.2, 1.05, 960, 560], [9, 0.96, 960, 580]]}>
        <Funnel u={u} at={[0.5, 0.75, 1.0]} g={G} dark labels={false} />
        <Drops u={u} from={0.9} rate={3.6} g={G} dark spread={1.9} size={22} />
      </Plane>
      <Title copy={COPY.abertura[0]} u={u} at={0.2} out={T2 - 0.45} dark align="center" x={0} y={90} />
      <Title copy={COPY.abertura[1]} u={u} at={T2} dark align="center" x={0} y={40} stagger={0.07} />
      <DotWipe u={u} at={WIPE} x={960} y={820} to={C.paper} />
    </DarkBg>
  );
};
