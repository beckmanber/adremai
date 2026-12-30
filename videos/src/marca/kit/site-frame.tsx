import { Img, staticFile } from "remotion";
import { cor, useBrand, type Tema } from "./brand";
import { lerp, prog, suave, useSeconds } from "./motion";

/** Print do site da própria empresa (public/img/<file>) numa moldura com o raio da marca, rolando devagar. */
export const SiteFrame = ({ file, start, top = 420, left = 90, width = 900, height = 1100, scroll = 0.25, dur = 4, tema = "claro" }: {
  file: string; start: number; top?: number; left?: number; width?: number; height?: number; scroll?: number; dur?: number; tema?: Tema;
}) => {
  const b = useBrand();
  const t = useSeconds();
  const k = prog(t, start, 0.6);
  const s = prog(t, start + 0.4, dur, suave);
  return (
    <div style={{ position: "absolute", top: top + lerp(60, 0, k), left, width, height, opacity: k, borderRadius: b.raioPx * 2, overflow: "hidden",
      border: `3px solid ${cor(b, "texto", tema)}` }}>
      <Img src={staticFile(`img/${file}`)} style={{ width: "100%", transform: `translateY(${-s * scroll * 100}%)` }} />
    </div>
  );
};
