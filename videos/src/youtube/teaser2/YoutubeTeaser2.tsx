// Vídeo do YouTube "o gargalo é você" (29/11/2026): escalabilidade, mesma estética e ritmo (docs/growth/youtube/ESTETICA-TEASER.md).
// Spec: docs/superpowers/specs/2026-11-30-video-youtube-teaser2-design.md
import type React from "react";
import { AbsoluteFill, Sequence } from "remotion";
import { useFonts } from "../../reels/kit";
import { Fecho } from "../scenes/fecho";
import { C, FPS } from "../theme";
import { Teaser2Audio } from "./audio";
import { Abertura } from "./scenes/abertura";
import { Montagem } from "./scenes/montagem";
import { Noite } from "./scenes/noite";
import { PedidoClientes, PedidoPost, PedidoSemana, PedidoSite } from "./scenes/pedidos";
import { SCENES, startOf, type T2Id, TOTAL_SECONDS } from "./timeline";

export const TEASER2_DURATION_FRAMES = Math.round(TOTAL_SECONDS * FPS);

const SCENE: Record<T2Id, React.FC> = { abertura: Abertura, site: PedidoSite, clientes: PedidoClientes, post: PedidoPost, semana: PedidoSemana, noite: Noite, montagem: Montagem, fecho: Fecho };

export const YoutubeTeaser2: React.FC<{ withAudio?: boolean }> = ({ withAudio = true }) => {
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
      {withAudio ? <Teaser2Audio /> : null}
    </AbsoluteFill>
  );
};
