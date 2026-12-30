// Reel editorial do Instagram do Adremai (D42; revisão de ritmo de 04/11/2026): recebe o roteiro estruturado
// e validado (src/lib/content) e monta o vídeo com a linguagem dos reels aprovados. A coreografia vem dos
// beats (src/lib/content/beats.ts): acontecimentos distribuídos ao longo de cada cena, variantes de
// composição escolhidas pela semente e pelo conteúdo, transições que conectam uma cena à outra e som
// sincronizado com cada acontecimento.
import { Audio } from "@remotion/media";
import { HtmlInCanvasMotionBlur } from "@remotion/motion-blur";
import { AbsoluteFill, Easing, interpolate, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction } from "remotion";
import { hash, OVERLAP, VOICE_DELAY, type Sfx as Cue, type Transition } from "../../../src/lib/content/beats";
import { ReelScriptSchema, type ReelScript, type Scene } from "../../../src/lib/content/script";
import { buildTimeline, FPS, voiceCuts, type Timeline } from "../../../src/lib/content/timeline";
import { PontoOutro } from "../PontoOutro";
import { Splash } from "../Paint";
import { clamp, COVER, type CoverTheme, expoOut, logoChip, Grain, INK, MONO, ORANGE, PAPER, SANS, SERIF, Sfx, useFonts } from "../reels/kit";
import { OfficialSymbol } from "./marks";
import { anchorOf, SCENES, type SceneProps } from "./scenes";
import { DotGrid, TRAY_ICON, UI_SCENES } from "../interfaces/scenes";
import { Backdrop, lerp, prog } from "../cinetico/kit";
import { headWords, Headline, screenWords } from "../cinetico/headline";
import { punchAt, themeOf, type HeroProps } from "../cinetico/scenes";
import { lookIndex, LOOKS } from "../cinetico/looks";
import { RefBackdrop } from "../referencia/kit";
import { REF_LOOKS, refLookIndex, refThemeOf, type RefProps } from "../referencia/scenes";

/** Frase da legenda: cena e tempos dentro do ÁUDIO (convertidos para o tempo do vídeo pela cena). */
export type NarrationCue = { scene: number; text: string; start: number; end: number };
/** Palavra falada: início relativo ao começo da fala da cena. */
export type VoiceWord = { scene: number; text: string; at: number };
export type ReelEditorialProps = {
  script: ReelScript;
  /** Semente estável do conteúdo (id do item): escolhe variantes de composição e transições. */
  seed: string;
  /** Voz (opcional): áudio inteiro, fala de cada cena e frases com tempo, para a legenda. */
  narration: null | { src: string; sceneSeconds: number[]; segments: { start: number; end: number }[]; cues: NarrationCue[]; words?: VoiceWord[] };
  /**
   * Linguagem visual: "referencia" (padrão desde 04/12/2026, pedido do fundador: o visual do vídeo longo do
   * YouTube, inspirado nas referências do canal do Claude: interface limpa, cursores com nome, serifa digitada,
   * câmera que só avança), "cinetico" (padrão de 10/11 a 03/12/2026, pedido do fundador: o nível do vídeo de referência —
   * manchete palavra a palavra na voz, interface densa no centro, claro/escuro, zoom com desfoque), "interfaces"
   * (05/11/2026: cenas dentro de janelas de app) ou "editorial" (tipografia pura).
   */
  visual?: Visual;
  /**
   * Rodízio de visuais do cinético (fundador, 18/11/2026: variar todo dia): o dia do post (dias desde 1970). Cada
   * tipo de cena com mais de um visual troca de visual a cada dia. Sem ele, a semente decide.
   */
  rotacao?: number;
};

export type Visual = "referencia" | "cinetico" | "interfaces" | "editorial";

/** Trecho do fechamento aprovado usado na assinatura: o "a" assenta, a gota cai e "a." vira "adremai.". */

