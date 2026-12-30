// Teaser do YouTube (29/11/2026): paleta do painel do Adremai (papel neutro, ember, oliva da landing) e escuro
// só em respiros. Nada de creme quente nem do coral #D97757, para não lembrar outra identidade.
import { SANS as BRAND_SANS, SERIF as BRAND_SERIF } from "../LogoIntro";

export const C = {
  paper: "#f7f7f3",
  card: "#ffffff",
  sunken: "#eeefea",
  line: "#dddfd7",
  lineStrong: "#bcc0b5",
  ink: "#191b18",
  inkSoft: "#464b43",
  muted: "#666b63",
  ember: "#bd6246",
  emberStrong: "#93432d",
  emberTint: "#fae9e0",
  copper: "#e49979",
  olive: "#465238",
  oliveTint: "#e4e8dc",
  beige: "#efe3d7",
  dark: "#121310",
  darkRaised: "#1c1d19",
  darkLine: "#34362f",
  onDark: "#f3f2ec",
  onDarkMuted: "#a3a69a",
} as const;

/** Cores da startup fictícia "Sondo" (diferentes das nossas, para o site e a marca dela). */
export const SONDO = { petrol: "#1f4e5f", mint: "#b9e3d0", sand: "#f2ead8", ink: "#14181a" } as const;

export const SANS = BRAND_SANS;
export const SERIF = BRAND_SERIF;
export const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";
export const W = 1920;
export const H = 1080;
export const FPS = 30;
export const TRACK = "-0.055em";
