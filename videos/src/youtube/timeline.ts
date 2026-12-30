// Linha do tempo do teaser do YouTube, em segundos. Cenas escuras: abertura, Turno da noite e fecho.
export type SceneId = "abertura" | "ideia" | "autonomo" | "site" | "documentos" | "tarefas" | "noite" | "crescimento" | "portfolio" | "fecho";

export const SCENES: { id: SceneId; seconds: number; dark: boolean }[] = [
  { id: "abertura", seconds: 7, dark: true },
  { id: "ideia", seconds: 9, dark: false },
  { id: "autonomo", seconds: 15, dark: false },
  { id: "site", seconds: 16.5, dark: false },
  { id: "documentos", seconds: 12, dark: false },
  { id: "tarefas", seconds: 11, dark: false },
  { id: "noite", seconds: 10, dark: true },
  { id: "crescimento", seconds: 15, dark: false },
  { id: "portfolio", seconds: 7.5, dark: false },
  { id: "fecho", seconds: 5.5, dark: true },
];

/** Duração de uma cena (s). */
export const secondsOf = (id: SceneId) => SCENES.find((s) => s.id === id)!.seconds;

// Durações ajustadas à trilha gerada (29/11): pausa da música em 70,5 s (Turno da noite) e drop em 80,5 s (crescimento).
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: SceneId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
