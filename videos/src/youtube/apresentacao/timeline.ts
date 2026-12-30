// Linha do tempo do vídeo longo narrado "Eu sou o Adremai" (30/11/2026), calculada a partir da narração gerada
// (videos/public/narracao/apresentacao/narracao.json). Cada capítulo dura o maior entre a fala (com respiros) e a
// soma das suas cenas; a fala começa LEAD segundos depois do início do capítulo.
import narracao from "../../../public/narracao/apresentacao/narracao.json";

export const LEAD = 1.2;
/** Respiro antes da fala: capítulos 2–7 abrem com cartão de título (fundador, 01/12: estilo das referências). */
export const leadOf = (n: number) => (n === 1 ? 1.2 : n === 8 ? 1.0 : 2.8);
export const GAP = 0.7;
export const TAIL = 1.6;

type Word = { w: string; start: number; end: number };
export type Para = { ch: number; i: number; text: string; spoken: string; file: string; duration: number; words: Word[] };
const PARAS = narracao.paragraphs as Para[];
export const CHAPTER_TITLES = narracao.chapters as { n: number; title: string }[];

export type Chapter = { n: number; title: string; start: number; seconds: number; paras: (Para & { at: number })[] };

/** Cada capítulo dura a fala + respiros; o vídeo é desenhado para a fala (fundador, 30/11). */
export const CHAPTERS: Chapter[] = (() => {
  let t = 0;
  return CHAPTER_TITLES.map((c) => {
    const ps = PARAS.filter((p) => p.ch === c.n);
    let a = t + leadOf(c.n);
    const paras = ps.map((p) => {
      const at = a;
      a += p.duration + GAP;
      return { ...p, at };
    });
    const seconds = a - GAP - t + TAIL + (c.n === CHAPTER_TITLES.length ? 2.5 : 0);
    const ch = { n: c.n, title: c.title, start: t, seconds, paras };
    t += seconds;
    return ch;
  });
})();

export const TOTAL_SECONDS = CHAPTERS.reduce((s, c) => s + c.seconds, 0);
export const ALL_PARAS = CHAPTERS.flatMap((c) => c.paras);

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]/g, "");

/**
 * Tempo (s, relativo ao início do capítulo) em que a palavra `needle` é falada no parágrafo `p` do capítulo `ch`
 * (n-ésima ocorrência). Lança erro se não achar: o teste pega roteiro e vídeo fora de sincronia.
 */
export function cue(ch: number, p: number, needle: string, nth = 0): number {
  const c = CHAPTERS.find((x) => x.n === ch)!;
  const para = c.paras.find((x) => x.i === p);
  if (!para) throw new Error(`parágrafo ${ch}.${p} não existe`);
  const n = norm(needle);
  const hits = para.words.filter((w) => norm(w.w).startsWith(n));
  const w = hits[nth];
  if (!w) throw new Error(`palavra "${needle}" (${nth}) não achada em ${ch}.${p}`);
  return para.at - c.start + w.start;
}

/** Início e fim (relativos ao capítulo) de um parágrafo. */
export function paraSpan(ch: number, p: number): [number, number] {
  const c = CHAPTERS.find((x) => x.n === ch)!;
  const para = c.paras.find((x) => x.i === p)!;
  return [para.at - c.start, para.at - c.start + para.duration];
}

/** Legendas: palavras agrupadas em blocos de até 42 caracteres, quebrando em pontuação forte. */
export type Cap = { start: number; end: number; text: string };
export const CAPTIONS: Cap[] = ALL_PARAS.flatMap((p) => {
  const out: Cap[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ start: p.at + cur[0].start, end: p.at + cur[cur.length - 1].end, text: cur.map((w) => w.w).join(" ") });
    cur = [];
  };
  for (const w of p.words) {
    const len = cur.map((x) => x.w).join(" ").length + w.w.length + 1;
    if (cur.length && len > 42) flush();
    cur.push(w);
    if (/[.!?…]$/.test(w.w) || (/[,:;]$/.test(w.w) && cur.map((x) => x.w).join(" ").length > 24)) flush();
  }
  flush();
  // Junta blocos de uma palavra curta ao anterior (sem legenda órfã) e limpa pontuação dupla ("!.").
  const merged: Cap[] = [];
  for (const c of out) {
    const prev = merged.at(-1);
    if (prev && (c.text.split(" ").length === 1 || c.text.length < 9) && (prev.text + " " + c.text).length <= 54) {
      prev.text += " " + c.text;
      prev.end = c.end;
    } else merged.push({ ...c });
  }
  return merged.map((c) => ({ ...c, text: c.text.replace(/í-á/g, "IA").replace(/([!?])\./g, "$1").replace(/,([!?.])/g, "$1") }));
});
