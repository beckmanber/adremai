// Tomadas do vídeo longo (fundador, 01/12/2026): como nas referências do canal do Claude, a câmera nunca para, mas
// também nunca balança. Em cada tomada ela avança devagar num sentido só (aproximação e deslocamento lineares);
// a volta acontece só na troca de tela, escondida pela transição. Tempos relativos ao capítulo.
import { cue, paraSpan } from "./timeline";

const p = (ch: number, i: number) => paraSpan(ch, i)[0];

export const SHOTS: number[][] = [
  [0, p(1, 1), p(1, 2)],
  [0, p(2, 1) - 0.2],
  [0, cue(3, 0, "conversa") - 0.3, p(3, 2), p(3, 3), p(3, 4)],
  [0, cue(4, 0, "crio") - 0.3],
  [0, cue(5, 0, "organizo") + 0.2, cue(5, 1, "painel") - 0.3, cue(5, 2, "escolho") - 0.4, p(5, 3) - 0.4],
  [0, p(6, 1) - 0.5, cue(6, 1, "envio") - 0.3, p(6, 2) - 0.3, cue(6, 2, "testo") - 0.2, p(6, 3) - 0.3],
  [0, cue(7, 0, "aprender") - 0.6, cue(7, 0, "pede") - 0.4, p(7, 2) - 0.3, cue(7, 2, "pediu") - 0.2, p(7, 3) - 0.3],
  [0],
];

/** Escala e deslocamento da tomada atual em `t` (s do capítulo `n`, 1-based), dado o fim do capítulo `D`. */
export function shotAt(n: number, t: number, D: number): { s: number; x: number } {
  const list = SHOTS[n - 1];
  const at = (k: number) => {
    const a = list[k];
    const b = list[k + 1] ?? D;
    const len = Math.max(1, b - a);
    const k01 = Math.min(1, Math.max(0, (t - a) / len));
    const dir = k % 2 === 0 ? 1 : -1;
    return { s: 1 + Math.min(0.05, 0.0045 * len) * k01, x: dir * Math.min(36, 3 * len) * (k01 - 0.5) };
  };
  let k = 0;
  while (k + 1 < list.length && t >= list[k + 1]) k++;
  const cur = at(k);
  if (k === 0) return cur;
  // Volta suave do fim da tomada anterior durante a transição (0,8 s).
  const prev = at(k - 1);
  const e = Math.min(1, (t - list[k]) / 0.8);
  const w = e * e * (3 - 2 * e);
  return { s: prev.s + (cur.s - prev.s) * w, x: prev.x + (cur.x - prev.x) * w };
}
