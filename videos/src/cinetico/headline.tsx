// Legenda sincronizada do estilo "cinético": o texto falado, no tempo real da voz (tempo por palavra do
// ElevenLabs). Até 17/11/2026 ficava no topo, palavra a palavra; desde 18/11/2026 (fundador) fica EMBAIXO, em
// frases inteiras que nunca cortam uma frase no meio. A palavra-chave da cena fica laranja.
import { Easing } from "remotion";
import { quoteGroups, VOICE_DELAY } from "../../../src/lib/content/beats";
import { compact } from "../../../src/lib/text";
import type { Scene } from "../../../src/lib/content/script";
import { GLOW, ORANGE, PALETTE, prog, SANS, type Theme } from "./kit";

export type HeadWord = { text: string; at: number; key: boolean };

const STOP = new Set(["de", "da", "do", "das", "dos", "que", "uma", "um", "para", "pra", "com", "por", "nao", "sem", "seu", "sua", "mais", "como", "isso", "esse", "essa", "ele", "ela", "voce", "the", "and"]);

/** Texto que destaca a cena (vira laranja quando é dito). */
export function keyText(scene: Scene): string {
  switch (scene.tipo) {
    case "gancho": case "afirmacao": return scene.enfase ?? "";
    case "escolha": return scene.opcoes[scene.escolhida] ?? "";
    case "experimento": return scene.resultado.rotulo;
    case "contraste": return scene.depois.rotulo;
    case "lista": return scene.itens.map((i) => i.rotulo).join(" ");
    case "documento": return scene.titulo;
    case "destaque": return quoteGroups(scene.citacao).slice(-1)[0] ?? "";
    default: return "";
  }
}

/** Texto da tela quando não há narração (a manchete continua contando a cena). */
function silentText(scene: Scene): string {
  if (scene.narracao) return scene.narracao;
  switch (scene.tipo) {
    case "gancho": case "afirmacao": return scene.linhas.join(" ");
    case "lista": case "contraste": case "passos": case "escolha": return scene.titulo;
    case "conversa": return scene.mensagens[0]?.texto ?? "";
    case "documento": return scene.titulo;
    case "destaque": return scene.citacao;
    case "fechamento": return scene.linha;
    case "experimento": return scene.hipotese;
  }
}

/**
 * Palavras da manchete com o tempo local da cena. Com voz: o tempo de cada palavra falada. Sem voz: o texto
 * da cena, num ritmo de leitura, terminando antes do fim da cena.
 */
export function headWords(scene: Scene, duration: number, voice?: { text: string; at: number }[]): HeadWord[] {
  const keys = new Set(keyText(scene).split(/\s+/).map(compact).filter((w) => w.length >= 3 && !STOP.has(w)));
  const isKey = (w: string) => keys.has(compact(w)) || /\d/.test(w);
  if (voice?.length) return voice.map((w) => ({ text: w.text, at: VOICE_DELAY + w.at, key: isKey(w.text) }));
  const list = silentText(scene).split(/\s+/).filter(Boolean);
  const step = Math.min(0.32, Math.max(0.12, (duration - 1.2) / Math.max(1, list.length)));
  return list.map((text, k) => ({ text, at: 0.25 + k * step, key: isKey(text) }));
}

/** Todo texto que o herói da cena escreve na tela (títulos, linhas, itens, mensagens, rótulos). */
export function screenText(scene: Scene): string {
  switch (scene.tipo) {
    case "gancho": return [scene.rotulo ?? "", ...scene.linhas].join(" ");
    case "afirmacao": return [scene.rotulo, ...scene.linhas, scene.apoio ?? ""].join(" ");
    case "lista": return [scene.titulo, ...scene.itens.flatMap((i) => [i.rotulo, i.detalhe ?? ""])].join(" ");
    case "contraste": return [scene.titulo, scene.antes.rotulo, scene.antes.texto, scene.depois.rotulo, scene.depois.texto].join(" ");
    case "conversa": return scene.mensagens.map((m) => m.texto).join(" ");
    case "documento": return [scene.rotulo, scene.titulo, ...scene.linhas.flatMap((l) => [l.chave, l.valor])].join(" ");
    case "passos": return [scene.titulo, ...scene.passos].join(" ");
    case "destaque": return [scene.citacao, scene.autoria ?? ""].join(" ");
    case "fechamento": return scene.linha;
    case "escolha": return [scene.titulo, ...scene.opcoes, scene.motivo ?? ""].join(" ");
    case "experimento": return [scene.hipotese, ...scene.passos, scene.resultado.rotulo, scene.resultado.texto].join(" ");
  }
}

/**
 * A frase falada já está escrita na tela? (fundador, 18/11/2026: "quando o que o narrador estiver falando já for
 * escrito na tela pela parte principal do vídeo, não precisa ter legenda"). Sim quando quase todas as palavras de
 * conteúdo da frase (3+ letras, fora as vazias) aparecem no texto da cena; frase só de palavras vazias segue a
 * vizinha (não fica sozinha na legenda).
 */
export function onScreen(phrase: { text: string }[], screen: Set<string>): boolean | null {
  const content = phrase.map((w) => compact(w.text)).filter((w) => w.length >= 3 && !STOP.has(w));
  if (!content.length) return null;
  const hit = content.filter((w) => screen.has(w) || screen.has(w.replace(/s$/, ""))).length;
  return hit / content.length >= 0.8;
}

