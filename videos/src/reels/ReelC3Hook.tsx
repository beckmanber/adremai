// Reel C3 com gancho: um cartão de frase antes do vídeo, que entra depois sem nenhuma alteração.
import { AbsoluteFill, interpolate, Sequence, useVideoConfig } from "remotion";
import { Grain, INK, PAPER, SERIF, Sfx, useFonts, useSeconds } from "./kit";
import { REEL_C3_SECONDS, ReelC3, Wave } from "./ReelC3";

const HOOK_SECONDS = 2.5;

export type ReelC3HookProps = {
  /** Frase do gancho, uma string por linha. */
  lines: string[];
};

const STAGGER = 0.022;
const OUT_AT = 1.95;

const HookCard = ({ lines }: ReelC3HookProps) => {
  useFonts();
  const t = useSeconds();
  // Cada linha começa quando a anterior termina de se formar.
  const starts = lines.reduce<number[]>((acc, _, k) => [...acc, k === 0 ? 0.15 : acc[k - 1] + lines[k - 1].length * STAGGER * 0.7], []);
  return (
    <AbsoluteFill
      style={{
        backgroundColor: PAPER,
        justifyContent: "center",
        alignItems: "center",
        // Aproximação lenta para o cartão nunca ficar parado.
        scale: interpolate(t, [0, HOOK_SECONDS], [1, 1.04]),
      }}
    >
      <div style={{ fontFamily: SERIF, fontSize: 90, lineHeight: "112px", color: INK, textAlign: "center", translate: "0px -60px" }}>
        {lines.map((line, k) => (
          <div key={line} style={{ whiteSpace: "nowrap" }}>
            <Wave text={line} u={t} inAt={starts[k]} outAt={OUT_AT + k * 0.06} stagger={STAGGER} />
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

/** Teclas discretas acompanhando as letras que se formam. */
const HookSound = ({ lines }: ReelC3HookProps) => {
  const sounds: React.ReactNode[] = [];
  let at = 0.15;
  lines.forEach((line, k) => {
    for (let c = 0; c < line.length; c += 2) {
      if (line[c] !== " ") sounds.push(<Sfx key={`${k}-${c}`} at={at + c * STAGGER} src={`key-${(c % 3) + 1}.wav`} volume={0.28} />);
    }
    // O ponto final laranja ganha uma nota.
    if (k === lines.length - 1) sounds.push(<Sfx key="ponto" at={at + (line.length - 1) * STAGGER + 0.1} src="pop-low.wav" volume={0.55} />);
    at += line.length * STAGGER * 0.7;
  });
  return <>{sounds}</>;
};

export const ReelC3Hook = ({ lines }: ReelC3HookProps) => {
  const { fps } = useVideoConfig();
  const hookFrames = Math.round(HOOK_SECONDS * fps);
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <Sequence durationInFrames={hookFrames} name="Gancho">
        <HookCard lines={lines} />
        <HookSound lines={lines} />
        <Grain />
      </Sequence>
      <Sequence from={hookFrames} name="Reel C3 (sem alteração)">
        <ReelC3 />
      </Sequence>
    </AbsoluteFill>
  );
};

export const REEL_C3_HOOK_SECONDS = HOOK_SECONDS + REEL_C3_SECONDS;
