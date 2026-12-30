import { useRef } from "react";
import { cor, fonteTexto, useBrand, useVideo, type Tema } from "./brand";
import { useSeconds } from "./motion";
import { SAFE, useOverflowProbe } from "./stage";

/** Legenda integrada, sempre na mesma posição, sincronizada pela narração. `visivel=false` quando a tela já mostra a fala. */
export const Caption = ({ tema = "claro", visivel = true, janela = 4 }: { tema?: Tema; visivel?: boolean; janela?: number }) => {
  const b = useBrand();
  const { timeline } = useVideo();
  const t = useSeconds();
  const ref = useRef<HTMLDivElement>(null);
  useOverflowProbe(ref, "legenda");
  const i = timeline.words.findIndex((w) => t >= w.at && t < w.end + 0.15);
  if (!visivel || i < 0) return null;
  const from = Math.floor(i / janela) * janela;
  const words = timeline.words.slice(from, from + janela);
  return (
    <div ref={ref} style={{ position: "absolute", top: SAFE.bottom - 170, left: SAFE.left, width: SAFE.right - SAFE.left, fontFamily: fonteTexto(b), fontSize: 46,
      fontWeight: 600, lineHeight: 1.2, color: cor(b, "texto", tema) }}>
      {words.map((w, k) => <span key={k} style={{ opacity: from + k <= i ? 1 : 0.35 }}>{w.text} </span>)}
    </div>
  );
};
