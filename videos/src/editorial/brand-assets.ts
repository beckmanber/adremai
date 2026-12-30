// Logos OFICIAIS da identidade v1: cópia exata de "Marca e Conteúdo/Identidade visual/Antiga (v1)/Logos" (nada redesenhado).
// Caixas medidas dos próprios SVGs (coordenadas absolutas do viewBox; grupos "letras" e "ponto-e-respingos").
import type { OfficialLogo } from "../LogoIntro";
import symbolSvg from "./logos/Adremai-Logo-Simbolo.svg";
import logotypeSvg from "./logos/Adremai-Logo-Nome.svg";

export const SYMBOL = {
  src: symbolSvg as string,
  size: [5328, 5322] as [number, number],
  /** Conjunto visível (letras, ponto, respingos e sombras). */
  visible: [730, 1736, 4597, 3588] as [number, number, number, number],
  /** Centro e diâmetro do ponto laranja. */
  dot: { cx: 3327, cy: 3116, d: 558 },
};

export const LOGOTYPE: OfficialLogo = {
  src: logotypeSvg as string,
  size: [5352, 5370],
  letters: [609, 1985, 4423, 2739],
};