export const calculateReelMetadata: CalculateMetadataFunction<ReelEditorialProps> = ({ props }) => {
  const script = ReelScriptSchema.parse(props.script);
  const timeline = buildTimeline(script, props.narration?.sceneSeconds, props.seed, props.narration?.words);
  return { durationInFrames: timeline.frames, fps: FPS, props: { ...props, script } };
};

const PRESENCE_W = 210;
const Presence = ({ timeline }: { timeline: Timeline }) => {
  const t = useCurrentFrame() / FPS;
  const first = timeline.scenes[0];
  const enter = first.start + (first.at.enfase ?? 1);
  const pin = interpolate(t, [enter, enter + 0.6], [0, 1], { ...clamp, easing: expoOut });
  const pout = interpolate(t, [timeline.signatureStart - 0.5, timeline.signatureStart], [0, 1], clamp);
  return (
    <div style={{ position: "absolute", left: 540 - PRESENCE_W / 2, top: 140, opacity: pin * (1 - pout), filter: `blur(${(1 - pin) * 8 + pout * 8}px)`, translate: `0px ${(1 - pin) * -30}px` }}>
      <div style={logoChip(6, 14, 30)}>
        <OfficialSymbol width={PRESENCE_W} />
      </div>
    </div>
  );
};

/** Saída e entrada de cada cena conforme a transição (a cena continua viva durante a sobreposição). */
function transitionStyle(u: number, duration: number, tin: Transition | null, tout: Transition | null, anchor: [number, number]): React.CSSProperties {
  const pin = tin ? interpolate(u, [0, OVERLAP], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }) : 1;
  const pout = tout ? interpolate(u, [duration - OVERLAP, duration], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  let opacity = 1;
  let ty = 0;
  // Respiração de câmera: aproximação lenta durante a cena inteira (nunca a única ação; os beats contam a história).
  let scale = 1 + 0.035 * Math.min(1, Math.max(0, u / duration));
  let blur = 0;
  if (tin === "empurrar") ty += (1 - pin) * 900;
  // Mergulho: a cena nova cresce do fundo só quando a anterior já quase sumiu (sem texto sobre texto).
  if (tin === "mergulho") { scale *= 0.72 + 0.28 * pin; opacity *= interpolate(u, [OVERLAP * 0.45, OVERLAP + 0.05], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }); }
  // Na "gota", a cena nova só aparece quando a anterior já saiu (a gota faz a ponte, sem texto sobre texto).
  if (tin === "gota") opacity *= interpolate(u, [OVERLAP * 0.55, OVERLAP + 0.1], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });
  if (tout === "empurrar") { ty -= pout * 900; opacity *= 1 - pout; }
  if (tout === "mergulho") { scale *= 1 + pout * 1.4; opacity *= 1 - interpolate(u, [duration - OVERLAP, duration - OVERLAP * 0.45], [0, 1], clamp); blur += pout * 10; }
  if (tout === "gota") { opacity *= 1 - interpolate(u, [duration - OVERLAP, duration - OVERLAP * 0.45], [0, 1], clamp); blur += pout * 10; ty -= pout * 40; }
  if (tout === "transformar") opacity *= 1 - interpolate(u, [duration - 0.15, duration], [0, 1], clamp);
  return { opacity, translate: `0px ${ty}px`, scale, filter: blur ? `blur(${blur}px)` : undefined, transformOrigin: `${anchor[0]}px ${anchor[1]}px` };
}

/**
 * Transição calma do estilo "interfaces": a janela que sai encolhe e some; a nova chega com o próprio movimento.
 * Sem empurrões de tela inteira (o fundador pediu para não ficar rápido e confuso).
 */
function calmStyle(u: number, duration: number, tin: Transition | null, tout: Transition | null): React.CSSProperties {
  const pin = tin ? interpolate(u, [0, 0.35], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }) : 1;
  const pout = tout ? interpolate(u, [duration - 0.4, duration], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  return { opacity: pin * (1 - pout), scale: (1 + 0.025 * Math.min(1, u / duration)) * (1 - 0.05 * pout), filter: pout > 0 ? `blur(${pout * 6}px)` : undefined };
}

