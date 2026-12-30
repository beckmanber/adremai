// Áudio do vídeo "antes e depois de um dia": trilha (videos/public/music/youtube-tempo.mp3) e efeitos de cada cena.
import { Audio } from "@remotion/media";
import { interpolate, staticFile } from "remotion";
import { Sfx } from "../../reels/kit";
import type { Cue } from "../kit";
import { cues as fecho } from "../scenes/fecho";
import { FPS } from "../theme";
import { cues as abertura } from "./scenes/abertura";
import { cues as divisao } from "./scenes/divisao";
import { cues as importa } from "./scenes/importa";
import { cues as manha } from "./scenes/manha";
import { cues as noite } from "./scenes/noite";
import { cues as soma } from "./scenes/soma";
import { cues as tarde } from "./scenes/tarde";
import { type TempoId, startOf } from "./timeline";

const BY_SCENE: Record<TempoId, Cue[]> = { abertura, divisao, manha, tarde, noite, soma, importa, fecho };

export const ALL_CUES = (Object.keys(BY_SCENE) as TempoId[])
  .flatMap((id) => BY_SCENE[id].map((c) => ({ at: startOf(id) + c.t, sfx: c.sfx, volume: c.volume ?? 1 })))
  .sort((a, b) => a.at - b.at);

/** Noite: a música baixa e volta (a trilha não tem pausa longa nesse ponto). */
const NIGHT0 = startOf("noite");
const NIGHT1 = startOf("soma");
const night = (t: number) => interpolate(t, [NIGHT0 - 0.3, NIGHT0 + 0.5, NIGHT1 - 0.9, NIGHT1 + 0.2], [1, 0.3, 0.3, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const DUCK_AT = ALL_CUES.filter((c) => c.sfx === "ding.wav").map((c) => c.at);

export const TempoAudio = () => (
  <>
    <Audio
      src={staticFile("music/youtube-tempo.mp3")}
      volume={(f) => {
        const t = f / FPS;
        const duck = DUCK_AT.reduce((m, d) => Math.max(m, interpolate(t, [d - 0.05, d + 0.1, d + 0.9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);
        return 0.72 * (1 - 0.35 * duck) * night(t);
      }}
    />
    {ALL_CUES.map((c, i) => <Sfx key={i} at={c.at} src={c.sfx} volume={c.volume} />)}
  </>
);
