// Vídeo do YouTube "o gargalo é você" (29/11/2026): escalabilidade, mesma estética e ritmo (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-29-video-youtube-tempo-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { TempoAudio } from "./audio";
import { Abertura } from "./scenes/abertura";
import { Divisao } from "./scenes/divisao";
import { Importa } from "./scenes/importa";
import { Manha } from "./scenes/manha";
import { Noite } from "./scenes/noite";
import { Soma } from "./scenes/soma";
import { Tarde } from "./scenes/tarde";
import { type TempoId, SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const TEMPO_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<TempoId, React.FC> = { abertura: Abertura, divisao: Divisao, manha: Manha, tarde: Tarde, noite: Noite, soma: Soma, importa: Importa, fecho: Fecho };

export const YoutubeTempo: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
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
      {withAudio ? <TempoAudio /> : null}
    </AbsoluteFill>
  );
};
