// Banner do canal do YouTube, 2560×1440, na identidade v2 (ADR 0037, 06/12/2026). Áreas do YouTube: a imagem inteira
// só aparece na TV; no computador aparece a faixa central 2560×423; a área segura (todos os aparelhos) é o centro
// 1546×423. O Ponto, o wordmark e a frase ficam na área segura; o trilho atravessa a faixa; fora dela, só a Noite.
import type React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { MONO, SERIF, useFonts } from "../../reels/kit";

export const BANNER = { w: 2560, h: 1440, strip: 423, safeW: 1546 };
const Y0 = (BANNER.h - BANNER.strip) / 2;
const NOITE = "#121310", PAPEL = "#F5F3E9", AMANHECER = "#D97757", PESSEGO = "#EDAA92", SALVIA = "#C6C7BB";

export const YoutubeBanner: React.FC<{ guides?: boolean }> = ({ guides = false }) => {
  useFonts();
  const lineY = Y0 + 318;
  const d = 260;
  const x0 = (BANNER.w - BANNER.safeW) / 2;
  return (
    <AbsoluteFill style={{ backgroundColor: NOITE, overflow: "hidden" }}>
      {/* O trilho atravessa a faixa visível; O Ponto nasce sobre ele, à esquerda da área segura. */}
      <div style={{ position: "absolute", left: 0, right: 0, top: lineY - 2, height: 4, backgroundColor: PAPEL, opacity: 0.9 }} />
      <div style={{ position: "absolute", left: x0 + 40, top: lineY - d / 2, width: d, height: d / 2, overflow: "hidden" }}>
        <div style={{ width: d, height: d, borderRadius: "50%", backgroundColor: AMANHECER }} />
      </div>
      <div style={{ position: "absolute", left: x0 + 40 + d + 90, top: Y0 + 66 }}>
        <Img src={staticFile("brand/wordmark.svg")} style={{ display: "block", width: 520 }} />
        <div style={{ marginTop: 22, fontFamily: SERIF, fontStyle: "italic", fontSize: 50, color: PESSEGO }}>Enquanto você vive, seu cofundador trabalha.</div>
      </div>
      <div style={{ position: "absolute", left: x0 + 40 + d + 90, top: lineY + 34, fontFamily: MONO, fontWeight: 500, fontSize: 26, letterSpacing: "0.14em", textTransform: "uppercase", color: SALVIA }}>
        Da ideia à empresa no ar · adremai.com
      </div>
      {guides ? (
        <>
          <div style={{ position: "absolute", left: 0, right: 0, top: Y0, height: BANNER.strip, border: "2px dashed rgba(245,243,233,0.35)" }} />
          <div style={{ position: "absolute", left: x0, width: BANNER.safeW, top: Y0, height: BANNER.strip, border: "2px dashed rgba(217,119,87,0.6)" }} />
        </>
      ) : null}
    </AbsoluteFill>
  );
};
