import { useVideoConfig } from "remotion";
import { cor, useBrand, type Papel, type Tema } from "./brand";

export type Pt = [number, number];

/** Caminho suave pelos pontos (Catmull-Rom). */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return "";
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C ${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6}, ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6}, ${p2[0]} ${p2[1]}`;
  }
  return d;
}

/** Traço que se desenha (progress 0 → 1), na cor de um papel da marca. */
export const DrawLine = ({ d, progress, papel = "primaria", tema = "claro", width = 8 }: { d: string; progress: number; papel?: Papel; tema?: Tema; width?: number }) => {
  const b = useBrand();
  const { width: w, height: h } = useVideoConfig();
  if (progress <= 0) return null;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
      <path d={d} pathLength={1} fill="none" stroke={cor(b, papel, tema)} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"
        strokeDasharray="1 1" strokeDashoffset={1 - Math.min(1, progress)} />
    </svg>
  );
};

/** Barra que cresce (régua, divisória, marcador). */
export const Rule = ({ progress, top, left, width, thickness = 10, papel = "destaque", tema = "claro" }: {
  progress: number; top: number; left: number; width: number; thickness?: number; papel?: Papel; tema?: Tema;
}) => {
  const b = useBrand();
  return <div style={{ position: "absolute", top, left, height: thickness, width: width * Math.max(0, Math.min(1, progress)), backgroundColor: cor(b, papel, tema),
    borderRadius: thickness / 2 }} />;
};
