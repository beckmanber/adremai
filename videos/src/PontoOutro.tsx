// Assinatura da identidade v2 (manual da marca v1.1, 06/12/2026; ADR 0037): sobre a Noite, o trilho se abre do
// centro, O Ponto nasce sobre ele e o wordmark "adremai." entra embaixo, com a frase da marca em itálico Pêssego.
// Câmera sempre viva (aproximação lenta e contínua) e o ponto não para de subir: nada fica parado por mais de ~2 s.
import { AbsoluteFill, Easing, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const NOITE = "#121310";
export const PAPEL = "#F5F3E9";
export const AMANHECER = "#D97757";
export const PESSEGO = "#EDAA92";
export const SALVIA = "#C6C7BB";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const out = Easing.bezier(0.16, 1, 0.3, 1);

export const PontoOutro = ({ tagline = "Enquanto você vive, seu cofundador trabalha.", serif = "Fraunces" }: { tagline?: string | null; serif?: string }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const unit = Math.min(width, height);
  const lineY = height * 0.47;
  const d = unit * 0.36;
  const trilho = interpolate(t, [0, 1.1], [0, 1], { ...clamp, easing: out });
  // Nasce (0,3–2,2 s) e continua subindo devagar até o fim.
  const rise = interpolate(t, [0.3, 2.2], [1, 0.52], { ...clamp, easing: out }) - interpolate(t, [2.2, 6], [0, 0.08], clamp);
  const word = interpolate(t, [1.5, 2.3], [0, 1], { ...clamp, easing: out });
  const tag = interpolate(t, [2.2, 3.0], [0, 1], { ...clamp, easing: out });
  const cam = interpolate(t, [0, 6], [1, 1.05], clamp);
  return (
    <AbsoluteFill style={{ backgroundColor: NOITE }}>
      <AbsoluteFill style={{ transform: `scale(${cam})` }}>
        {/* O Ponto: recortado na linha do horizonte (só a parte de cima aparece). */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: lineY, overflow: "hidden" }}>
          <div style={{ position: "absolute", left: width / 2 - d / 2, top: lineY - d * (1 - rise), width: d, height: d, borderRadius: "50%", backgroundColor: AMANHECER }} />
        </div>
        <div style={{ position: "absolute", left: width * 0.08, right: width * 0.08, top: lineY - 2, height: 4, borderRadius: 2, backgroundColor: PAPEL, transform: `scaleX(${trilho})` }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: lineY + unit * 0.12, display: "flex", flexDirection: "column", alignItems: "center", gap: unit * 0.05 }}>
          <Img src={staticFile("brand/wordmark.svg")} style={{ width: unit * 0.56, opacity: word, transform: `translateY(${(1 - word) * 24}px)` }} />
          {tagline ? (
            <div style={{ fontFamily: serif, fontStyle: "italic", fontWeight: 400, fontSize: unit * 0.037, color: PESSEGO, opacity: tag, transform: `translateY(${(1 - tag) * 18}px)`, textAlign: "center", padding: `0 ${unit * 0.08}px` }}>
              {tagline}
            </div>
          ) : null}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
