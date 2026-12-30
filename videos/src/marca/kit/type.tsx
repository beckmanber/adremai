import { useRef, type CSSProperties } from "react";
import { cor, fonteTexto, fonteTitulo, useBrand, type Papel, type Tema } from "./brand";
import { expoOut, lerp, prog, useSeconds } from "./motion";
import { SAFE, useOverflowProbe } from "./stage";

export type Entrada = "subir" | "mascara" | "slam";

/** Título cinético: cada palavra entra em sequência. Tamanho em px; a marca decide a fonte. */
export const KineticTitle = ({ text, start, size, papel = "texto", tema = "claro", entrada = "subir", stagger = 0.065, top, left = SAFE.left,
  width = SAFE.right - SAFE.left, enfase, papelEnfase = "destaque", peso = 700, sair, style }: {
  text: string; start: number; size: number; papel?: Papel; tema?: Tema; entrada?: Entrada; stagger?: number; top: number; left?: number;
  width?: number; enfase?: string[]; papelEnfase?: Papel; peso?: number; sair?: number; style?: CSSProperties;
}) => {
  const b = useBrand();
  const t = useSeconds();
  const ref = useRef<HTMLDivElement>(null);
  useOverflowProbe(ref, `titulo:${text.slice(0, 40)}`);
  const out = sair === undefined ? 0 : prog(t, sair, 0.35);
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <div ref={ref} style={{ position: "absolute", top, left, width, fontFamily: fonteTitulo(b), fontSize: size, fontWeight: peso, lineHeight: 1.04,
      letterSpacing: "-0.02em", color: cor(b, papel, tema), opacity: 1 - out, ...style }}>
      {words.map((w, i) => {
        const k = prog(t, start + i * stagger, entrada === "slam" ? 0.22 : 0.55, expoOut);
        const clean = w.replace(/[.,!?;:]$/, "");
        const color = enfase?.includes(clean) ? cor(b, papelEnfase, tema) : undefined;
        const motion: CSSProperties = entrada === "subir" ? { transform: `translateY(${lerp(0.6, 0, k)}em)`, opacity: k }
          : entrada === "slam" ? { transform: `scale(${lerp(1.25, 1, k)})`, opacity: k > 0 ? 1 : 0 }
          : { clipPath: `inset(0 ${100 - k * 100}% 0 0)` };
        return (
          <span key={i} style={{ display: "inline-block", overflow: entrada === "subir" ? "hidden" : undefined, verticalAlign: "top", marginRight: "0.25em" }}>
            <span style={{ display: "inline-block", color, ...motion }}>{w}</span>
          </span>
        );
      })}
    </div>
  );
};

/** Texto corrido de apoio, que entra de uma vez. */
export const Body = ({ text, start, size = 44, papel = "suave", tema = "claro", top, left = SAFE.left, width = SAFE.right - SAFE.left, style }: {
  text: string; start: number; size?: number; papel?: Papel; tema?: Tema; top: number; left?: number; width?: number; style?: CSSProperties;
}) => {
  const b = useBrand();
  const t = useSeconds();
  const ref = useRef<HTMLDivElement>(null);
  useOverflowProbe(ref, `texto:${text.slice(0, 40)}`);
  const k = prog(t, start, 0.5);
  return (
    <div ref={ref} style={{ position: "absolute", top, left, width, fontFamily: fonteTexto(b), fontSize: size, lineHeight: 1.3, color: cor(b, papel, tema),
      opacity: k, transform: `translateY(${lerp(24, 0, k)}px)`, ...style }}>{text}</div>
  );
};

/** Rótulo pequeno em caixa alta (kicker). */
export const Label = ({ text, start, top, left = SAFE.left, papel = "primaria", tema = "claro" }: {
  text: string; start: number; top: number; left?: number; papel?: Papel; tema?: Tema;
}) => {
  const b = useBrand();
  const t = useSeconds();
  const ref = useRef<HTMLDivElement>(null);
  useOverflowProbe(ref, `rotulo:${text.slice(0, 40)}`);
  const k = prog(t, start, 0.4);
  return (
    <div ref={ref} style={{ position: "absolute", top, left, fontFamily: fonteTexto(b), fontSize: 30, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase",
      color: cor(b, papel, tema), opacity: k }}>{text}</div>
  );
};