const SceneView = ({ timeline, index, seed, layout, visual }: { timeline: Timeline; index: number; seed: string; layout: "esquerda" | "centro"; visual: "interfaces" | "editorial" }) => {
  const u = useCurrentFrame() / FPS;
  const ts = timeline.scenes[index];
  const prev = timeline.scenes[index - 1] ?? null;
  const tin = prev?.transition ?? null;
  const tout = ts.transition;
  const ui = visual === "interfaces" ? (UI_SCENES as Record<string, unknown>)[ts.scene.tipo] : undefined;
  // A gota e o "transformar" continuam valendo nas duas linguagens (o ponto conduz o olhar até o fechamento).
  // Nas interfaces, a "gota" vira a transição calma: a bolinha que voava e estourava por cima do conteúdo
  // entre as cenas saiu (pedido do fundador em 09/11/2026: "muito ruim e fica por cima").
  const keepEditorial = !ui || tin === "transformar" || tout === "transformar" || (visual === "editorial" && (tout === "gota" || tin === "gota"));
  const style = keepEditorial ? transitionStyle(u, ts.duration, tin, tout, anchorOf(ts.scene, layout)) : calmStyle(u, ts.duration, tin, tout);
  const Component = (ui ?? SCENES[ts.scene.tipo]) as (p: SceneProps<Scene["tipo"]>) => React.ReactNode;
  return (
    <AbsoluteFill style={style}>
      <Component scene={ts.scene as never} u={u} duration={ts.duration} at={ts.at} variant={ts.variant} layout={layout} seed={seed} tin={tin} tout={tout} prev={prev?.scene ?? null} />
    </AbsoluteFill>
  );
};

/**
 * Cena do estilo "cinético": fundo próprio (claro ou escuro), herói de interface sob uma câmera que aproxima e dá
 * um leve "soco" no acontecimento principal, e a manchete no topo, no tempo da voz. Entrada e saída por zoom
 * com desfoque (a cena nova chega de perto e assenta; a que sai cresce e desfoca).
 */
/** Deslocamento do herói para cima: a legenda saiu do topo e foi para baixo (fundador, 18/11/2026). */
const HERO_LIFT = 150;

const CineSceneView = ({ timeline, index, seed, voice, rotacao, paleta }: { timeline: Timeline; index: number; seed: string; voice?: VoiceWord[]; rotacao: number; paleta?: "vice" }) => {
  const u = useCurrentFrame() / FPS;
  const ts = timeline.scenes[index];
  const d = ts.duration;
  const theme = paleta === "vice" ? "vice" : themeOf(ts.scene, index, hash(`${seed}:tema`) % 2 === 1);
  const pin = index > 0 ? interpolate(u, [0, 0.4], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }) : 1;
  const pout = ts.transition ? interpolate(u, [d - 0.4, d], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const blur = (1 - pin) * 18 + pout * 18;
  const punch = 0.03 * Math.sin(Math.PI * prog(u, punchAt(ts.scene, ts.at), 0.55));
  const cam = 1 + 0.04 * Math.min(1, u / d) + punch;
  const occurrence = timeline.scenes.slice(0, index).filter((x) => x.scene.tipo === ts.scene.tipo).length;
  const looks = LOOKS[ts.scene.tipo];
  const look = ts.scene.visual !== undefined ? ts.scene.visual % looks.length : lookIndex(ts.scene.tipo, rotacao, occurrence);
  const Hero = looks[look] as (p: HeroProps<Scene["tipo"]>) => React.ReactNode;
  const words = headWords(ts.scene, d, voice?.filter((w) => w.scene === index));
  return (
    <AbsoluteFill style={{ opacity: Math.min(1, pin * 1.4) * (1 - pout), scale: lerp(1.1, 1, pin) * lerp(1, 1.12, pout), filter: blur > 0.2 ? `blur(${blur}px)` : undefined }}>
      <Backdrop theme={theme} u={u} seed={`${seed}:${index}`} />
      <AbsoluteFill style={{ scale: cam, transformOrigin: `540px ${920 - HERO_LIFT}px`, translate: `0px ${Math.sin(u * 0.8) * 6 - HERO_LIFT}px` }}>
        <Hero scene={ts.scene as never} u={u} duration={d} at={ts.at} variant={ts.variant} layout="centro" seed={seed} tin={null} tout={null} prev={null} theme={theme} />
      </AbsoluteFill>
      <Headline theme={theme} u={u} words={words} screen={screenWords(ts.scene)} />
    </AbsoluteFill>
  );
};

