// Cena 1 (escura, 8 s): fantasmas de software (cadastro, tutorial, configurações, painel vazio) flutuam apagados e
// se desfazem; "Você não precisa de mais um software." → "Precisa do trabalho feito."; o ponto ember abre o claro.
import { type Cue, DarkBg, DotWipe, lerp, Plane, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const T2 = 4.0;
const WIPE = secondsOf("abertura") - 0.95;
const SPOTS: [number, number, number][] = [[260, 330, -6], [1360, 290, 5], [520, 690, 4], [1180, 720, -4], [180, 860, 3], [1500, 860, -5]];

export const cues: Cue[] = [
  ...UI.ghosts.map((_, i) => ({ t: 0.4 + i * 0.35, sfx: "tap-small.wav", volume: 0.15 })),
  { t: T2 - 0.4, sfx: "whoosh.wav", volume: 0.35 },
  { t: T2, sfx: "boom.wav", volume: 0.45 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.35 },
];

export const Abertura = () => {
  const u = useT();
  return (
    <DarkBg glow={0.35}>
      <Plane u={u} keys={[[0, 1.0, 960, 540], [8, 1.08, 960, 560]]}>
        {UI.ghosts.map((g, i) => {
          const [x, y, r] = SPOTS[i];
          const k = prog(u, 0.4 + i * 0.35, 0.5);
          const gone = prog(u, T2 - 0.5 + i * 0.06, 0.6);
          return (
            <div key={g} style={{ position: "absolute", left: x, top: y + Math.sin(u * 1.2 + i) * 8 - gone * 60, width: 400, padding: "24px 26px", borderRadius: 18, border: "1.5px dashed #4a4c45", backgroundColor: "rgba(28,29,25,0.6)", rotate: `${r}deg`, opacity: k * 0.75 * (1 - gone), scale: lerp(1, 0.85, gone), filter: `blur(${gone * 6}px)` }}>
              <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 650, color: "#8d9086" }}>{g}</div>
              <div style={{ marginTop: 14, height: 14, width: "80%", borderRadius: 9, backgroundColor: "#2e302a" }} />
              <div style={{ marginTop: 10, height: 14, width: "55%", borderRadius: 9, backgroundColor: "#2e302a" }} />
            </div>
          );
        })}
      </Plane>
      <Title copy={COPY.abertura[0]} u={u} at={0.3} out={T2 - 0.4} dark align="center" x={0} y={470} />
      <div style={{ position: "absolute", inset: 0, scale: lerp(1, 1.07, prog(u, T2, 4)), transformOrigin: "50% 50%" }}>
        <Title copy={COPY.abertura[1]} u={u} at={T2} dark align="center" x={0} y={450} stagger={0.1} />
      </div>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
