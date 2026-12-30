// Áudio do teaser: trilha gerada (videos/public/music/youtube-teaser.mp3) e os efeitos de cada cena, somados ao
// início da cena. A trilha abaixa um pouco sob os "dings" para eles aparecerem sem estourar.
import { Audio } from "@remotion/media";
import { interpolate, staticFile } from "remotion";
import { Sfx } from "../reels/kit";
import { cues as abertura } from "./scenes/abertura";
import { cues as autonomo } from "./scenes/autonomo";
import { cues as crescimento } from "./scenes/crescimento";
import { cues as documentos } from "./scenes/documentos";
import { cues as fecho } from "./scenes/fecho";
import { cues as ideia } from "./scenes/ideia";
import { cues as noite } from "./scenes/noite";
import { cues as portfolio } from "./scenes/portfolio";
import { cues as site } from "./scenes/site";
import { cues as tarefas } from "./scenes/tarefas";
import type { Cue } from "./kit";
import { FPS } from "./theme";
import { SCENES, type SceneId, startOf } from "./timeline";

const BY_SCENE: Record<SceneId, Cue[]> = { abertura, ideia, autonomo, site, documentos, tarefas, noite, crescimento, portfolio, fecho };

export const ALL_CUES: { at: number; sfx: string; volume: number }[] = (Object.keys(BY_SCENE) as SceneId[])
  .flatMap((id) => BY_SCENE[id].map((c) => ({ at: startOf(id) + c.t, sfx: c.sfx, volume: c.volume ?? 1 })))
  .sort((a, b) => a.at - b.at);

/** Noite: a música baixa e volta (a trilha não tem pausa nesse ponto). */
const NIGHT0 = startOf("noite");
const NIGHT1 = NIGHT0 + SCENES.find((s) => s.id === "noite")!.seconds;
const night = (t: number) => interpolate(t, [NIGHT0 - 0.3, NIGHT0 + 0.5, NIGHT1 - 0.9, NIGHT1 + 0.2], [1, 0.3, 0.3, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const DUCK_AT = ALL_CUES.filter((c) => c.sfx === "ding.wav").map((c) => c.at);
const MUSIC = 0.72;

export const TeaserAudio = () => (
  <>
    <Audio
      src={staticFile("music/youtube-teaser.mp3")}
      volume={(f) => {
        const t = f / FPS;
        const duck = DUCK_AT.reduce((m, d) => Math.max(m, interpolate(t, [d - 0.05, d + 0.1, d + 0.9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);
        return MUSIC * (1 - 0.35 * duck) * night(t);
      }}
    />
    {ALL_CUES.map((c, i) => <Sfx key={i} at={c.at} src={c.sfx} volume={c.volume} />)}
  </>
);
