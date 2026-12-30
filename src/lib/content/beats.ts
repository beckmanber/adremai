import type { ReelScript, Scene } from "./script";
import type { VoiceWord } from "./narration";
import { compact } from "../text";

// Coreografia das cenas (D42, revisão de ritmo de 04/11/2026). Cada cena é uma SEQUÊNCIA DE
// ACONTECIMENTOS (beats) distribuída ao longo do tempo, e não só uma entrada e uma saída: texto que
// chega, objeto que se transforma, informação que ganha destaque, elemento que recua. A duração
// sai dos beats (ação + tempo de leitura de cada um); com narração, os beats se esticam para a fala.
// O mesmo plano decide a animação (Remotion), os efeitos sonoros e a sincronia. Funções puras.

export type Sfx = "whoosh" | "whoosh-long" | "pop" | "pop-low" | "tick" | "stamp" | "scribble" | "ding" | "send" | "receive" | "splat-small" | "keys" | `note-${1 | 2 | 3 | 4 | 5 | 6 | 7}`;

export type Beat = {
  id: string;
  /** Duração da ação visual (movimento) do beat, em segundos. */
  action: number;
  /** Tempo de leitura depois da ação (momento de ler, sem novo acontecimento). */
  hold: number;
  /** Efeitos sonoros no início do beat. */
  sfx: Sfx[];
};

export type TimedBeat = Beat & { t: number };

export type ScenePlan = {
  index: number;
  scene: Scene;
  variant: string;
  beats: TimedBeat[];
  /** Início do beat pelo id (tempo local da cena, em segundos). */
  at: Record<string, number>;
  duration: number;
};

/** Leitura confortável no celular, em palavras por segundo (já contando a entrada animada). */
const WPS = 4.2;
const ENTER = 0.15;
const EXIT = 0.45;
const words = (s: string | undefined) => (s ? s.split(/\s+/).filter(Boolean).length : 0);
const read = (s: string | undefined, factor = 0.85) => (words(s) / WPS) * factor;

/** Variantes reais de composição/coreografia por tipo de cena (escolhidas pela semente e pelo conteúdo). */
const VARIANTS: Record<Scene["tipo"], string[]> = {
  gancho: ["impacto", "mascara", "foco"],
  afirmacao: ["empilhar", "destacar", "dividir"],
  lista: ["foco", "cartas", "contagem"],
  contraste: ["riscar", "trocar"],
  conversa: ["chat"],
  documento: ["construir", "zoom"],
  passos: ["trilha", "escada"],
  destaque: ["palavra", "linha"],
  fechamento: ["gota"],
  escolha: ["nuvem", "pilha"],
  experimento: ["linha", "circuito"],
};

