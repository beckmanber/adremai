// Linha do tempo do vídeo de anúncios "você aprova, ele cuida do resto" (30/11/2026). Escuras: abertura, noite, fecho.
export type AdsId = "abertura" | "pedido" | "criativos" | "testes" | "noite" | "resumo" | "montagem" | "fecho";

export const SCENES: { id: AdsId; seconds: number; dark: boolean }[] = [
  { id: "abertura", seconds: 8, dark: true },
  { id: "pedido", seconds: 15, dark: false },
  { id: "criativos", seconds: 12, dark: false },
  { id: "testes", seconds: 13, dark: false },
  { id: "noite", seconds: 9, dark: true },
  { id: "resumo", seconds: 12, dark: false },
  { id: "montagem", seconds: 9, dark: false },
  { id: "fecho", seconds: 5.5, dark: true },
];

export const secondsOf = (id: AdsId) => SCENES.find((s) => s.id === id)!.seconds;
export const TOTAL_SECONDS = SCENES.reduce((a, s) => a + s.seconds, 0);

export function startOf(id: AdsId): number {
  let t = 0;
  for (const s of SCENES) {
    if (s.id === id) return t;
    t += s.seconds;
  }
  throw new Error(`cena desconhecida: ${id}`);
}
