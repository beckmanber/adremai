import { useRef } from "react";
import { cor, fonteTexto, fonteTitulo, useBrand, type Tema } from "./brand";
import { expoOut, lerp, prog, useSeconds } from "./motion";
import { SAFE, useOverflowProbe } from "./stage";
import { BrandSymbol } from "./symbol";

/** Fecho: símbolo, nome da empresa e o site, centrados. */
export const Closer = ({ start, tema = "escuro" }: { start: number; tema?: Tema }) => {
  const b = useBrand();
  const t = useSeconds();
  const ref = useRef<HTMLDivElement>(null);
  useOverflowProbe(ref, "fecho");
  const k = prog(t, start + 0.3, 0.6, expoOut);
  const site = b.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <>
      <BrandSymbol size={200} top={700} left={440} start={start} />
      <div ref={ref} style={{ position: "absolute", top: 940, left: SAFE.left, width: SAFE.right - SAFE.left, textAlign: "center", opacity: k,
        transform: `translateY(${lerp(30, 0, k)}px)` }}>
        <div style={{ fontFamily: fonteTitulo(b), fontSize: 96, fontWeight: 700, color: cor(b, "texto", tema) }}>{b.nome}</div>
        {site && <div style={{ fontFamily: fonteTexto(b), fontSize: 40, marginTop: 24, color: cor(b, "texto", tema), opacity: 0.75 }}>{site}</div>}
      </div>
    </>
  );
};
