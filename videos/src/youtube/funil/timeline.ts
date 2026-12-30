// Linha do tempo do vídeo "o funil que se monta sozinho" (29/11/2026), em segundos. Escuras: abertura, noite, fecho.
export type FunilId = "abertura" | "montagem" | "topo" | "meio" | "fundo" | "noite" | "painel" | "fecho";

export const SCENES: { id: FunilId; seconds: number; dark: boolean }[] = [
  { id: "abertura", seconds: 9, dark: true },
  { id: "montagem", seconds: 11, dark: false },
  { id: "topo", seconds: 14, dark: false },
  { id: "meio", seconds: 14, dark: false },
  { id: "fundo", seconds: 15, dark: false },
  { id: "noite", seconds: 8, dark: true },
  { id: "painel", seconds: 14, dark: false },
  { id: "fecho", seconds: 6.5, dark: true },
];

// Ajustada à trilha instrumental (29/11): pausa 67–70,5 s → a noite acaba quando a batida volta (71 s); fade a
// partir de 87,5 s (fecho). A noite ainda baixa a música na mixagem (audio.tsx).
export const secondsOf = (id: FunilId) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: FunilId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
