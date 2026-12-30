// Vídeo concept do YouTube "dores do founder" (29/11/2026): mesma estética do teaser (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-29-video-youtube-dores-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { DoresAudio } from "./audio";
import { Assinaturas } from "./scenes/assinaturas";
import { Caos } from "./scenes/caos";
import { Escala } from "./scenes/escala";
import { Estrategista } from "./scenes/estrategista";
import { Plataformas } from "./scenes/plataformas";
import { Resumo } from "./scenes/resumo";
import { UmLugar } from "./scenes/umLugar";
import { type DorId, SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const DORES_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<DorId, React.FC> = { caos: Caos, umLugar: UmLugar, assinaturas: Assinaturas, plataformas: Plataformas, escala: Escala, estrategista: Estrategista, resumo: Resumo, fecho: Fecho };

export const YoutubeDores: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper }}>
      {SCENES.map((s) => {
        const Scene = SCENE[s.id];
        return (
          <Sequence key={s.id} name={s.id} from={Math.round(startOf(s.id) * FPS)} durationInFrames={Math.round(s.seconds * FPS)}>
            <Scene />
          </Sequence>
        );
      })}
      {withAudio ? <DoresAudio /> : null}
    </AbsoluteFill>
  );
};