export const screenWords = (scene: Scene) => new Set(screenText(scene).split(/\s+/).map(compact).filter(Boolean).flatMap((w) => [w, w.replace(/s$/, "")]));

/** Palavras fracas que não podem fechar uma frase da legenda ("O cliente" sozinho, "de", "que"...): vão para a próxima. */
const WEAK = new Set(["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "e", "em", "no", "na", "nos", "nas", "que", "se", "so", "com", "por", "para", "pra", "ao", "seu", "sua", "mas", "nem", "ou"]);
const MAX_WORDS = 9;
const MAX_CHARS = 46;

/**
 * Frases da legenda (fundador, 18/11/2026: a legenda precisa fazer sentido no mudo). Regras:
 * - quebra sempre no fim de frase (. ! ?), nunca junta o fim de uma frase com o começo da próxima;
 * - vírgula, dois-pontos e ponto e vírgula também quebram quando a frase já tem 3 palavras;
 * - no limite de tamanho, a frase não termina em palavra fraca (artigo, preposição, conjunção): ela passa adiante.
 */
export function phrasesOf(words: HeadWord[]): HeadWord[][] {
  const out: HeadWord[][] = [];
  let cur: HeadWord[] = [];
  const size = (ws: HeadWord[]) => ws.reduce((n, w) => n + w.text.length + 1, 0);
  const flush = () => { if (cur.length) out.push(cur); cur = []; };
  for (const w of words) {
    if (cur.length && (cur.length >= MAX_WORDS || size(cur) + w.text.length > MAX_CHARS)) {
      // Devolve as palavras fracas do fim para a próxima frase (sem esvaziar a atual).
      let cut = cur.length;
      while (cut > 1 && WEAK.has(compact(cur[cut - 1].text))) cut--;
      const carry = cur.slice(cut);
      cur = cur.slice(0, cut);
      flush();
      cur = carry;
    }
    cur.push(w);
    if (/[.!?…]["”»)]?$/.test(w.text)) flush();
    else if (/[,;:]$/.test(w.text) && cur.length >= 3) flush();
  }
  flush();
  // Sobra curta (até três palavras) no fim de uma frase longa ("em voz alta."): junta com a anterior se couber em
  // duas linhas do selo.
  return out.reduce<HeadWord[][]>((acc, ph) => {
    const prev = acc[acc.length - 1];
    if (prev && ph.length <= 3 && !/[.!?…]$/.test(prev[prev.length - 1].text) && size(prev) + size(ph) <= MAX_CHARS + 14) prev.push(...ph);
    else acc.push(ph);
    return acc;
  }, []);
}

const SIZE = 50;
/** Base da legenda: acima da faixa da legenda e dos botões do Instagram (mesma altura da legenda aprovada em 09/11). */
export const SUB_BOTTOM = 1610;

/**
 * Legenda sincronizada EMBAIXO (fundador, 18/11/2026: "a legenda da voz deve ficar embaixo"). A frase aparece
 * inteira de uma vez (quem assiste no mudo lê de primeira); a palavra dita fica forte, a que ainda vai ser dita
 * fica apagada, a palavra-chave fica laranja. Num selo, para ler sobre qualquer herói.
 */
export const Headline = ({ theme, u, words, screen }: { theme: Theme; u: number; words: HeadWord[]; screen?: Set<string> }) => {
  const p = PALETTE[theme];
  const phrases = phrasesOf(words);
  // Frase que já está escrita na tela: sem legenda (frase neutra acompanha a anterior).
  const hidden: boolean[] = [];
  phrases.forEach((ph, i) => { const v = screen ? onScreen(ph, screen) : false; hidden.push(v === null ? (hidden[i - 1] ?? false) : v); });
  const starts = phrases.map((ph) => ph[0].at - 0.12);
  let idx = -1;
  for (let i = 0; i < phrases.length; i++) if (u >= starts[i]) idx = i;
  if (idx < 0 || hidden[idx]) return null;
  const ph = phrases[idx];
  const k = prog(u, starts[idx], 0.18, Easing.out(Easing.cubic));
  const dark = theme !== "claro";
  return (
    <div style={{ position: "absolute", left: 60, right: 60, bottom: 1920 - SUB_BOTTOM, display: "flex", justifyContent: "center" }}>
      <div style={{
        maxWidth: 900, padding: "16px 30px", borderRadius: 28, textAlign: "center", textWrap: "balance",
        backgroundColor: dark ? "rgba(23,22,21,0.92)" : "rgba(255,255,255,0.95)", border: `2px solid ${dark ? "#2B2826" : "#ECE7E0"}`,
        boxShadow: dark ? "0 18px 40px rgba(0,0,0,0.5)" : "0 14px 34px rgba(10,10,10,0.12)",
        fontFamily: SANS, fontSize: SIZE, lineHeight: `${Math.round(SIZE * 1.24)}px`, fontWeight: 700, letterSpacing: "-0.01em",
        opacity: k, translate: `0px ${(1 - k) * 14}px`,
      }}>
        {ph.map((w, j) => {
          const said = u >= w.at - 0.06;
          const color = w.key ? ORANGE : said ? p.ink : dark ? "#6E6862" : "#B3ACA3";
          return <span key={j} style={{ color, textShadow: w.key && said ? GLOW : undefined }}>{j ? " " : ""}{w.text}</span>;
        })}
      </div>
    </div>
  );
};
