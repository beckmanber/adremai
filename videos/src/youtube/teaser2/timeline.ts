// Linha do tempo do teaser 2 "você pede, ele entrega" (30/11/2026), em segundos. Escuras: abertura, noite e fecho.
export type T2Id = "abertura" | "site" | "clientes" | "post" | "semana" | "noite" | "montagem" | "fecho";

export const SCENES: { id: T2Id; seconds: number; dark: boolean }[] = [
  { id: "abertura", seconds: 8, dark: true },
  { id: "site", seconds: 13, dark: false },
  { id: "clientes", seconds: 13, dark: false },
  { id: "post", seconds: 12, dark: false },
  { id: "semana", seconds: 12, dark: false },
  { id: "noite", seconds: 9, dark: true },
  { id: "montagem", seconds: 10, dark: false },
  { id: "fecho", seconds: 5.5, dark: true },
];

export const secondsOf = (id: T2Id) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: T2Id): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