/**
 * Cena do visual "referencia": papel com grade parada, herói de interface limpa e a legenda embaixo no tempo da
 * voz. A câmera só avança (aproxima 7% e sobe um pouco ao longo da cena), sem soco nem oscilação; a cena entra
 * subindo de leve e sai sumindo (transição calma, sem zoom com desfoque).
 */
const RefSceneView = ({ timeline, index, seed, voice, rotacao }: { timeline: Timeline; index: number; seed: string; voice?: VoiceWord[]; rotacao: number }) => {
  const u = useCurrentFrame() / FPS;
  const ts = timeline.scenes[index];
  const d = ts.duration;
  const theme = refThemeOf(ts.scene, index, hash(`${seed}:tema`) % 2 === 1);
  const pin = index > 0 ? interpolate(u, [0, 0.45], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) }) : 1;
  const pout = ts.transition ? interpolate(u, [d - 0.35, d], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const k = Math.min(1, Math.max(0, u / d));
  const occurrence = timeline.scenes.slice(0, index).filter((x) => x.scene.tipo === ts.scene.tipo).length;
  const Hero = REF_LOOKS[ts.scene.tipo][refLookIndex(ts.scene.tipo, rotacao, occurrence, ts.scene.visual)] as (p: RefProps<Scene["tipo"]>) => React.ReactNode;
  const words = headWords(ts.scene, d, voice?.filter((w) => w.scene === index));
  return (
    <AbsoluteFill style={{ opacity: pin * (1 - pout) }}>
      <RefBackdrop theme={theme} />
      <AbsoluteFill style={{ transformOrigin: "540px 860px", transform: `translateY(${(1 - pin) * 36 - 34 * k}px) scale(${1 + 0.07 * k})` }}>
        <Hero scene={ts.scene as never} u={u} duration={d} at={ts.at} seed={seed} theme={theme} />
      </AbsoluteFill>
      <Headline theme={theme} u={u} words={words} screen={screenWords(ts.scene)} />
    </AbsoluteFill>
  );
};

