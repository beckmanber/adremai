// Áudio do vídeo "o funil que se monta sozinho": trilha (videos/public/music/youtube-funil.mp3) e efeitos de cada cena.
import { Audio } from "@remotion/media";
import { interpolate, staticFile } from "remotion";
import { Sfx } from "../../reels/kit";
import type { Cue } from "../kit";
import { cues as fecho } from "../scenes/fecho";
import { FPS } from "../theme";
import { cues as abertura } from "./scenes/abertura";
import { cues as fundo } from "./scenes/fundo";
import { cues as meio } from "./scenes/meio";
import { cues as montagem } from "./scenes/montagem";
import { cues as noite } from "./scenes/noite";
import { cues as painel } from "./scenes/painel";
import { cues as topo } from "./scenes/topo";
import { type FunilId, startOf } from "./timeline";

const BY_SCENE: Record<FunilId, Cue[]> = { abertura, montagem, topo, meio, fundo, noite, painel, fecho };

export const ALL_CUES = (Object.keys(BY_SCENE) as FunilId[])
  .flatMap((id) => BY_SCENE[id].map((c) => ({ at: startOf(id) + c.t, sfx: c.sfx, volume: c.volume ?? 1 })))
  .sort((a, b) => a.at - b.at);

/** Noite: a música baixa e volta (a trilha não tem pausa longa nesse ponto). */
const NIGHT0 = startOf("noite");
const NIGHT1 = startOf("painel");
const night = (t: number) => interpolate(t, [NIGHT0 - 0.3, NIGHT0 + 0.5, NIGHT1 - 0.9, NIGHT1 + 0.2], [1, 0.3, 0.3, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const DUCK_AT = ALL_CUES.filter((c) => c.sfx === "ding.wav").map((c) => c.at);

export const FunilAudio = () => (
  <>
    <Audio
      src={staticFile("music/youtube-funil.mp3")}
      volume={(f) => {
        const t = f / FPS;
        const duck = DUCK_AT.reduce((m, d) => Math.max(m, interpolate(t, [d - 0.05, d + 0.1, d + 0.9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);
        return 0.72 * (1 - 0.35 * duck) * night(t);
      }}
    />
    {ALL_CUES.map((c, i) => <Sfx key={i} at={c.at} src={c.sfx} volume={c.volume} />)}
  </>
);
