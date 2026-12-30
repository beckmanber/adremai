// Regras puras do carrossel no kit visual v3 (fundador, 07/12/2026): uma capa editorial + miolo suíço.
// Kit em "Marca e Conteúdo/Redes sociais/Carrossels/Adremai_Kit_Visual_v3" (capas.json, layouts.json, manual).
import type { CarouselSlide } from "../../../src/lib/content/carousel";

export const NOITE = "#121310";
export const PAPEL = "#F5F3E9";
export const AMANHECER = "#D97757";
export type Fundo = typeof NOITE | typeof PAPEL | typeof AMANHECER;

/** Área de texto de cada capa (09_Especificacoes/capas.json), no canvas 1080×1350. */
export const CAPAS: Record<number, { x: number; tagY: number; titleY: number; titleSize: number; titleLead: number; bodyY: number; bodySize: number; width: number; color: string }> = {
  1: { x: 400, tagY: 158, titleY: 216, titleSize: 96, titleLead: 102, bodyY: 445, bodySize: 28, width: 608, color: NOITE },
  2: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: NOITE },
  3: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: PAPEL },
  4: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: NOITE },
  5: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: NOITE },
  6: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: PAPEL },
  7: { x: 72, tagY: 67, titleY: 186, titleSize: 103, titleLead: 111, bodyY: 458, bodySize: 33, width: 850, color: NOITE },
};

export const capaValida = (n: number | undefined) => (n && CAPAS[n] ? n : 7);

const BASE: Record<CarouselSlide["kind"], Fundo> = {
  gancho: PAPEL, problema: NOITE, lista: NOITE, passos: PAPEL, afirmacao: AMANHECER, fechamento: PAPEL,
};

/**
 * Fundo de cada tela do miolo (índice 0 = capa, que é a gravura e fica `null`). Noite e Papel são os fundos
 * principais; Amanhecer entra no máximo uma vez, como fundo plano com texto em Noite. Vizinhos iguais trocam
 * entre Noite e Papel; o fechamento é sempre Papel.
 */
export function planoDeFundos(slides: CarouselSlide[]): (Fundo | null)[] {
  const out: (Fundo | null)[] = [null];
  let amanhecer = false;
  for (let i = 1; i < slides.length; i++) {
    const kind = slides[i].kind;
    let bg: Fundo = BASE[kind];
    if (bg === AMANHECER && (amanhecer || i === slides.length - 1)) bg = PAPEL;
    const prev = out[i - 1];
    if (kind !== "fechamento" && bg === prev) bg = bg === NOITE ? PAPEL : NOITE;
    if (bg === AMANHECER) amanhecer = true;
    out.push(bg);
  }
  return out;
}

/**
 * Corpo do título que cabe na largura sem comprimir letras (manual p. 6: ajustar quebras antes de reduzir).
 * Fraunces 400 ocupa ~0,5 em por caractere; o fator 0,52 deixa folga. Nunca acima do máximo do layout.
 */
export function tamanhoQueCabe(linhas: string[], largura: number, max: number, min = 56, emPorChar = 0.52): number {
  const maior = Math.max(1, ...linhas.map((l) => l.length));
  return Math.max(min, Math.min(max, Math.floor(largura / (maior * emPorChar))));
}

/** Índices pequenos: terracota só sobre Noite (manual p. 5 evita Amanhecer em texto pequeno sobre Papel). */
export const corDoIndice = (bg: Fundo) => (bg === NOITE ? AMANHECER : bg === PAPEL ? NOITE : NOITE);
export const corDoTexto = (bg: Fundo) => (bg === NOITE ? PAPEL : NOITE);
