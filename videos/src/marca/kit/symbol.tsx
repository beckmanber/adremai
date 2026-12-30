import { Img } from "remotion";
import { useBrand } from "./brand";
import { expoOut, lerp, prog, useSeconds } from "./motion";

/** Símbolo da marca (SVG já validado e reescrito pelo servidor), como imagem: nunca injeta HTML. */
export const BrandSymbol = ({ size, top, left, start = 0 }: { size: number; top: number; left: number; start?: number }) => {
  const b = useBrand();
  const k = prog(useSeconds(), start, 0.6, expoOut);
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(b.simboloSvg)}`;
  return <Img src={src} style={{ position: "absolute", top, left, width: size, height: size, opacity: k, transform: `scale(${lerp(0.8, 1, k)})` }} />;
};