/** A gota laranja conduz o olhar: sai do ponto de saída de uma cena e pousa onde a próxima acontece. */
const Bridges = ({ timeline, layout }: { timeline: Timeline; layout: "esquerda" | "centro" }) => {
  const t = useCurrentFrame() / FPS;
  return (
    <>
      {timeline.scenes.slice(1).map((ts) => {
        const prev = timeline.scenes[ts.index - 1];
        if (prev.transition !== "gota") return null;
        const from = anchorOf(prev.scene, layout);
        const to = anchorOf(ts.scene, layout);
        const u = t - ts.start;
        if (u < -OVERLAP || u > 0.7) return null;
        const p = interpolate(u, [-OVERLAP, 0.05], [0, 1], { ...clamp, easing: Easing.inOut(Easing.quad) });
        const apex = Math.min(from[1], to[1]) - 260;
        const x = from[0] + (to[0] - from[0]) * p;
        const y = from[1] + (to[1] - from[1]) * p - 4 * (Math.min(from[1], to[1]) - apex) * p * (1 - p);
        const s = 34 + 20 * Math.sin(Math.PI * p);
        return (
          <div key={ts.index}>
            {u < 0.05 && <div style={{ position: "absolute", left: x - s / 2, top: y - s / 2, width: s, height: s, borderRadius: "50%", backgroundColor: ORANGE }} />}
            {u >= 0 && (
              <div style={{ position: "absolute", left: 0, top: to[1], width: 1080, height: 0, opacity: interpolate(u, [0.3, 0.7], [1, 0], clamp) }}>
                <Splash spec={{ at: ts.start, x: to[0], y: -6, count: 8, seed: 700 + ts.index, speed: [600, 1500], angle: [25, 80], radius: [3, 8] }} t={t} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
};

const FILE: Record<Exclude<Cue, "keys">, [string, number]> = {
  whoosh: ["whoosh.wav", 0.28], "whoosh-long": ["whoosh-long.wav", 0.32], pop: ["pop.wav", 0.4], "pop-low": ["pop-low.wav", 0.5], tick: ["tick.wav", 0.55],
  stamp: ["stamp.wav", 0.7], scribble: ["scribble.wav", 0.45], ding: ["ding.wav", 0.6], send: ["send.wav", 0.6], receive: ["receive.wav", 0.6], "splat-small": ["splat-small.wav", 0.5],
  "note-1": ["note-1.wav", 0.4], "note-2": ["note-2.wav", 0.4], "note-3": ["note-3.wav", 0.4], "note-4": ["note-4.wav", 0.4], "note-5": ["note-5.wav", 0.42], "note-6": ["note-6.wav", 0.4], "note-7": ["note-7.wav", 0.4],
};

/** Som de cada acontecimento (beats), das transições e dos detalhes de cada cena. */
const SoundDesign = ({ timeline, visual }: { timeline: Timeline; visual: Visual }) => {
  const out: React.ReactNode[] = [];
  const add = (key: string, at: number, cue: Exclude<Cue, "keys">, gain = 1) => out.push(<Sfx key={key} at={Math.max(0, at)} src={FILE[cue][0]} volume={FILE[cue][1] * gain} />);
  for (const ts of timeline.scenes) {
    for (const b of ts.beats) {
      for (const cue of b.sfx) {
        if (cue === "keys") {
          // Digitação: um clique a cada ~2 letras durante a ação do beat.
          for (let k = 0; k * 0.09 < b.action; k++) out.push(<Sfx key={`${ts.index}-${b.id}-k${k}`} at={ts.start + b.t + 0.12 + k * 0.09} src={`key-${(k % 3) + 1}.wav`} volume={0.3} />);
        } else add(`${ts.index}-${b.id}-${cue}`, ts.start + b.t, cue);
      }
    }
    if (ts.scene.tipo === "escolha") ts.scene.opcoes.forEach((_, i) => add(`${ts.index}-op${i}`, ts.start + ts.at.surgem + i * 0.22, "pop", 0.8));
    const next = timeline.scenes[ts.index + 1];
    if (ts.transition && next && visual === "cinetico") add(`${ts.index}-tz`, next.start - 0.3, "whoosh", 0.9);
    else if (ts.transition && next && visual === "referencia") add(`${ts.index}-tr`, next.start - 0.3, "whoosh", 0.45);
    else if (ts.transition && next) {
      if (ts.transition === "gota" && visual === "editorial") { add(`${ts.index}-tg`, next.start - OVERLAP, "whoosh"); add(`${ts.index}-ts`, next.start, "splat-small"); }
      if (ts.transition === "empurrar") add(`${ts.index}-te`, next.start - OVERLAP, "whoosh-long");
      if (ts.transition === "mergulho") add(`${ts.index}-tm`, next.start - OVERLAP, "whoosh-long", 1.2);
    }
  }
  return <>{out}</>;
};

/**
 * Legenda da narração: frase atual (até 6 palavras) num selo claro, embaixo e fora da faixa dos botões do
 * Instagram; a palavra dita fica em preto no tempo real da voz (tempo por palavra do ElevenLabs).
 */
const Captions = ({ cues, words, timeline, segments }: { cues: NarrationCue[]; words?: VoiceWord[]; timeline: Timeline; segments: { start: number; end: number }[] }) => {
  const t = useCurrentFrame() / FPS;
  const shift = (scene: number) => timeline.scenes[scene].start + VOICE_DELAY - segments[scene].start;
  const video = (c: NarrationCue) => ({ start: c.start + shift(c.scene), end: c.end + shift(c.scene) });
  const cue = cues.find((c, i) => {
    const v = video(c);
    const next = cues[i + 1];
    // Fica até a próxima frase da mesma cena começar (sem piscar entre frases).
    const until = next && next.scene === c.scene ? video(next).start : v.end + 0.35;
    return t >= v.start - 0.05 && t < until;
  });
  if (!cue) return null;
  const v = video(cue);
  const list = cue.text.split(" ");
  const sceneWords = (words ?? []).filter((w) => w.scene === cue.scene);
  let first = -1;
  if (sceneWords.length) {
    const rel = cue.start - segments[cue.scene].start;
    first = sceneWords.reduce((best, w, i) => (Math.abs(w.at - rel) < Math.abs(sceneWords[best].at - rel) ? i : best), 0);
  }
  const startOf = (j: number) => first >= 0 && sceneWords[first + j]
    ? timeline.scenes[cue.scene].start + VOICE_DELAY + sceneWords[first + j].at
    : v.start + (j / list.length) * (v.end - v.start);
  const k = interpolate(t, [v.start - 0.05, v.start + 0.12], [0, 1], clamp);
  return (
    <div style={{ position: "absolute", left: 80, right: 160, top: 1540, display: "flex", justifyContent: "center", opacity: k, translate: `0px ${(1 - k) * 12}px` }}>
      <div style={{ maxWidth: 840, padding: "18px 30px", borderRadius: 30, backgroundColor: "rgba(255,255,255,0.96)", boxShadow: "0 14px 34px rgba(10,10,10,0.12)", textAlign: "center", fontFamily: SANS, fontSize: 44, lineHeight: "56px", fontWeight: 600 }}>
        {list.map((w, j) => <span key={j} style={{ color: t >= startOf(j) - 0.03 ? INK : "#A49D94" }}>{w}{j < list.length - 1 ? " " : ""}</span>)}
      </div>
    </div>
  );
};

/** Voz: cada cena toca o seu trecho do áudio, começando com a cena (sincronia mesmo se a cena durar mais que a fala). */
const Voice = ({ src, timeline, segments }: { src: string; timeline: Timeline; segments: { start: number; end: number }[] }) => {
  const cuts = voiceCuts(segments, FPS);
  return (
    <>
      {timeline.scenes.map(({ start, index }) => {
        const cut = cuts[index];
        if (!cut) return null;
        // O trecho pode começar antes da primeira letra (voiceCuts); a cena adianta o mesmo tanto e a fala continua no tempo.
        const at = Math.round((start + VOICE_DELAY) * FPS) - cut.lead;
        const skip = Math.max(0, -at);
        return (
          <Sequence key={index} from={at + skip} durationInFrames={cut.to - cut.from - skip} name={`Voz ${index + 1}`} layout="none">
            <Audio src={src} trimBefore={cut.from + skip} trimAfter={cut.to} />
          </Sequence>
        );
      })}
    </>
  );
};

/**
 * Música ambiente própria (videos/scripts/make-music.mjs), no tom de dó dos efeitos: cama calma ou dinâmica
 * conforme o ritmo do roteiro (a variante sai da semente). Entra suave, abaixa sob a voz e sai na assinatura,
 * onde um acorde final resolve junto com o logotipo.
 */
const MUSIC = { base: 0.2, underVoice: 0.1, fadeIn: 1.2, fadeOut: 0.9, ending: 0.32 };
const Music = ({ timeline, ritmo, seed, voice }: { timeline: Timeline; ritmo: ReelScript["variacao"]["ritmo"]; seed: string; voice: boolean }) => {
  const track = `music/${ritmo === "dinamico" ? "dinamica" : "calma"}-${hash(`${seed}:musica`) % 2 ? "b" : "a"}.m4a`;
  const end = timeline.signatureStart + 0.15;
  const level = voice ? MUSIC.underVoice : MUSIC.base;
  return (
    <>
      <Sequence name="Música" durationInFrames={Math.ceil((end + MUSIC.fadeOut) * FPS)} layout="none">
        <Audio
          src={staticFile(track)}
          volume={(f) => {
            const t = f / FPS;
            return level * interpolate(t, [0, MUSIC.fadeIn, end - 0.2, end + MUSIC.fadeOut], [0, 1, 1, 0], { ...clamp, easing: Easing.inOut(Easing.quad) });
          }}
        />
      </Sequence>
      <Sequence name="Música: acorde final" from={Math.round(end * FPS)} layout="none">
        <Audio src={staticFile("music/final.m4a")} volume={MUSIC.ending} />
      </Sequence>
    </>
  );
};

/** Bandeja do topo (como o Reel C3): cada cena acrescenta o seu ícone; a bandeja enche conforme o vídeo avança. */
const Tray = ({ timeline }: { timeline: Timeline }) => {
  const t = useCurrentFrame() / FPS;
  const items = timeline.scenes.filter((s) => s.scene.tipo !== "fechamento");
  const gap = 92;
  const x0 = 540 - ((items.length - 1) * gap) / 2;
  const out = interpolate(t, [timeline.signatureStart - 0.6, timeline.signatureStart - 0.1], [0, 1], clamp);
  return (
    <>
      {items.map((s, i) => {
        const k = t < s.start + 0.1 ? 0 : spring({ frame: (t - s.start - 0.1) * FPS, fps: FPS, config: { damping: 11, stiffness: 180 } });
        const active = t >= s.start && t < s.start + s.duration;
        return (
          <div key={i} style={{
            position: "absolute", left: x0 + i * gap - 34, top: 318, width: 68, height: 68, borderRadius: 22, backgroundColor: active ? ORANGE : "white",
            border: `2px solid ${active ? ORANGE : "#E6E1DA"}`, boxShadow: "0 8px 20px rgba(0,0,0,0.07)", display: "flex", alignItems: "center", justifyContent: "center",
            fontFamily: SANS, fontSize: 32, fontWeight: 700, color: active ? "white" : INK, scale: Math.min(1.15, k) * (1 - out), opacity: Math.min(1, k * 2) * (1 - out),
          }}>{TRAY_ICON[s.scene.tipo] ?? "•"}</div>
        );
      })}
    </>
  );
};

export const ReelEditorial = ({ script, narration, seed, visual = "referencia", rotacao }: ReelEditorialProps) => {
  useFonts();
  const { width, height } = useVideoConfig();
  const timeline = buildTimeline(script, narration?.sceneSeconds, seed, narration?.words);
  const frame = useCurrentFrame();
  const layout = script.variacao.layout;
  const signatureFrom = Math.round(timeline.signatureStart * FPS);
  return (
    <AbsoluteFill style={{ backgroundColor: PAPER }}>
      <Sequence durationInFrames={signatureFrom + Math.round(0.4 * FPS)} name="Cenas">
        {/* 10 amostras: com 5, objeto rápido virava cópias nítidas em vez de rastro (revisão de 05/11/2026). */}
        <HtmlInCanvasMotionBlur width={width} height={height} samples={10} shutterAngle={150}>
          <AbsoluteFill style={{ backgroundColor: PAPER }}>
            {visual === "interfaces" && <DotGrid t={frame / FPS} />}
            {visual !== "cinetico" && visual !== "referencia" && <Presence timeline={timeline} />}
            {visual === "interfaces" && <Tray timeline={timeline} />}
            {timeline.scenes.map((ts) => (
              <Sequence key={ts.index} from={Math.round(ts.start * FPS)} durationInFrames={Math.ceil(ts.duration * FPS)} name={`${ts.index + 1}. ${ts.scene.tipo} · ${ts.variant}`}>
                {visual === "referencia"
                  ? <RefSceneView timeline={timeline} index={ts.index} seed={seed} voice={narration?.words} rotacao={rotacao ?? hash(`${seed}:rotacao`) % 1000} />
                  : visual === "cinetico"
                  ? <CineSceneView timeline={timeline} index={ts.index} seed={seed} voice={narration?.words} rotacao={rotacao ?? hash(`${seed}:rotacao`) % 1000} paleta={script.paleta} />
                  : <SceneView timeline={timeline} index={ts.index} seed={seed} layout={layout} visual={visual} />}
              </Sequence>
            ))}
            {visual === "editorial" && <Bridges timeline={timeline} layout={layout} />}
          </AbsoluteFill>
        </HtmlInCanvasMotionBlur>
      </Sequence>

      {/* Assinatura (identidade v2): o trilho se abre, O Ponto nasce e entra "adremai." com a frase da marca. */}
      <Sequence from={signatureFrom} name="Assinatura">
        <AbsoluteFill style={{ opacity: interpolate(frame - signatureFrom, [0, 0.3 * FPS], [0, 1], clamp) }}>
          <PontoOutro serif={SERIF} />
        </AbsoluteFill>
      </Sequence>

      {narration && (
        <>
          <Voice src={narration.src} timeline={timeline} segments={narration.segments} />
          {/* Legenda sincronizada (fundador, 09/11/2026: "precisamos de legendas"). No cinético, a manchete do topo é a legenda. */}
          {visual !== "cinetico" && visual !== "referencia" && <Captions cues={narration.cues} words={narration.words} timeline={timeline} segments={narration.segments} />}
        </>
      )}
      <Music timeline={timeline} ritmo={script.variacao.ritmo} seed={seed} voice={!!narration} />
      <SoundDesign timeline={timeline} visual={visual} />
      <Grain />
    </AbsoluteFill>
  );
};

/**
 * Capa do Reel (JPEG 1080×1920), num dos três modelos fixos da identidade v2. O título fica no miolo, que
 * sobrevive aos recortes 3:4 e 1:1 do perfil; embaixo, o trilho com O Ponto.
 */
export const ReelCover = ({ script, coverTheme }: ReelEditorialProps & { coverTheme?: CoverTheme }) => {
  useFonts();
  const theme = coverTheme ?? "entrega";
  const c = COVER[theme];
  const lines = script.capa.linhas;
  const size = Math.min(132, Math.floor(820 / (Math.max(...lines.map((l) => l.length)) * 0.5)));
  const kicker = theme === "vive" ? c.label : [c.label, script.capa.rotulo].filter(Boolean).join(" · ");
  return (
    <AbsoluteFill style={{ backgroundColor: c.bg }}>
      <div style={{ position: "absolute", left: 110, right: 130, top: 520 }}>
        <div style={{ fontFamily: MONO, fontWeight: 500, fontSize: 30, letterSpacing: "0.14em", color: c.kicker, textTransform: "uppercase", marginBottom: 34 }}>{kicker}</div>
        <div style={{ fontFamily: SERIF, fontStyle: c.italic ? "italic" : "normal", fontWeight: c.italic ? 400 : 450, fontSize: size, lineHeight: `${Math.round(size * 1.1)}px`, color: c.title }}>
          {lines.map((l, k) => (
            <div key={k} style={{ whiteSpace: "nowrap" }}>
              {l.replace(/\.$/, "")}
              {l.endsWith(".") && <span style={{ color: c.accent }}>.</span>}
            </div>
          ))}
        </div>
      </div>
      {/* O trilho atravessa a capa e O Ponto nasce sobre ele (no Papel, o trilho vira linha Noite). */}
      <div style={{ position: "absolute", left: 110, right: 110, top: 1300, height: 3, backgroundColor: c.dark ? PAPER : INK, opacity: 0.85 }} />
      <div style={{ position: "absolute", left: 110, top: 1300 - 36, width: 72, height: 36, overflow: "hidden" }}>
        <div style={{ width: 72, height: 72, borderRadius: "50%", backgroundColor: ORANGE }} />
      </div>
      <div style={{ position: "absolute", right: 110, top: 1340, fontFamily: MONO, fontWeight: 500, fontSize: 26, letterSpacing: "0.14em", color: c.dark ? "#C6C7BB" : "#5C574C", textTransform: "uppercase" }}>adremai</div>
    </AbsoluteFill>
  );
};
