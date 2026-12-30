// Linha do tempo do vídeo "antes e depois de um dia" (29/11/2026), em segundos. Escuras: abertura, noite e fecho.
export type TempoId = "abertura" | "divisao" | "manha" | "tarde" | "noite" | "soma" | "importa" | "fecho";

export const SCENES: { id: TempoId; seconds: number; dark: boolean }[] = [
  { id: "abertura", seconds: 7, dark: true },
  { id: "divisao", seconds: 6, dark: false },
  { id: "manha", seconds: 15.5, dark: false },
  { id: "tarde", seconds: 15.5, dark: false },
  { id: "noite", seconds: 10, dark: true },
  { id: "soma", seconds: 9, dark: false },
  { id: "importa", seconds: 16, dark: false },
  { id: "fecho", seconds: 5, dark: true },
];

// Ajustada à trilha instrumental (29/11): silêncio 54–62,5 s → "As mesmas 24 horas" no silêncio; batida volta em 63 s
// ("Tempo para o que importa"); fade a partir de 79 s (fecho). A noite baixa a música na mixagem.
export const secondsOf = (id: TempoId) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: TempoId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
