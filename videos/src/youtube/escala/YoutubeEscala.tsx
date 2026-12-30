// Vídeo do YouTube "o gargalo é você" (29/11/2026): escalabilidade, mesma estética e ritmo (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-29-video-youtube-escala-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { EscalaAudio } from "./audio";
import { Abre } from "./scenes/abre";
import { Conteudo } from "./scenes/conteudo";
import { Gargalo } from "./scenes/gargalo";
import { Noite } from "./scenes/noite";
import { Portfolio } from "./scenes/portfolio";
import { Site } from "./scenes/site";
import { Vendas } from "./scenes/vendas";
import { type EscalaId, SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const ESCALA_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<EscalaId, React.FC> = { gargalo: Gargalo, abre: Abre, conteudo: Conteudo, vendas: Vendas, site: Site, noite: Noite, portfolio: Portfolio, fecho: Fecho };

export const YoutubeEscala: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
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
      {withAudio ? <EscalaAudio /> : null}
    </AbsoluteFill>
  );
};