/** Hash estável (FNV-1a) para escolhas determinísticas pela semente. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickVariant(scene: Scene, index: number, seed: string): string {
  const options = VARIANTS[scene.tipo].filter((v) => {
    // O conteúdo limita a forma: lista longa não vira "cartas" espalhadas; contagem pede itens curtos.
    if (scene.tipo === "lista" && v === "cartas") return scene.itens.length <= 3;
    if (scene.tipo === "lista" && v === "contagem") return scene.itens.every((i) => i.rotulo.length <= 22);
    if (scene.tipo === "passos" && v === "escada") return scene.passos.length <= 4;
    if (scene.tipo === "escolha" && v === "pilha") return scene.opcoes.length <= 5;
    return true;
  });
  return options[hash(`${seed}:${index}:${scene.tipo}`) % options.length];
}

const b = (id: string, action: number, hold: number, sfx: Sfx[] = []): Beat => ({ id, action, hold, sfx });

/** Beats de cada tipo de cena, na ordem em que acontecem. */
function beatsOf(scene: Scene, variant: string): Beat[] {
  switch (scene.tipo) {
    case "gancho":
      return [
        ...scene.linhas.map((l, i) => b(`linha${i}`, 0.3 + 0.06 * words(l), 0.12, i === 0 ? ["whoosh"] : ["pop"])),
        b("enfase", 0.45, Math.max(0.9, read(scene.linhas.join(" "), 0.7)), variant === "foco" ? ["whoosh-long"] : ["pop-low"]),
      ];
    case "afirmacao":
      return [
        b("rotulo", 0.3, 0, ["tick"]),
        ...scene.linhas.map((l, i) => b(`linha${i}`, 0.35, read(l, 0.8), i === 0 ? ["whoosh"] : ["pop"])),
        b("enfase", 0.5, 0.7, ["scribble"]),
        ...(scene.apoio ? [b("apoio", 0.45, read(scene.apoio), ["whoosh"])] : []),
      ];
    case "lista":
      return [
        b("titulo", 0.4, read(scene.titulo, 0.8), ["whoosh"]),
        ...scene.itens.map((it, i) => b(`item${i}`, 0.55, read(`${it.rotulo} ${it.detalhe ?? ""}`), [`note-${(i % 7) + 1}` as Sfx, "pop"])),
        b("recapitula", 0.6, 0.9, ["whoosh-long", "tick"]),
      ];
    case "contraste":
      return [
        b("titulo", 0.4, read(scene.titulo, 0.8), ["whoosh"]),
        b("antes", 0.5, read(scene.antes.texto), ["pop"]),
        b("descarta", 0.55, 0.25, variant === "riscar" ? ["scribble"] : ["whoosh-long"]),
        b("depois", 0.55, read(scene.depois.texto), ["stamp"]),
        b("enfase", 0.45, 0.6, ["note-5"]),
      ];
    case "conversa":
      return scene.mensagens.map((m, i) => b(`msg${i}`, 0.25 + m.texto.length / 45, read(m.texto, 0.5), [m.de === "fundador" ? "send" : "receive", "keys"]));
    case "documento":
      return [
        b("cartao", 0.5, 0, ["whoosh"]),
        b("titulo", 0.2 + scene.titulo.length / 12, 0.4, ["keys"]),
        ...scene.linhas.map((l, i) => b(`linha${i}`, 0.45, read(`${l.chave} ${l.valor}`), ["tick"])),
        b("fecha", 0.4, 0.6, ["pop-low"]),
      ];
    case "passos":
      return [
        b("titulo", 0.4, read(scene.titulo, 0.8), ["whoosh"]),
        ...scene.passos.map((p, i) => b(`passo${i}`, 0.6, read(p), [`note-${(i % 7) + 1}` as Sfx])),
        b("panorama", 0.6, 0.8, ["whoosh-long"]),
      ];
    case "destaque": {
      const groups = quoteGroups(scene.citacao);
      return [
        b("abre", 0.35, 0, ["pop-low"]),
        ...groups.map((g, i) => b(`trecho${i}`, 0.3, read(g, 0.9), i === 0 ? ["whoosh"] : [])),
        b("enfase", 0.45, 0.8, ["scribble"]),
        ...(scene.autoria ? [b("autoria", 0.35, read(scene.autoria), ["tick"])] : []),
      ];
    }
    case "fechamento":
      return [
        b("linha", 0.5, read(scene.linha, 1.1), ["whoosh"]),
        ...(scene.enfase ? [b("enfase", 0.4, 0.8, ["pop-low"])] : []),
        b("ponte", 0.55, 0, ["whoosh"]),
      ];
    case "escolha":
      return [
        b("titulo", 0.4, read(scene.titulo, 0.8), ["whoosh"]),
        b("surgem", 0.25 * scene.opcoes.length, 0.3, scene.opcoes.map((_, i) => `note-${(i % 7) + 1}` as Sfx).slice(0, 1).concat(["pop"])),
        b("disputa", 0.9, 0.2, ["whoosh-long"]),
        b("organiza", 0.6, read(scene.opcoes.join(" "), 0.5), ["tick"]),
        b("escolhe", 0.55, read(scene.opcoes[scene.escolhida] ?? "", 1) + 0.3, ["stamp", "note-5"]),
        b("recuam", 0.5, 0.1, ["whoosh"]),
        ...(scene.motivo ? [b("motivo", 0.45, read(scene.motivo), ["pop"])] : []),
      ];
    case "experimento":
      return [
        b("hipotese", 0.5, read(scene.hipotese, 0.9), ["pop-low"]),
        b("vira_teste", 0.6, 0.2, ["whoosh"]),
        ...scene.passos.map((p, i) => b(`passo${i}`, 0.55, read(p), [`note-${(i % 7) + 1}` as Sfx, "tick"])),
        b("resultado", 0.6, read(`${scene.resultado.rotulo} ${scene.resultado.texto}`) + 0.6, ["ding"]),
      ];
  }
}

