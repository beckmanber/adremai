import type React from "react";
import { Img, staticFile } from "remotion";

// Peças da marca usadas por mais de uma composição (reel, carrossel, story, YouTube). Identidade v2 (ADR 0037,
// 06/12/2026): O Ponto (círculo Amanhecer nascendo sobre o trilho Papel) e o wordmark "adremai." em Fraunces.
// Os dois vivem sobre a Noite (o selo `logoChip` é Noite); o trilho Papel some sobre fundo claro.

const NOITE = "#121310";

/** O Ponto (vetor aprovado, 840×372) no próprio selo Noite: o trilho Papel some em fundo claro. `width` = largura do selo. */
export const OfficialSymbol = ({ width, style }: { width: number; style?: React.CSSProperties }) => (
  <div style={{ display: "inline-block", backgroundColor: NOITE, borderRadius: width * 0.14, padding: `${width * 0.16}px ${width * 0.12}px ${width * 0.12}px`, lineHeight: 0, ...style }}>
    <Img src={staticFile("brand/ponto.svg")} style={{ display: "block", width: width * 0.76, height: (width * 0.76 * 372) / 840 }} />
  </div>
);

/** Wordmark "adremai." (Papel, ponto Amanhecer) no próprio selo Noite. `width` = largura do selo. */
export const OfficialLogotype = ({ width }: { width: number }) => (
  <div style={{ display: "inline-block", backgroundColor: NOITE, borderRadius: width * 0.06, padding: `${width * 0.07}px ${width * 0.09}px`, lineHeight: 0 }}>
    <Img src={staticFile("brand/wordmark.svg")} style={{ display: "block", width: width * 0.82, height: (width * 0.82 * 1662) / 6808 }} />
  </div>
);

/** Linhas do título; o trecho `accent` ganha o sublinhado grosso na cor `mark`. */
export const AccentLines = ({ lines, accent, mark }: { lines: string[]; accent?: string; mark: string }) => (
  <>
    {lines.map((l, i) => {
      const at = accent ? l.indexOf(accent) : -1;
      if (at < 0) return <div key={i}>{l}</div>;
      return (
        <div key={i}>
          {l.slice(0, at)}
          <span style={{ backgroundImage: `linear-gradient(${mark}, ${mark})`, backgroundSize: "100% 0.12em", backgroundPosition: "0 92%", backgroundRepeat: "no-repeat" }}>{accent}</span>
          {l.slice(at + accent!.length)}
        </div>
      );
    })}
  </>
);
