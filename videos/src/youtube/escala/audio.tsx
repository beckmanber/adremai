// Áudio do vídeo "o gargalo é você": trilha (videos/public/music/youtube-escala.mp3) e efeitos de cada cena.
import { Audio } from "@remotion/media";
import { interpolate, staticFile } from "remotion";
import { Sfx } from "../../reels/kit";
import type { Cue } from "../kit";
import { cues as fecho } from "../scenes/fecho";
import { FPS } from "../theme";
import { cues as abre } from "./scenes/abre";
import { cues as conteudo } from "./scenes/conteudo";
import { cues as gargalo } from "./scenes/gargalo";
import { cues as noite } from "./scenes/noite";
import { cues as portfolio } from "./scenes/portfolio";
import { cues as site } from "./scenes/site";
import { cues as vendas } from "./scenes/vendas";
import { type EscalaId, SCENES, startOf } from "./timeline";

const BY_SCENE: Record<EscalaId, Cue[]> = { gargalo, abre, conteudo, vendas, site, noite, portfolio, fecho };

export const ALL_CUES = (Object.keys(BY_SCENE) as EscalaId[])
  .flatMap((id) => BY_SCENE[id].map((c) => ({ at: startOf(id) + c.t, sfx: c.sfx, volume: c.volume ?? 1 })))
  .sort((a, b) => a.at - b.at);

/** Noite: a música baixa e volta (a trilha não tem pausa nesse ponto). */
const NIGHT0 = startOf("noite");
const NIGHT1 = NIGHT0 + SCENES.find((s) => s.id === "noite")!.seconds;
const night = (t: number) => interpolate(t, [NIGHT0 - 0.3, NIGHT0 + 0.5, NIGHT1 - 0.9, NIGHT1 + 0.2], [1, 0.3, 0.3, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

const DUCK_AT = ALL_CUES.filter((c) => c.sfx === "ding.wav").map((c) => c.at);

export const EscalaAudio = () => (
  <>
    <Audio
      src={staticFile("music/youtube-escala.mp3")}
      volume={(f) => {
        const t = f / FPS;
        const duck = DUCK_AT.reduce((m, d) => Math.max(m, interpolate(t, [d - 0.05, d + 0.1, d + 0.9], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })), 0);
        return 0.72 * (1 - 0.35 * duck) * night(t);
      }}
    />
    {ALL_CUES.map((c, i) => <Sfx key={i} at={c.at} src={c.sfx} volume={c.volume} />)}
  </>
);