/** Trechos da citação para a revelação em grupos (até ~3 palavras ou o fim de uma frase). */
export function quoteGroups(text: string): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const w of text.split(/\s+/).filter(Boolean)) {
    cur.push(w);
    if (cur.length >= 3 || /[.!?,;:]$/.test(w)) {
      out.push(cur.join(" "));
      cur = [];
    }
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

const MIN: Record<Scene["tipo"], number> = {
  gancho: 2.2, afirmacao: 2.6, lista: 3.4, contraste: 3.6, conversa: 3.2, documento: 3.6, passos: 3.6, destaque: 2.8, fechamento: 2.0, escolha: 4.2, experimento: 4.0,
};

/**
 * Plano temporal de uma cena. `pace` < 1 acelera (ritmo dinâmico); `voice` (segundos de fala da cena)
 * estica os beats proporcionalmente para que a fala caiba e os acontecimentos acompanhem a narração.
 */
function planScene(scene: Scene, index: number, seed: string, pace: number, voice?: number, words?: VoiceWord[]): ScenePlan {
  const variant = pickVariant(scene, index, seed);
  const raw = beatsOf(scene, variant);
  let t = ENTER;
  // Leitura sem tela parada: entre acontecimentos, no máximo 1,5 s; no último beat (momento de ler), 2,2 s.
  // Texto longo continua legível porque a leitura é guiada (palavras avançam do cinza ao preto) e fica na tela.
  const timed: TimedBeat[] = raw.map((x, i) => {
    const cap = i === raw.length - 1 ? 2.2 : 1.5;
    const beat = { ...x, action: x.action * pace, hold: Math.min(cap, x.hold) * pace, t };
    t += beat.action + beat.hold;
    return beat;
  });
  let duration = Math.max(MIN[scene.tipo], t + EXIT);
  // Com o tempo de cada palavra (11/11/2026, pedido do fundador: "o motion não está sincronizado com a voz"),
  // cada acontecimento acontece quando a voz diz o texto dele, e não por esticamento proporcional.
  const synced = voice && words?.length ? syncToVoice(scene, timed, words) : false;
  if (synced && voice) {
    const last = timed[timed.length - 1];
    duration = Math.max(MIN[scene.tipo], last.t + last.action + Math.min(1.2, last.hold) + EXIT, voice + 0.5);
  } else if (voice && voice + 0.5 > duration) {
    const k = (voice + 0.5 - EXIT) / (duration - EXIT);
    for (const beat of timed) {
      beat.t = ENTER + (beat.t - ENTER) * k;
      beat.hold = beat.hold * k + beat.action * (k - 1);
    }
    duration = voice + 0.5;
  }
  return { index, scene, variant, beats: timed, at: Object.fromEntries(timed.map((x) => [x.id, x.t])), duration };
}

/** A voz da cena começa 0,15 s depois do início dela (ReelEditorial, componente Voice). */
export const VOICE_DELAY = 0.15;
/** O movimento começa um pouco antes da palavra, para assentar quando ela é dita. */
const LEAD = 0.2;
const MIN_GAP = 0.2;

/** Texto que a voz diz quando o beat acontece (candidatos em ordem de preferência). */
function anchorTexts(scene: Scene, id: string): string[] {
  const n = Number(id.match(/\d+$/)?.[0] ?? -1);
  switch (scene.tipo) {
    case "gancho": return id.startsWith("linha") ? [scene.linhas[n]] : [];
    case "afirmacao": return id.startsWith("linha") ? [scene.linhas[n]] : id === "apoio" && scene.apoio ? [scene.apoio] : [];
    case "lista": return id === "titulo" ? [scene.titulo] : id.startsWith("item") ? [scene.itens[n].rotulo] : [];
    case "contraste": return id === "titulo" ? [scene.titulo] : id === "antes" ? [scene.antes.texto, scene.antes.rotulo] : id === "descarta" ? [scene.depois.rotulo] : id === "depois" ? [scene.depois.texto, scene.depois.rotulo] : [];
    case "conversa": return id.startsWith("msg") ? [scene.mensagens[n].texto] : [];
    case "documento": return id === "titulo" ? [scene.titulo, scene.rotulo] : id.startsWith("linha") ? [scene.linhas[n].chave, scene.linhas[n].valor] : [];
    case "passos": return id === "titulo" ? [scene.titulo] : id.startsWith("passo") ? [scene.passos[n]] : [];
    case "destaque": return id.startsWith("trecho") ? [quoteGroups(scene.citacao)[n]] : id === "autoria" && scene.autoria ? [scene.autoria] : [];
    case "fechamento": return id === "linha" ? [scene.linha] : id === "enfase" && scene.enfase ? [scene.enfase] : [];
    case "escolha": return id === "titulo" ? [scene.titulo] : id === "surgem" ? [scene.opcoes[0]] : id === "escolhe" ? [scene.opcoes[scene.escolhida]] : id === "motivo" && scene.motivo ? [scene.motivo] : [];
    case "experimento": return id === "hipotese" ? [scene.hipotese] : id.startsWith("passo") ? [scene.passos[n]] : id === "resultado" ? [scene.resultado.rotulo, scene.resultado.texto] : [];
  }
}


/** Procura as primeiras palavras do texto na fala, a partir de `from`; devolve o índice da palavra ou -1. */
function findSpoken(spoken: string[], text: string, from: number): [number, number] {
  const target = text.split(/\s+/).map(compact).filter(Boolean);
  for (const n of [3, 2, 1]) {
    const seq = target.slice(0, n);
    // Palavra única e curta só vale quando é o texto inteiro ("Não."): dentro de uma frase, casaria com qualquer "de", "um".
    if (seq.length < n || (n === 1 && seq[0].length < 4 && target.length > 1)) continue;
    for (let i = from; i + n <= spoken.length; i++) if (seq.every((w, k) => spoken[i + k] === w)) return [i, n];
  }
  return [-1, 0];
}

/**
 * Coloca cada beat com texto no momento em que a voz diz esse texto (na ordem da fala). Beats sem texto
 * (ênfase, recuo, cartão) mantêm o intervalo natural em relação ao vizinho e são comprimidos se não couberem.
 * Devolve false se nenhuma âncora foi encontrada (fica o esticamento proporcional).
 */
function syncToVoice(scene: Scene, timed: TimedBeat[], words: VoiceWord[]): boolean {
  const spoken = words.map((w) => compact(w.text));
  const natural = timed.map((x) => x.t);
  const anchor: (number | undefined)[] = [];
  let cursor = 0;
  let last = -Infinity;
  for (const beat of timed) {
    let found: number | undefined;
    for (const text of anchorTexts(scene, beat.id)) {
      const [i, n] = text ? findSpoken(spoken, text, cursor) : [-1, 0];
      if (i >= 0) { found = Math.max(ENTER, VOICE_DELAY + words[i].at - LEAD, last + MIN_GAP); cursor = i + n; last = found; break; }
    }
    anchor.push(found);
  }
  const idx = anchor.flatMap((a, i) => (a === undefined ? [] : [i]));
  if (!idx.length) return false;
  const T = natural.slice();
  for (const i of idx) T[i] = anchor[i]!;
  // Antes da primeira âncora: mesmos intervalos, terminando nela (sem começar antes da entrada).
  const f = idx[0];
  if (f > 0) {
    const span = natural[f] - natural[0];
    const avail = Math.max(0, T[f] - ENTER);
    const k = span > avail && span > 0 ? avail / span : 1;
    for (let i = 0; i < f; i++) T[i] = T[f] - (natural[f] - natural[i]) * k;
  }
  // Entre âncoras: logo depois da anterior, no ritmo natural, comprimido se a próxima chegar antes.
  for (let a = 0; a < idx.length; a++) {
    const i0 = idx[a];
    const i1 = idx[a + 1] ?? timed.length;
    if (i1 - i0 <= 1) continue;
    const span = (idx[a + 1] !== undefined ? natural[i1] : natural[i1 - 1] + timed[i1 - 1].action) - natural[i0];
    const avail = idx[a + 1] !== undefined ? T[i1] - T[i0] - MIN_GAP / 2 : Infinity;
    const k = span > avail && span > 0 ? avail / span : 1;
    for (let i = i0 + 1; i < i1; i++) T[i] = T[i0] + (natural[i] - natural[i0]) * k;
  }
  timed.forEach((x, i) => {
    x.t = T[i];
    if (i < timed.length - 1) x.hold = Math.max(0, T[i + 1] - T[i] - x.action);
  });
  return true;
}

export type Transition = "gota" | "empurrar" | "mergulho" | "transformar";

/** Transição entre a cena i e a próxima: continuidade quando o conteúdo pede, variação pela semente no resto. */
function pickTransition(from: Scene, to: Scene, index: number, seed: string, prev?: Transition): Transition {
  if (from.tipo === "escolha" && to.tipo === "experimento") return "transformar";
  if (to.tipo === "fechamento") return "gota";
  const options: Transition[] = (["gota", "empurrar", "mergulho"] as Transition[]).filter((x) => x !== prev);
  return options[hash(`${seed}:t${index}:${from.tipo}>${to.tipo}`) % options.length];
}

/** Sobreposição entre cenas (a próxima começa enquanto a anterior sai). */
export const OVERLAP = 0.45;

export type ReelPlan = { scenes: (ScenePlan & { start: number; transition: Transition | null })[]; signatureStart: number };

export function planReel(script: Pick<ReelScript, "cenas" | "variacao">, seed: string, voiceSeconds?: number[], voiceWords?: VoiceWord[]): ReelPlan {
  const pace = script.variacao.ritmo === "dinamico" ? 0.85 : 1.05;
  let t = 0;
  let prev: Transition | undefined;
  const scenes = script.cenas.map((scene, i) => {
    const plan = planScene(scene, i, seed, pace, voiceSeconds?.[i] || undefined, voiceWords?.filter((w) => w.scene === i));
    const next = script.cenas[i + 1];
    const transition = next ? pickTransition(scene, next, i, seed, prev) : null;
    if (transition) prev = transition;
    const start = t;
    t += plan.duration - OVERLAP;
    return { ...plan, start, transition };
  });
  const last = scenes[scenes.length - 1];
  return { scenes, signatureStart: last.start + last.duration - OVERLAP };
}
