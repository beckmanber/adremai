// Vídeo do YouTube "o gargalo é você" (29/11/2026): escalabilidade, mesma estética e ritmo (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-30-video-youtube-anuncios-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { AnunciosAudio } from "./audio";
import { Abertura } from "./scenes/abertura";
import { Criativos } from "./scenes/criativos";
import { Montagem } from "./scenes/montagem";
import { Noite } from "./scenes/noite";
import { PedidoAds, ResumoAds } from "./scenes/pedidos";
import { Testes } from "./scenes/testes";
import { type AdsId, SCENES, startOf, TOTAL_SECONDS } from "./timeline";

export const ANUNCIOS_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<AdsId, React.FC> = { abertura: Abertura, pedido: PedidoAds, criativos: Criativos, testes: Testes, noite: Noite, resumo: ResumoAds, montagem: Montagem, fecho: Fecho };

export const YoutubeAnuncios: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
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
      {withAudio ? <AnunciosAudio /> : null}
    </AbsoluteFill>
  );
};
