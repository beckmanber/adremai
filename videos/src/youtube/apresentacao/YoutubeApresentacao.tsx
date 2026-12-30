// Vídeo longo narrado "Eu sou o Adremai" (30/11/2026): narração do Adremai (voz Marcelo Costa, ElevenLabs) com o
// roteiro aprovado pelo fundador (docs/growth/youtube/roteiros/apresentacao-5min.md). Refeito a pedido do fundador
// ("o vídeo não condiz com a fala"): um capítulo desenhado para a fala, cada elemento entra na palavra correspondente
// (timeline.ts → cue). Refeito de novo em 01/12 no estilo das referências do canal do Claude: painel do Adremai em tela cheia, cursor com nome e cartões de título; sem balanço de câmera. `captions`: legenda na tela; o .srt sai do teste com EXPORT_SRT=1.
import { Audio } from "@remotion/media";
import type React from "react";
import { AbsoluteFill, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { useFonts } from "../../reels/kit";
import { C, FPS } from "../theme";
import { Captions } from "./captions";
import { Cap1, Cap2 } from "./chapters/c1c2";
import { Cap3 } from "./chapters/c3";
import { Cap4, Cap5 } from "./chapters/c4c5";
import { Cap6, Cap7, Cap8 } from "./chapters/c6c8";
import { shotAt } from "./shots";
import { ALL_PARAS, CHAPTERS, TOTAL_SECONDS } from "./timeline";

export const APRESENTACAO_FRAMES = Math.round(TOTAL_SECONDS * FPS);
const CAPS: React.FC[] = [Cap1, Cap2, Cap3, Cap4, Cap5, Cap6, Cap7, Cap8];

/** Câmera da tomada: avança devagar num sentido só (ver shots.ts). */
const Shot = ({ n, D, children }: { n: number; D: number; children: React.ReactNode }) => {
  const { s, x } = shotAt(n, useCurrentFrame() / FPS, D);
  // A escala sempre cobre o deslocamento: nenhuma borda do fundo aparece.
  const cover = Math.max(s, 1 + (2 * Math.abs(x)) / 1920 + 0.002);
  return <AbsoluteFill style={{ transform: `translateX(${x}px) scale(${cover})` }}>{children}</AbsoluteFill>;
};

/** Trilha baixa por baixo da voz: um pouco mais alta nos respiros. */
const musicVolume = (f: number) => {
  const t = f / FPS;
  const speaking = ALL_PARAS.some((p) => t >= p.at - 0.3 && t <= p.at + p.duration + 0.3);
  const fadeOut = interpolate(t, [TOTAL_SECONDS - 4, TOTAL_SECONDS], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (speaking ? 0.11 : 0.22) * fadeOut;
};

export const YoutubeApresentacao: React.FC<{ captions?: boolean; withAudio?: boolean }> = ({ captions = false, withAudio = true }) => {
  useFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: C.paper }}>
      {CHAPTERS.map((ch, i) => {
        const Cap = CAPS[i];
        return <Sequence key={ch.n} name={`${ch.n}·${ch.title}`} from={Math.round(ch.start * FPS)} durationInFrames={Math.round(ch.seconds * FPS)}><Shot n={ch.n} D={ch.seconds}><Cap /></Shot></Sequence>;
      })}
      {captions ? <Captions /> : null}
      {withAudio ? (
        <>
          <Audio src={staticFile("music/youtube-apresentacao.mp3")} volume={musicVolume} />
          {ALL_PARAS.map((p) => (
            <Sequence key={p.file} from={Math.round(p.at * FPS)} layout="none">
              <Audio src={staticFile(`narracao/apresentacao/${p.file}`)} volume={1} />
            </Sequence>
          ))}
        </>
      ) : null}
    </AbsoluteFill>
  );
};
