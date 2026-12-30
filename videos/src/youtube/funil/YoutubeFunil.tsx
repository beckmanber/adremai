// Vídeo do YouTube "o gargalo é você" (29/11/2026): escalabilidade, mesma estética e ritmo (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-29-video-youtube-funil-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { FunilAudio } from "./audio";
import { Abertura } from "./scenes/abertura";
import { Fundo } from "./scenes/fundo";
import { Meio } from "./scenes/meio";
import { Montagem } from "./scenes/montagem";
import { Noite } from "./scenes/noite";
import { Painel } from "./scenes/painel";
import { Topo } from "./scenes/topo";
import { type FunilId, SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const FUNIL_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<FunilId, React.FC> = { abertura: Abertura, montagem: Montagem, topo: Topo, meio: Meio, fundo: Fundo, noite: Noite, painel: Painel, fecho: Fecho };

export const YoutubeFunil: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: C.dark }}>
      {SCENES.map((s) => {
        const Scene = SCENE[s.id];
        return (
          <Sequence key={s.id} name={s.id} from={Math.round(startOf(s.id) * FPS)} durationInFrames={Math.round(s.seconds * FPS)}>
            <Scene />
          </Sequence>
        );
      })}
      {withAudio ? <FunilAudio /> : null}
    </AbsoluteFill>
  );
};
