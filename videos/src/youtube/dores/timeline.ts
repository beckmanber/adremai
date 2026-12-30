// Linha do tempo do vídeo concept "dores do founder" (29/11/2026), em segundos. Escuras: estrategista e fecho.
export type DorId = "caos" | "umLugar" | "assinaturas" | "plataformas" | "escala" | "estrategista" | "resumo" | "fecho";

export const SCENES: { id: DorId; seconds: number; dark: boolean }[] = [
  { id: "caos", seconds: 14, dark: false },
  { id: "umLugar", seconds: 8, dark: false },
  { id: "assinaturas", seconds: 14, dark: false },
  { id: "plataformas", seconds: 14, dark: false },
  { id: "escala", seconds: 16, dark: false },
  { id: "estrategista", seconds: 12.5, dark: true },
  { id: "resumo", seconds: 8, dark: false },
  { id: "fecho", seconds: 6.5, dark: true },
];

// Durações ajustadas à trilha gerada (29/11): pausa ~68 s (estrategista), drop em 78,5 s (resumo), fim ~93 s.
export const secondsOf = (id: DorId) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: DorId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
