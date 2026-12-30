import { walk, type DesignV1, type MarkupNode } from "./contract";

// Imagens do site (D41): geradas só quando o plano justifica (negócio visual). Porta com adaptadores:
//  - simulado: não gera (o site segue sem imagens);
//  - real (modelo de imagem do fornecedor): PENDENTE de autorização de gasto, teto e reserva de verba.
// Sem a imagem gerada, as referências saem do design: o layout precisa funcionar sem ela.

export type ImageRequest = { id: string; descricao: string; alt: string };
export type GeneratedImage = { id: string; mediaType: "image/webp" | "image/png" | "image/jpeg"; b64: string; alt: string };

export interface ImageProvider {
  readonly kind: "simulado" | "real";
  generate(req: ImageRequest): Promise<GeneratedImage | null>;
}

/** Tira do design as imagens que não existem (tags <img> e url(asset:…) no CSS). */
export function stripMissingImages(d: DesignV1, available: Set<string>): DesignV1 {
  const keep = (nodes: MarkupNode[]): MarkupNode[] => nodes.flatMap((n): MarkupNode[] => {
    if ("slot" in n) return [n];
    if (n.tag === "img" && !available.has((n.attrs?.src ?? "").replace(/^asset:/, ""))) return [];
    return [{ ...n, ...(n.children ? { children: keep(n.children) } : {}) }];
  });
  const css = d.css.replace(/url\(\s*['"]?asset:([a-z0-9-]+)['"]?\s*\)/g, (m, id: string) => (available.has(id) ? m : "none"));
  return { ...d, css, home: keep(d.home), chrome: { header: keep(d.chrome.header), footer: keep(d.chrome.footer) },
    assets: d.assets.filter((a) => a.kind !== "image" || available.has(a.id)) };
}

/** Ids de imagem referenciados no design (para conferir pedidos e o que precisa ser gerado). */
export function referencedImages(d: DesignV1): Set<string> {
  const ids = new Set<string>();
  walk([...d.home, ...d.chrome.header, ...d.chrome.footer], (n) => { if (n.tag === "img" && n.attrs?.src) ids.add(n.attrs.src.replace(/^asset:/, "")); });
  for (const m of d.css.matchAll(/url\(\s*['"]?asset:([a-z0-9-]+)/g)) ids.add(m[1]);
  return ids;
}
