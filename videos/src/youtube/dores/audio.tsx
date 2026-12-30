// Áudio do vídeo concept: trilha (videos/public/music/youtube-dores.mp3) e efeitos de cada cena.
import { Audio } from "@remotion/media";
import { interpolate, staticFile } from "remotion";
import { Sfx } from "../../reels/kit";
import type { Cue } from "../kit";
import { cues as fecho } from "../scenes/fecho";
import { FPS } from "../theme";
import { cues as assinaturas } from "./scenes/assinaturas";
import { cues as caos } from "./scenes/caos";
import { cues as escala } from "./scenes/escala";
import { cues as estrategista } from "./scenes/estrategista";
import { cues as plataformas } from "./scenes/plataformas";
import { cues as resumo } from "./scenes/resumo";
import { cues as umLugar } from "./scenes/umLugar";
import { type DorId, startOf } from "./timeline";

const BY_SCENE: Record<DorId, Cue[]> = { caos, umLugar, assinaturas, plataformas, escala, estrategista, resumo, fecho };

export const ALL_CUES = (Object.keys(BY_SCENE) as DorId[])
  .flatMap((id) => BY_SCENE[id].map((c) => ({ at: startOf(id) + c.t, sfx: c.sfx, volume: c.volume ?? 1 })))
  .sort((a, b) => a.at - b.at);

/** Corte do caos: a música some na implosão e volta crescendo no "lugar só". */
const CUT = startOf("umLugar") - 1.3;
const cutEnvelope = (t: number) => interpolate(t, [CUT, CUT + 0.25, startOf("umLugar") + 0.3, startOf("umLugar") + 3.2], [1, 0, 0.12, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const DUCK_AT = ALL_CUES.filter((c) => c.sfx === "ding.wav").map((c) => c.at);

export const DoresAudio = () => (
  <>
    <Audio
      src={staticFile("music/youtube-dores.mp3")}
      volume={(f) => {
        const t = f / FPS;
        const duck = DUCK_AT.reduce((m, d) => Math.max(m, interpolate(t, [d - 0.05, d + 0.1, d + 0.9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);
        return 0.72 * (1 - 0.35 * duck) * cutEnvelope(t);
      }}
    />
    {ALL_CUES.map((c, i) => <Sfx key={i} at={c.at} src={c.sfx} volume={c.volume} />)}
  </>
);
