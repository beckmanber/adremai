import type { ReelScript } from "./script";
import { hookOf } from "./script";
import { fold } from "../text";

// Histórico para não repetir assunto, gancho, argumento e exemplos (pedido do fundador, 04/11/2026).
// Comparação lexical simples e determinística (sem modelo): palavras normalizadas, sem acento e sem
// palavras vazias, com índice de Jaccard.

export type Fingerprint = {
  pilar: string;
  pauta: string;
  gancho: string;
  argumento: string;
  exemplos: string[];
  palavras_chave: string[];
  data: string;
  /** Formato do post (desde 18/11/2026; antes não era gravado). */
  formato?: "reel" | "carrossel";
  /** Sequência de tipos de cena (desde 18/11/2026), para não repetir a mesma estrutura de vídeo. */
  estrutura?: string[];
};

const STOP = new Set(("a o os as um uma uns umas de da do das dos em no na nos nas por para pra com sem que se e ou mas mais menos " +
  "seu sua seus suas voce você ele ela eles elas isso esse essa este esta aquilo nao não sim ao aos à às como quando onde qual quais " +
  "ja já tem ter ser é foi vai vou tudo todo toda nada cada muito pouco so só sobre entre ate até").split(" ").map(fold));


function tokens(text: string): Set<string> {
  return new Set(fold(text).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, "")));
}

export function jaccard(a: string, b: string): number {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const w of x) if (y.has(w)) inter++;
  return inter / (x.size + y.size - inter);
}

export function fingerprintOf(s: ReelScript, date: string, formato?: "reel" | "carrossel"): Fingerprint {
  return {
    pilar: s.pilar, pauta: s.pauta, gancho: hookOf(s), argumento: s.argumento, exemplos: s.marcas.exemplos, palavras_chave: s.marcas.palavras_chave, data: date,
    ...(formato ? { formato } : {}), estrutura: s.cenas.map((c) => c.tipo),
  };
}

/** Quantos Reels anteriores a estrutura nova não pode repetir. */
const STRUCTURE_WINDOW = 3;

/**
 * Estrutura repetida (fundador, 18/11/2026: "todo dia está se repetindo o mesmo template... sempre começa na mesma
 * tela... e depois vai para aquele termômetro"). Reprova um Reel com a mesma sequência de cenas de um dos últimos
 * três, ou com o mesmo tipo de segunda cena do Reel anterior. Só compara com Reels que gravaram a estrutura.
 */
export function structureHits(s: ReelScript, history: Fingerprint[]): string[] {
  const reels = history.filter((h) => h.formato === "reel" && h.estrutura?.length).slice(0, STRUCTURE_WINDOW);
  const mine = s.cenas.map((c) => c.tipo);
  const out: string[] = [];
  for (const h of reels) if (h.estrutura!.join(">") === mine.join(">")) out.push(`mesma sequência de cenas do Reel de ${h.data} (${mine.join(" → ")})`);
  const last = reels[0];
  if (last && mine[1] && last.estrutura![1] === mine[1]) out.push(`a segunda cena é "${mine[1]}", como no Reel de ${last.data}; use outro tipo`);
  return out;
}

/** Limiares (calibrados com o roteiro de referência: pautas vizinhas ficam abaixo, a mesma pauta reescrita fica acima). */
const THRESHOLDS = { pauta: 0.5, gancho: 0.5, argumento: 0.45, exemplo: 0.7, palavrasChave: 3 };

export type RepetitionHit = { campo: string; com: string; data: string; similaridade: number };

/** Repetições do roteiro novo contra o histórico (vazio = nada repetido). */
export function repetitionHits(s: ReelScript, history: Fingerprint[]): RepetitionHit[] {
  const hits: RepetitionHit[] = [];
  const hook = hookOf(s);
  const keys = new Set(s.marcas.palavras_chave.map(fold));
  for (const h of history) {
    const check = (campo: string, a: string, b: string, limit: number) => {
      const sim = jaccard(a, b);
      if (sim >= limit) hits.push({ campo, com: b, data: h.data, similaridade: Math.round(sim * 100) / 100 });
    };
    check("pauta", s.pauta, h.pauta, THRESHOLDS.pauta);
    check("gancho", hook, h.gancho, THRESHOLDS.gancho);
    check("argumento", s.argumento, h.argumento, THRESHOLDS.argumento);
    for (const e of s.marcas.exemplos) for (const he of h.exemplos) check("exemplo", e, he, THRESHOLDS.exemplo);
    const shared = h.palavras_chave.map(fold).filter((k) => keys.has(k));
    if (shared.length >= THRESHOLDS.palavrasChave) hits.push({ campo: "palavras_chave", com: shared.join(", "), data: h.data, similaridade: shared.length });
  }
  return hits;
}

/** Resumo do histórico para o briefing do modelo (o que não repetir). */
export function historyBrief(history: Fingerprint[], limit = 30): string {
  return history.slice(0, limit).map((h) => `- ${h.data} [${h.pilar}${h.formato ? ` · ${h.formato}` : ""}] pauta: ${h.pauta} | gancho: ${h.gancho} | exemplos: ${h.exemplos.join("; ") || "nenhum"}${h.estrutura?.length ? ` | estrutura: ${h.estrutura.join(" → ")}` : ""}`).join("\n");
}
