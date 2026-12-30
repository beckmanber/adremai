// Linha do tempo do vídeo "o gargalo é você" (29/11/2026), em segundos. Escuras: gargalo (abertura), noite e fecho.
export type EscalaId = "gargalo" | "abre" | "conteudo" | "vendas" | "site" | "noite" | "portfolio" | "fecho";

export const SCENES: { id: EscalaId; seconds: number; dark: boolean }[] = [
  { id: "gargalo", seconds: 9, dark: true },
  { id: "abre", seconds: 14, dark: false },
  { id: "conteudo", seconds: 16, dark: false },
  { id: "vendas", seconds: 16, dark: false },
  { id: "noite", seconds: 8, dark: true },
  { id: "site", seconds: 13, dark: false },
  { id: "portfolio", seconds: 10.5, dark: false },
  { id: "fecho", seconds: 6.5, dark: true },
];

// Ajustada à trilha gerada (29/11): pausa 55–63 s (noite), drop em 79 s (portfólio com as três empresas), fim ~91 s.
export const secondsOf = (id: EscalaId) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: EscalaId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
