import { createHash } from "node:crypto";
import { sanitizeSvg } from "../agents/creation/brand";
import type { MarcaReadT } from "../agents/creation/contracts/marca";
import { tokensFromBrand } from "../design/tokens";

// Marca do vídeo (gerador de vídeos, design de 11/12/2026). Montada pelo CÓDIGO a partir da marca aceita,
// como os tokens do site (D41): o diretor de vídeo nunca escolhe cor nem fonte, só papéis. Papel ausente cai
// num papel existente, nunca numa cor inventada.

export type VideoBrand = {
  cores: { fundo: string; texto: string; primaria: string; destaque: string; suave: string; escuro?: { fundo: string; texto: string } };
  fonteTitulo: string;
  fonteTexto: string;
  raioPx: number;
  simboloSvg: string;
  nome: string;
  siteUrl: string | null;
};

/** Texto que estourou a tela ou a área segura, medido pelo kit durante o render. */
export type OverflowReport = { frame: number; element: string; overflowPx: number }[];

export function videoBrandFrom(m: MarcaReadT, company: { nome: string; siteUrl: string | null }): VideoBrand {
  const t = tokensFromBrand(m);
  const c = t.cores;
  const primaria = c.primaria ?? c.texto;
  if (!c.fundo || !c.texto || !primaria) throw new Error("marca sem fundo, texto ou primária");
  const svg = sanitizeSvg(m.simbolo.svg);
  if (!svg.ok) throw new Error(`símbolo recusado: ${svg.error}`);
  return {
    cores: {
      fundo: c.fundo,
      texto: c.texto,
      primaria,
      destaque: c.destaque ?? primaria,
      suave: c.suave ?? c.texto,
      ...(c["escuro-fundo"] && c["escuro-texto"] ? { escuro: { fundo: c["escuro-fundo"], texto: c["escuro-texto"] } } : {}),
    },
    fonteTitulo: t.fonte_titulo,
    fonteTexto: t.fonte_texto,
    raioPx: t.raio_px,
    simboloSvg: svg.svg,
    nome: company.nome,
    siteUrl: company.siteUrl,
  };
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}

export const brandHash = (b: VideoBrand): string => createHash("sha256").update(canonical(b)).digest("hex");
