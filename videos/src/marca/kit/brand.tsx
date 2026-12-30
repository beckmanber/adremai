import { createContext, useContext } from "react";

// Kit neutro do gerador de vídeos (design de 11/12/2026). Autocontido: só importa react e remotion, porque
// é copiado para a sandbox junto com a composição. A marca chega pelas props e é a ÚNICA fonte de cor e
// fonte; componentes recebem PAPEL, nunca cor. Mesmo formato de src/lib/video/brand.ts (VideoBrand).

export type VideoBrand = {
  cores: { fundo: string; texto: string; primaria: string; destaque: string; suave: string; escuro?: { fundo: string; texto: string } };
  fonteTitulo: string;
  fonteTexto: string;
  raioPx: number;
  simboloSvg: string;
  nome: string;
  siteUrl: string | null;
};

/** Fonte embalada no pacote (public/fonts/<file>). */
export type KitFont = { family: string; file: string; weight: string; style: string };
/** Palavra falada com tempo, em segundos do vídeo (vem da narração). */
export type TimedWord = { text: string; at: number; end: number };
export type VideoTimeline = { duration: number; words: TimedWord[]; audio: string | null };
export type VideoProps = { brand: VideoBrand; timeline: VideoTimeline; fonts: KitFont[]; images: string[] };

export type Papel = "fundo" | "texto" | "primaria" | "destaque" | "suave";
export type Tema = "claro" | "escuro";

const Ctx = createContext<VideoProps | null>(null);
export const BrandProvider = Ctx.Provider;

export function useVideo(): VideoProps {
  const v = useContext(Ctx);
  if (!v) throw new Error("kit fora do <Stage>");
  return v;
}
export const useBrand = (): VideoBrand => useVideo().brand;

/** Cor de um papel no tema. No escuro, fundo e texto vêm do tema escuro da marca; sem ele, invertem. */
export function cor(b: VideoBrand, papel: Papel, tema: Tema = "claro"): string {
  if (tema === "escuro") {
    const e = b.cores.escuro;
    if (papel === "fundo") return e?.fundo ?? b.cores.texto;
    if (papel === "texto") return e?.texto ?? b.cores.fundo;
  }
  return b.cores[papel];
}

export const fonteTitulo = (b: VideoBrand) => `"${b.fonteTitulo}", sans-serif`;
export const fonteTexto = (b: VideoBrand) => `"${b.fonteTexto}", sans-serif`;
