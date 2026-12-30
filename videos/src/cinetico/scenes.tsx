// Heróis do estilo "cinético": um por tipo de cena, no centro do quadro, sob a manchete. Cada acontecimento do
// roteiro (beats, sincronizados com a voz) vira um movimento de interface: contador que gira, linha que se
// desenha, ponteiro que vira, cartão que chega e é selecionado. Sem número inventado: gráficos e paredes de
// cartões são ilustrativos (sem valores) e marcados como tal quando sugerem medida.
import { Easing, interpolate } from "remotion";
import { quoteGroups } from "../../../src/lib/content/beats";
import { demoIn } from "../../../src/lib/content/brand";
import type { Scene } from "../../../src/lib/content/script";
import type { SceneProps } from "../editorial/scenes";
import {
  AdremaiAvatar, AppCard, AppIcon, Burst, CheckDot, clamp, Cursor, GLOW, HERO_TOP, HERO_W, HERO_X, INK, lerp, Live, Notice, Odometer, ORANGE, ORANGE_SOFT,
  PALETTE, Pill, pop, prog, rand, SANS, SelectBox, SERIF, type Theme, wrap,
} from "./kit";

export type HeroProps<K extends Scene["tipo"]> = SceneProps<K> & { theme: Theme };

export const fitSerif = (lines: string[], max: number, width: number) => Math.min(max, Math.floor(width / (Math.max(1, ...lines.map((l) => l.length)) * 0.47)));
export const fitSans = (lines: string[], max: number, width: number) => Math.min(max, Math.floor(width / (Math.max(1, ...lines.map((l) => l.length)) * 0.54)));
export const HEADER_H = 132;
export const INNER_X = HERO_X + 40;
export const INNER_W = HERO_W - 80;

/** Ponto final em laranja (marca). */
export const Dot = ({ text }: { text: string }) => (/\.$/.test(text) ? <>{text.slice(0, -1)}<span style={{ color: ORANGE }}>.</span></> : <>{text}</>);

export const norm = (w: string) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Texto completo da cena (as linhas do roteiro juntas). A tela nunca mostra pedaço de frase (fundador, 18/11/2026:
 * "Seu texto explica a solução. O cliente" e depois "do problema" não fazia sentido no mudo): as linhas do roteiro
 * são refeitas aqui, e a ênfase vira destaque DENTRO da frase, não um fragmento sozinho.
 */
export const fullText = (linhas: string[]) => linhas.join(" ").replace(/\s+/g, " ").trim();

/** Frases do texto (quebra depois de . ! ?). */
export const sentencesOf = (text: string) => text.match(/[^.!?…]+[.!?…]*["”]?/g)?.map((x) => x.trim()).filter(Boolean) ?? [text];

/** Palavras do texto, com a marca de quais pertencem à ênfase (primeira ocorrência, sem acento nem caixa). */
export function markWords(text: string, enfase?: string): { w: string; key: boolean }[] {
  const ws = text.split(/\s+/).filter(Boolean);
  const target = (enfase ?? "").split(/\s+/).map(norm).filter(Boolean);
  const keys = new Array(ws.length).fill(false);
  if (target.length) {
    for (let i = 0; i + target.length <= ws.length; i++) {
      if (target.every((t, j) => norm(ws[i + j]) === t)) { for (let j = 0; j < target.length; j++) keys[i + j] = true; break; }
    }
  }
  return ws.map((w, i) => ({ w, key: keys[i] }));
}

const WEAK_END = new Set(["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "e", "em", "no", "na", "nos", "nas", "que", "se", "com", "por", "para", "pra", "ao", "seu", "sua"]);

type Marked = { w: string; key: boolean };

/**
 * Quebra palavras marcadas em linhas de até `max` caracteres, frase por frase (cada frase começa numa linha nova:
 * nunca "a solução. O cliente"), com linhas equilibradas e sem terminar linha em artigo ou preposição.
 */
export function wrapMarked(ws: Marked[], max: number): Marked[][] {
  const sentences: Marked[][] = [];
  let cur: Marked[] = [];
  for (const x of ws) { cur.push(x); if (/[.!?…]["”]?$/.test(x.w)) { sentences.push(cur); cur = []; } }
  if (cur.length) sentences.push(cur);
  const out: Marked[][] = [];
  for (const sent of sentences) {
    const len = sent.reduce((n, x) => n + x.w.length + 1, -1);
    const k = Math.max(1, Math.ceil(len / max));
    const target = Math.min(max, Math.ceil(len / k) + 3);
    const lines: Marked[][] = [];
    let line: Marked[] = [];
    let n = 0;
    for (const x of sent) {
      if (line.length && n + 1 + x.w.length > target) { lines.push(line); line = []; n = 0; }
      n += (line.length ? 1 : 0) + x.w.length;
      line.push(x);
    }
    if (line.length) lines.push(line);
    // Palavra fraca no fim da linha desce para a próxima ("fala do / problema." vira "fala / do problema.").
    for (let i = 0; i < lines.length - 1; i++) {
      while (lines[i].length > 1 && WEAK_END.has(norm(lines[i][lines[i].length - 1].w))) lines[i + 1].unshift(lines[i].pop()!);
    }
    out.push(...lines);
  }
  return out;
}

/** Linhas de texto com a ênfase em laranja (acende em `lit`, 0→1). */
export const MarkedLines = ({ lines, lit, ink, glow = true }: { lines: { w: string; key: boolean }[][]; lit: number; ink: string; glow?: boolean }) => (
  <>
    {lines.map((l, i) => (
      <div key={i} style={{ whiteSpace: "nowrap" }}>
        {l.map((x, j) => (
          <span key={j} style={{ color: x.key && lit > 0 ? ORANGE : ink, textShadow: x.key && lit > 0 && glow ? GLOW : undefined }}>
            {j ? " " : ""}{x.key ? x.w : <Dot text={x.w} />}
          </span>
        ))}
      </div>
    ))}
  </>
);

// ------------------------------------------------------------------ gancho: parede de cartões em perspectiva

export const GanchoParede = ({ scene, u, at, theme, seed }: HeroProps<"gancho">) => {
  const p = PALETTE[theme];
  const cols = 7;
  const rows = 8;
  const tw = 118;
  const th = 150;
  const gap = 18;
  const enf = at.enfase ?? 1;
  const text = fullText(scene.linhas);
  const chipLines = wrapMarked(markWords(text, scene.enfase), text.length > 44 ? 20 : 16);
  const size = Math.min(fitSerif(chipLines.map((l) => l.map((x) => x.w).join(" ")), 92, 760), Math.floor(380 / (chipLines.length * 1.08)));
  const chipIn = pop(u, 0.2, 12);
  const chipTop = 735 - (chipLines.length * size * 1.08 + 70) / 2;
  const lit = prog(u, enf, 0.25);
  const tilt = lerp(56, 48, Math.min(1, u / 4));
  const r = rand(`${seed}:parede`);
  const tiles = Array.from({ length: rows * cols }, (_, i) => ({ i, c: i % cols, rr: Math.floor(i / cols), j: r() }));
  const ring = (d: number) => {
    const k = prog(u, enf + d, 1.1, Easing.out(Easing.cubic));
    return k > 0 && k < 1 ? <div key={d} style={{ position: "absolute", left: 540 - 380 * lerp(0.5, 1.5, k), top: 735 - 150 * lerp(0.5, 1.5, k), width: 760 * lerp(0.5, 1.5, k), height: 300 * lerp(0.5, 1.5, k), borderRadius: "50%", border: `4px solid ${ORANGE}`, opacity: 1 - k }} /> : null;
  };
  return (
    <>
      <div style={{ position: "absolute", left: 0, top: 640, width: 1080, height: 1000, perspective: 1300 }}>
        <div style={{ position: "absolute", left: (1080 - (cols * tw + (cols - 1) * gap)) / 2, top: 0, rotate: `x ${tilt}deg`, transformOrigin: "50% 0%", translate: `0px ${-u * 6}px` }}>
          {tiles.map((t) => {
            const dist = Math.hypot(t.c - (cols - 1) / 2, t.rr - 1.5) / 4;
            const k = pop(u, 0.05 + dist * 0.25 + t.j * 0.1, 14);
            const fill = prog(u, enf + dist * 0.35, 0.3);
            const lift = Math.sin(Math.PI * Math.min(1, fill)) * 18;
            return (
              <div key={t.i} style={{
                position: "absolute", left: t.c * (tw + gap), top: t.rr * (th + gap), width: tw, height: th, borderRadius: 16, boxSizing: "border-box",
                backgroundColor: fill > 0.5 ? ORANGE : p.card, border: `2px solid ${fill > 0.5 ? ORANGE : p.border}`, opacity: Math.min(1, k * 1.6) * (1 - t.rr * 0.06),
                translate: `0px ${(1 - Math.min(1, k)) * 80 - lift}px`, padding: 14, boxShadow: fill > 0.5 ? "0 10px 26px rgba(217,119,87,0.4)" : undefined,
              }}>
                <div style={{ width: "70%", height: 10, borderRadius: 5, backgroundColor: fill > 0.5 ? "rgba(10,10,10,0.35)" : p.faint }} />
                <div style={{ width: "45%", height: 10, borderRadius: 5, backgroundColor: fill > 0.5 ? "rgba(10,10,10,0.25)" : p.faint, marginTop: 10 }} />
                <div style={{ width: 34, height: 34, borderRadius: 17, margin: "26px auto 0", backgroundColor: fill > 0.5 ? INK : p.faint }} />
              </div>
            );
          })}
        </div>
      </div>
      {/* brilho e anéis */}
      <div style={{ position: "absolute", left: 240, top: 600, width: 600, height: 300, borderRadius: "50%", backgroundColor: ORANGE, opacity: 0.12 + 0.25 * prog(u, enf, 0.5), filter: "blur(70px)" }} />
      {ring(0)}{ring(0.25)}
      {/* O rótulo fica sempre acima do bloco (o bloco cresce com o número de linhas e tapava o rótulo). */}
      {scene.rotulo && (
        <div style={{ position: "absolute", left: 0, right: 0, top: Math.min(500, chipTop - 100), display: "flex", justifyContent: "center" }}>
          <Pill u={u} at={(at.linha0 ?? 0) + 0.05} text={scene.rotulo} tone="tinta" size={30} />
        </div>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, top: chipTop, display: "flex", justifyContent: "center" }}>
        <div style={{
          position: "relative", padding: "34px 54px", borderRadius: 40, backgroundColor: "white", border: `3px solid ${prog(u, enf, 0.2) > 0 ? ORANGE : "#ECE7E0"}`,
          boxShadow: `0 40px 90px rgba(0,0,0,0.22)${prog(u, enf, 0.2) > 0 ? `, ${GLOW}` : ""}`, scale: chipIn * (1 + 0.06 * Math.sin(Math.PI * prog(u, enf, 0.4))),
          opacity: Math.min(1, chipIn * 2), fontFamily: SERIF, fontSize: size, lineHeight: `${Math.round(size * 1.08)}px`, color: INK, textAlign: "center",
        }}>
          {/* A frase inteira desde o primeiro quadro; a ênfase acende em laranja quando a voz chega nela. */}
          <MarkedLines lines={chipLines} lit={lit} ink={INK} glow={false} />
        </div>
      </div>
    </>
  );
};

// ------------------------------------------------------------------ afirmação: frase-chave gigante selecionada

/** Frase da afirmação que leva a ênfase (inteira) e o resto do texto. */
function claimOf(scene: Extract<Scene, { tipo: "afirmacao" }>) {
  const sentences = sentencesOf(fullText(scene.linhas));
  const target = norm(scene.enfase ?? "");
  let i = target ? sentences.findIndex((x) => norm(x).includes(target)) : -1;
  if (i < 0) i = sentences.length - 1;
  return { main: sentences[i], rest: sentences.filter((_, j) => j !== i).join(" "), index: i };
}

export const AfirmacaoGigante = ({ scene, u, at, theme }: HeroProps<"afirmacao">) => {
  const p = PALETTE[theme];
  const { main, rest } = claimOf(scene);
  const keyLines = wrapMarked(markWords(main, scene.enfase), main.length <= 28 ? 14 : main.length <= 56 ? 20 : 26);
  const plain = keyLines.map((l) => l.map((x) => x.w).join(" "));
  const size = Math.min(fitSerif(plain, 168, 900), Math.floor(520 / (keyLines.length * 1.04)));
  const lh = Math.round(size * 1.04);
  const k = pop(u, (at.linha0 ?? 0) + 0.05, 12);
  const lit = prog(u, at.enfase, 0.25);
  const top = 560;
  const blockH = keyLines.length * lh;
  const widest = Math.max(...plain.map((l) => l.length)) * size * 0.47;
  const cardY = top + blockH + 90;
  const restLines = wrap(rest, 26);
  const cardSize = fitSerif(restLines, 50, INNER_W);
  return (
    <>
      <div style={{ position: "absolute", left: 0, right: 0, top: 470, textAlign: "center", fontFamily: SANS, fontSize: 28, fontWeight: 800, letterSpacing: "0.16em", textTransform: "uppercase", color: ORANGE, opacity: prog(u, at.rotulo, 0.4) }}>
        {scene.rotulo}
      </div>
      <SelectBox u={u} at={at.enfase} x={540 - widest / 2 - 34} y={top - 18} w={widest + 68} h={blockH + 30} />
      <div style={{
        position: "absolute", left: 0, right: 0, top, textAlign: "center", fontFamily: SERIF, fontSize: size, lineHeight: `${lh}px`,
        color: p.ink, opacity: Math.min(1, k * 2), scale: lerp(1.35, 1, Math.min(1, k)) * (1 + 0.05 * Math.sin(Math.PI * lit)),
        filter: k < 1 ? `blur(${(1 - Math.min(1, k)) * 10}px)` : undefined,
      }}>
        <MarkedLines lines={keyLines} lit={lit} ink={p.ink} />
      </div>
      {scene.apoio
        ? <Notice theme={theme} u={u} at={at.apoio} title="Na prática" text={scene.apoio} y={cardY} />
        : rest && (
          <AppCard theme={theme} u={u} at={(at.linha0 ?? 0) + 0.3} y={cardY} pad={44}>
            <div style={{ fontFamily: SERIF, fontSize: cardSize, lineHeight: 1.15, color: p.ink }}>
              {restLines.map((l, i) => <div key={i}><Dot text={l} /></div>)}
            </div>
          </AppCard>
        )}
    </>
  );
};

// ------------------------------------------------------------------ lista: linhas de app que chegam e são marcadas

const ListaHero = ({ scene, u, at, theme }: HeroProps<"lista">) => {
  const p = PALETTE[theme];
  const n = scene.itens.length;
  const count = scene.itens.reduce((c, _, i) => (u >= (at[`item${i}`] ?? 99) ? i + 1 : c), 0);
  const active = count - 1;
  const recap = at.recapitula;
  const recapOn = u >= recap;
  const rowH = (i: number) => (scene.itens[i].detalhe ? 190 : 132);
  const tops = scene.itens.map((_, i) => scene.itens.slice(0, i).reduce((s, _x, j) => s + rowH(j) + 18, 0));
  const cardY = HERO_TOP + 40;
  // Mesmo tamanho de letra em todas as linhas (o rótulo mais longo decide).
  const labelSize = fitSans(scene.itens.map((it) => it.rotulo), 50, 560);
  return (
    <>
      <AppCard theme={theme} u={u} at={at.titulo ?? 0} y={cardY} title={scene.titulo} sub={`${n} itens`} glyph="≡"
        right={<div style={{ fontFamily: SANS, fontSize: 44, fontWeight: 800, color: p.ink }}><Odometer value={String(count)} prev={String(Math.max(0, count - 1))} u={u} at={at[`item${Math.max(0, active)}`]} size={44} color={recapOn ? ORANGE : p.ink} /><span style={{ color: p.sub }}>/{n}</span></div>}>
        <div style={{ position: "relative", height: tops[n - 1] + rowH(n - 1) }}>
          {scene.itens.map((it, i) => {
            const k = pop(u, at[`item${i}`], 13);
            const on = i === active && !recapOn;
            return (
              <div key={i} style={{
                position: "absolute", left: 0, right: 0, top: tops[i], height: rowH(i), boxSizing: "border-box", display: "flex", alignItems: "center", gap: 26, padding: "0 28px",
                borderRadius: 26, backgroundColor: on ? ORANGE_SOFT : p.faint, border: `3px solid ${on ? ORANGE : "transparent"}`, opacity: Math.min(1, k * 1.8),
                translate: `${(1 - Math.min(1, k)) * 420}px 0px`, scale: on ? 1.02 : 1,
              }}>
                <AppIcon glyph={String(i + 1)} size={72} tone={on || recapOn ? "laranja" : "tinta"} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: SANS, fontSize: labelSize, fontWeight: 800, color: p.ink }}>{it.rotulo}</div>
                  {it.detalhe && <div style={{ fontFamily: SANS, fontSize: 32, lineHeight: 1.3, color: p.sub, marginTop: 4 }}>{it.detalhe}</div>}
                </div>
                {recapOn ? <CheckDot u={u} at={recap + i * 0.1} theme={theme} size={52} /> : on ? <Pill u={u} at={(at[`item${i}`] ?? 0) + 0.2} text="novo" tone="contorno" size={24} /> : null}
              </div>
            );
          })}
          {/* Dentro da área das linhas: a caixa fica centrada na linha por construção (não depende da altura do cabeçalho). */}
          {active >= 0 && !recapOn && <SelectBox key={active} u={u} at={(at[`item${active}`] ?? 0) + 0.15} x={-10} y={tops[active] - 10} w={INNER_W - 4 + 20} h={rowH(active) + 20} fill={false} radius={30} />}
        </div>
      </AppCard>
    </>
  );
};

// ------------------------------------------------------------------ contraste: ponteiro que vira do "antes" para o "depois"

export const ContrasteMedidor = ({ scene, u, at, theme }: HeroProps<"contraste">) => {
  const p = PALETTE[theme];
  const cardY = HERO_TOP + 30;
  const swing = pop(u, at.descarta, 9);
  const born = prog(u, at.antes, 0.5);
  const angle = lerp(-62, 58, Math.min(1.08, swing)) + (born < 1 ? (1 - born) * -30 : 0) + Math.sin(u * 2.2) * 1.2;
  const track = prog(u, at.titulo ?? 0, 0.9, Easing.inOut(Easing.cubic));
  const cx = 420;
  const cy = 380;
  const R = 320;
  const arc = (a0: number, a1: number) => {
    const pt = (a: number) => [cx + R * Math.sin((a * Math.PI) / 180), cy - R * Math.cos((a * Math.PI) / 180)];
    const [x0, y0] = pt(a0);
    const [x1, y1] = pt(a1);
    return `M ${x0} ${y0} A ${R} ${R} 0 0 1 ${x1} ${y1}`;
  };
  const after = u >= (at.descarta ?? 99) + 0.2;
  const strike = prog(u, at.descarta, 0.45, Easing.inOut(Easing.cubic));
  const showAfter = u >= (at.depois ?? 99) - 0.05;
  const textY = cardY + HEADER_H + 470;
  const side = showAfter ? scene.depois : scene.antes;
  const tLines = wrap(side.texto, 30);
  const tSize = fitSans(tLines, 42, INNER_W - 40);
  const tk = pop(u, showAfter ? at.depois : at.antes, 13);
  return (
    <>
      <AppCard theme={theme} u={u} at={0} y={cardY} title={scene.titulo} sub="antes → depois" glyph="↔" right={<Live u={u} theme={theme} text="medindo" />}>
        <svg width={840} height={440} viewBox="0 0 840 440" style={{ display: "block" }}>
          <path d={arc(-90, 90)} fill="none" stroke={p.faint} strokeWidth={44} strokeLinecap="round" />
          <path d={arc(-90, 0)} fill="none" stroke={p.dim} strokeWidth={44} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - track} opacity={0.6} />
          <path d={arc(0, 90)} fill="none" stroke={ORANGE} strokeWidth={44} strokeLinecap="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - Math.max(0, track * 2 - 1)} opacity={after ? 1 : 0.55} />
          {Array.from({ length: 19 }, (_, i) => {
            const a = -90 + i * 10;
            const s = Math.sin((a * Math.PI) / 180);
            const c = Math.cos((a * Math.PI) / 180);
            return <line key={i} x1={cx + (R - 46) * s} y1={cy - (R - 46) * c} x2={cx + (R - (i % 3 === 0 ? 78 : 64)) * s} y2={cy - (R - (i % 3 === 0 ? 78 : 64)) * c} stroke={p.sub} strokeWidth={i % 3 === 0 ? 4 : 2} opacity={track} />;
          })}
          <g style={{ transform: `rotate(${angle}deg)`, transformOrigin: `${cx}px ${cy}px`, opacity: born }}>
            <line x1={cx} y1={cy} x2={cx} y2={cy - R + 70} stroke={after ? ORANGE : p.ink} strokeWidth={12} strokeLinecap="round" />
          </g>
          <circle cx={cx} cy={cy} r={26} fill={p.card} stroke={after ? ORANGE : p.ink} strokeWidth={8} opacity={born} />
          <text x={cx - R} y={cy + 52} textAnchor="middle" fontFamily={SANS} fontSize={30} fontWeight={800} fill={p.sub}>{scene.antes.rotulo}</text>
          <text x={cx + R} y={cy + 52} textAnchor="middle" fontFamily={SANS} fontSize={30} fontWeight={800} fill={after ? ORANGE : p.sub}>{scene.depois.rotulo}</text>
        </svg>
      </AppCard>
      {/* texto do lado atual: o "antes" é riscado; o "depois" chega selecionado */}
      <div style={{ position: "absolute", left: HERO_X + 20, right: HERO_X + 20, top: textY, opacity: Math.min(1, tk * 1.8), translate: `0px ${(1 - Math.min(1, tk)) * 60}px` }}>
        <div style={{ position: "relative", padding: "30px 40px", borderRadius: 30, backgroundColor: showAfter ? "white" : p.card, border: `3px solid ${showAfter ? ORANGE : p.border}`, boxShadow: showAfter ? GLOW : undefined }}>
          <div style={{ fontFamily: SANS, fontSize: 24, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: showAfter ? ORANGE : p.sub }}>{side.rotulo}</div>
          <div style={{ position: "relative", fontFamily: SANS, fontSize: tSize, lineHeight: 1.3, fontWeight: 700, color: showAfter ? INK : p.ink, marginTop: 8 }}>
            {tLines.map((l, i) => (
              <div key={i} style={{ position: "relative", display: "table" }}>
                {l}
                {!showAfter && strike > 0 && <div style={{ position: "absolute", left: -6, top: "55%", height: 6, borderRadius: 3, width: `calc(${Math.min(1, strike * tLines.length - i) * 100}% + 12px)`, backgroundColor: ORANGE, opacity: strike * tLines.length - i > 0 ? 1 : 0 }} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
};

// ------------------------------------------------------------------ conversa: app de mensagens

const CHAT_CARD_H = 950;
/** Altura útil das mensagens: cartão menos cabeçalho (medido no quadro: ~148 com a folga) e respiro de baixo. */
const CHAT_H = CHAT_CARD_H - 148 - 44;

/** Altura aproximada de um balão (38 px, ~30 caracteres por linha) mais o espaço entre balões. */
const bubbleH = (m: { de: string; texto: string }) => Math.ceil(m.texto.length / 30) * 51 + 48 + 26 + (m.de === "fundador" ? 34 : 0);

/**
 * Conversa (melhorada em 18/11/2026, fundador: "melhore a parte 2"): o cartão tem a altura da conversa (sem
 * metade vazia); o cabeçalho diz qual startup fictícia é; antes da primeira mensagem, enquanto a voz apresenta o
 * exemplo, aparece o aviso "exemplo fictício" e o fundador já está digitando (o cartão nunca fica vazio).
 */
const ConversaHero = ({ scene, u, at, theme }: HeroProps<"conversa">) => {
  const p = PALETTE[theme];
  const demo = demoIn(`${scene.narracao} ${scene.mensagens.map((m) => m.texto).join(" ")}`);
  const intro = 120;
  const chatH = Math.min(CHAT_H, intro + scene.mensagens.reduce((n, m) => n + bubbleH(m), 0) + 20);
  const cardH = Math.min(CHAT_CARD_H, chatH + 148 + 44);
  const cardY = HERO_TOP + 20 + Math.max(0, (CHAT_CARD_H - cardH) / 2) * 0.6;
  const first = at.msg0 ?? 0.6;
  const firstFounder = scene.mensagens[0]?.de === "fundador";
  const waiting = u < first - 0.05;
  const kChip = pop(u, 0.15, 12);
  return (
    <AppCard theme={theme} u={u} at={0} y={cardY} h={cardH} title={demo ? demo.name : "Conversa"} sub={demo ? `${demo.description}` : "fundador · Adremai"} glyph={demo ? demo.name[0] : "a"} right={<Live u={u} theme={theme} text="online" />}>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 22, opacity: Math.min(1, kChip * 2), scale: Math.min(1, kChip) }}>
        <div style={{ padding: "10px 24px", borderRadius: 999, backgroundColor: p.faint, fontFamily: SANS, fontSize: 24, fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: p.sub }}>
          {demo ? `${demo.label} · exemplo` : "exemplo fictício"}
        </div>
      </div>
      {/* Área das mensagens com recorte: o que não cabe sai por cima, atrás do cabeçalho (nunca sobre ele). Com
          margem automática, a conversa fica no topo enquanto cabe e passa a acompanhar a última mensagem depois. */}
      <div style={{ height: chatH - intro + 40, overflow: "hidden", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 26, flexShrink: 0, marginBottom: "auto" }}>
        {waiting && (
          <div style={{ display: "flex", flexDirection: firstFounder ? "row-reverse" : "row", alignItems: "flex-end", gap: 16, opacity: Math.min(1, pop(u, 0.45, 12) * 2) }}>
            {firstFounder
              ? <div style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: INK, border: `2px solid ${p.border}`, color: "#F7F3EF", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 800, fontSize: 28, flexShrink: 0 }}>F</div>
              : <AdremaiAvatar size={60} />}
            <div style={{ padding: "24px 32px", borderRadius: firstFounder ? "34px 34px 10px 34px" : "34px 34px 34px 10px", backgroundColor: firstFounder ? p.faint : ORANGE, color: firstFounder ? p.sub : INK, fontFamily: SANS, fontSize: 38, lineHeight: 1.35, letterSpacing: 8 }}>
              {[0, 1, 2].map((d) => <span key={d} style={{ opacity: 0.35 + 0.65 * Math.abs(Math.sin(u * 6 + d)) }}>●</span>)}
            </div>
          </div>
        )}
        {scene.mensagens.map((m, i) => {
          const t = at[`msg${i}`];
          const k = pop(u, t, 13);
          if (k <= 0) return null;
          const founder = m.de === "fundador";
          const typing = !founder && u < (t ?? 0) + 0.45;
          const shown = founder ? m.texto.slice(0, Math.max(0, Math.floor((u - (t ?? 0)) * 60))) : m.texto;
          return (
            <div key={i} style={{ display: "flex", flexDirection: founder ? "row-reverse" : "row", alignItems: "flex-end", gap: 16, scale: Math.min(1, k), transformOrigin: founder ? "100% 100%" : "0% 100%", opacity: Math.min(1, k * 2) }}>
              {founder
                ? <div style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: INK, border: `2px solid ${p.border}`, color: "#F7F3EF", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontWeight: 800, fontSize: 28, flexShrink: 0 }}>F</div>
                : <AdremaiAvatar size={60} />}
              <div style={{ maxWidth: 640 }}>
                <div style={{
                  padding: "24px 32px", borderRadius: founder ? "34px 34px 10px 34px" : "34px 34px 34px 10px", backgroundColor: founder ? p.faint : ORANGE,
                  color: INK, fontFamily: SANS, fontSize: 38, lineHeight: 1.35, fontWeight: founder ? 500 : 700, ...(founder ? { color: p.ink } : {}),
                }}>
                  {typing ? <span style={{ letterSpacing: 8 }}>{[0, 1, 2].map((d) => <span key={d} style={{ opacity: 0.35 + 0.65 * Math.abs(Math.sin((u - (t ?? 0)) * 9 + d)) }}>●</span>)}</span> : shown}
                </div>
                {founder && <div style={{ textAlign: "right", fontFamily: SANS, fontSize: 22, color: u > (t ?? 0) + m.texto.length / 60 + 0.2 ? ORANGE : p.sub, marginTop: 6 }}>✓✓ lida</div>}
              </div>
            </div>
          );
        })}
      </div>
      </div>
    </AppCard>
  );
};

// ------------------------------------------------------------------ documento: tabela que se preenche

const DocumentoHero = ({ scene, u, at, theme }: HeroProps<"documento">) => {
  const p = PALETTE[theme];
  const cardY = HERO_TOP + 30;
  const n = scene.linhas.length;
  const typed = scene.titulo.slice(0, Math.max(0, Math.floor((u - (at.titulo ?? 99)) * 20)));
  // Estimativa de 0,47 em por letra subestima títulos com maiúsculas: margem de 15% para caber em uma linha.
  const tSize = fitSerif([scene.titulo], 100, INNER_W * 0.85);
  const latest = scene.linhas.reduce((c, _, i) => (u >= (at[`linha${i}`] ?? 99) ? i : c), -1);
  const closed = u >= (at.fecha ?? 99);
  return (
    <>
      <AppCard theme={theme} u={u} at={at.cartao ?? 0} y={cardY} title={scene.rotulo} sub="documento" glyph="¶" right={<Live u={u} theme={theme} text={closed ? "salvo" : "sincronizando"} />}>
        <div style={{ fontFamily: SERIF, fontSize: tSize, color: p.ink, minHeight: tSize * 1.15 }}>
          {typed}
          {u >= (at.titulo ?? 99) && (typed.length < scene.titulo.length || Math.floor(u * 2.4) % 2 === 0) && !closed && <span style={{ display: "inline-block", width: 5, height: "0.85em", backgroundColor: ORANGE, marginLeft: 6, verticalAlign: "-0.08em" }} />}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", fontFamily: SANS, fontSize: 22, fontWeight: 800, letterSpacing: "0.14em", color: p.sub, marginTop: 26, paddingBottom: 12, borderBottom: `2px solid ${p.border}` }}>
          <span>CAMPO</span><span>CONTEÚDO</span>
        </div>
        {scene.linhas.map((l, i) => {
          const t = at[`linha${i}`];
          const k = pop(u, t, 12);
          const sweep = prog(u, t, 0.45, Easing.out(Easing.cubic));
          const fade = interpolate(u, [(t ?? 0) + 0.6, (t ?? 0) + 1.4], [1, 0], clamp);
          return (
            <div key={i} style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, padding: "34px 6px", borderBottom: i < n - 1 ? `2px solid ${p.faint}` : undefined, opacity: Math.min(1, k * 1.6), translate: `${(1 - Math.min(1, k)) * -80}px 0px` }}>
              <div style={{ position: "absolute", left: -10, top: 6, bottom: 6, width: `${sweep * 100}%`, borderRadius: 14, backgroundColor: ORANGE_SOFT, opacity: fade }} />
              <span style={{ position: "relative", fontFamily: SANS, fontSize: 40, fontWeight: 800, color: p.ink }}>{l.chave}</span>
              <span style={{ position: "relative", display: "flex", alignItems: "center", gap: 14 }}>
                {i === latest && !closed && <Pill u={u} at={(t ?? 0) + 0.25} text="novo" size={24} />}
                <span style={{ fontFamily: SANS, fontSize: 36, fontWeight: 600, color: p.ink, opacity: 0.85, textAlign: "right" }}>{l.valor}</span>
              </span>
            </div>
          );
        })}
      </AppCard>
      <SelectBox u={u} at={at.fecha} x={INNER_X - 16} y={cardY + HEADER_H - 4} w={Math.min(INNER_W + 32, scene.titulo.length * tSize * 0.47 + 40)} h={tSize * 1.2 + 16} />
      <div style={{ position: "absolute", left: 0, right: 0, top: cardY + HEADER_H + tSize * 1.2 + 130 + n * 118 + 70, display: "flex", justifyContent: "center" }}>
        <Pill u={u} at={(at.fecha ?? 99) + 0.15} text="pronto para usar" size={34} />
      </div>
    </>
  );
};

// ------------------------------------------------------------------ passos: contador + esteira de cartões

export const PassosEsteira = ({ scene, u, at, theme }: HeroProps<"passos">) => {
  const p = PALETTE[theme];
  const n = scene.passos.length;
  const reached = scene.passos.reduce((c, _, i) => (u >= (at[`passo${i}`] ?? 99) ? i : c), -1);
  const pan = prog(u, at.panorama, 0.8, Easing.inOut(Easing.cubic));
  const cardY = HERO_TOP + 20;
  const CW = 360;
  const STEP = 392;
  const conveyorY = cardY + 400;
  let shift = 0;
  for (let j = 1; j < n; j++) shift += STEP * Math.min(1, pop(u, at[`passo${j}`], 15));
  const totalW = n * STEP - 30;
  const fitS = Math.min(1, 940 / totalW);
  const shiftPan = ((n - 1) * STEP) / 2;
  const s = lerp(shift, shiftPan, pan);
  const scale = lerp(1, fitS, pan);
  return (
    <>
      <AppCard theme={theme} u={u} at={at.titulo ?? 0} y={cardY} h={360} title={scene.titulo} sub="em ordem" glyph="→" right={<Live u={u} theme={theme} text={pan > 0.5 ? "completo" : "em andamento"} />}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 10 }}>
          <Odometer value={String(Math.max(0, reached + 1))} prev={String(Math.max(0, reached))} u={u} at={at[`passo${Math.max(0, reached)}`]} size={130} color={pan > 0.5 ? ORANGE : p.ink} />
          <span style={{ fontFamily: SANS, fontSize: 64, fontWeight: 800, color: p.sub, marginBottom: 18 }}>/{n}</span>
        </div>
        <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
          {scene.passos.map((_, i) => (
            <div key={i} style={{ flex: 1, height: 18, borderRadius: 9, backgroundColor: p.faint, overflow: "hidden" }}>
              <div style={{ width: `${prog(u, at[`passo${i}`], 0.45) * 100}%`, height: "100%", backgroundColor: ORANGE, borderRadius: 9 }} />
            </div>
          ))}
        </div>
      </AppCard>
      <div style={{ position: "absolute", left: 0, top: conveyorY, width: 1080, height: 460, scale, transformOrigin: "540px 200px" }}>
        {scene.passos.map((step, i) => {
          const x = 540 - CW / 2 + i * STEP - s;
          const k = pop(u, (at.titulo ?? 0) + 0.25 + i * 0.1, 13);
          const current = i === reached && pan < 0.5;
          const done = u >= (at[`passo${i + 1}`] ?? at.panorama ?? 99);
          const lines = wrap(step, 13);
          return (
            <div key={i} style={{
              position: "absolute", left: x, top: current ? -20 : 0, width: CW, height: 440, boxSizing: "border-box", padding: 32, borderRadius: 34,
              backgroundColor: p.card, border: `${current ? 4 : 2}px solid ${current || done ? ORANGE : p.border}`, boxShadow: current ? `${p.shadow}, ${GLOW}` : p.shadow,
              opacity: Math.min(1, k * 1.6) * (current || pan > 0 ? 1 : reached < 0 || i > reached ? 0.7 : 0.85), scale: current ? 1.06 : 0.94,
              translate: `${(1 - Math.min(1, k)) * 300}px 0px`, display: "flex", flexDirection: "column", justifyContent: "space-between",
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div style={{ width: 66, height: 66, borderRadius: 33, backgroundColor: i <= reached ? ORANGE : p.faint, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: 38, color: INK }}>{i + 1}</div>
                <CheckDot u={u} at={done ? at[`passo${i + 1}`] ?? at.panorama : undefined} theme={theme} size={50} />
              </div>
              <div style={{ fontFamily: SANS, fontSize: fitSans(lines, 46, CW - 64), lineHeight: 1.18, fontWeight: 800, color: p.ink }}>
                {lines.map((l, j) => <div key={j}>{l}</div>)}
              </div>
              <div style={{ fontFamily: SANS, fontSize: 22, fontWeight: 700, letterSpacing: "0.1em", color: p.sub }}>ETAPA {i + 1}</div>
            </div>
          );
        })}
      </div>
    </>
  );
};

// ------------------------------------------------------------------ destaque: post do @adremai com reações

const DestaqueHero = ({ scene, u, at, theme }: HeroProps<"destaque">) => {
  const p = PALETTE[theme];
  const groups = quoteGroups(scene.citacao);
  const lines = wrap(scene.citacao, 20);
  const size = fitSerif(lines, 80, INNER_W);
  const cardY = HERO_TOP + 60;
  const like = pop(u, at.enfase, 8);
  // Cada palavra pertence a um grupo (revelação no tempo do trecho falado).
  const wordGroup: number[] = [];
  groups.forEach((g, gi) => g.split(/\s+/).forEach(() => wordGroup.push(gi)));
  let wi = 0;
  const lastGroup = groups.length - 1;
  const heartX = INNER_X + 32;
  return (
    <>
      <AppCard theme={theme} u={u} at={at.abre ?? 0} y={cardY} title="adremai" sub={scene.autoria ?? "seu cofundador de IA"} glyph="a." right={<span style={{ fontFamily: SANS, fontSize: 40, color: p.sub }}>···</span>}>
        <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.12, color: p.ink, marginTop: 6 }}>
          {lines.map((l, i) => (
            <div key={i}>
              {l.split(" ").map((w, j) => {
                const g = wordGroup[wi++] ?? lastGroup;
                const t = (at[`trecho${g}`] ?? 0) + j * 0.04;
                const k = pop(u, t, 13);
                const hot = g === lastGroup && u >= (at.enfase ?? 99);
                return <span key={j} style={{ display: "inline-block", whiteSpace: "pre", opacity: Math.min(1, k * 2), translate: `0px ${(1 - Math.min(1, k)) * 30}px`, color: hot ? ORANGE : p.ink, textShadow: hot ? GLOW : undefined }}>{w}{" "}</span>;
              })}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 36, marginTop: 40, alignItems: "center" }}>
          <svg width={66} height={66} viewBox="0 0 24 24" style={{ scale: 1 + 0.4 * Math.sin(Math.PI * Math.min(1, like)) }}>
            <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={like > 0.2 ? ORANGE : "none"} stroke={like > 0.2 ? ORANGE : p.ink} strokeWidth={1.8} />
          </svg>
          <svg width={60} height={60} viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke={p.ink} strokeWidth={1.8} strokeLinejoin="round" /></svg>
          <svg width={60} height={60} viewBox="0 0 24 24"><path d="M3 11 L21 4 L14 21 L11 13 Z" fill="none" stroke={p.ink} strokeWidth={1.8} strokeLinejoin="round" /></svg>
          <div style={{ flex: 1 }} />
          <svg width={60} height={60} viewBox="0 0 24 24" style={{ scale: 1 + 0.3 * Math.sin(Math.PI * Math.min(1, pop(u, (at.enfase ?? 0) + 0.25, 8))) }}>
            <path d="M6 3h12v18l-6-4-6 4z" fill={u > (at.enfase ?? 99) + 0.3 ? p.ink : "none"} stroke={p.ink} strokeWidth={1.8} strokeLinejoin="round" />
          </svg>
        </div>
      </AppCard>
      <Burst u={u} at={at.enfase} x={heartX + 33} y={cardY + HEADER_H + 6 + lines.length * size * 1.12 + 40 + 33} />
      <div style={{ position: "absolute", left: 0, right: 0, top: cardY + HEADER_H + lines.length * size * 1.12 + 240, display: "flex", justifyContent: "center" }}>
        <Pill u={u} at={(at.enfase ?? 99) + 0.35} text="salvo para revisar" tone="tinta" size={34} />
      </div>
    </>
  );
};

// ------------------------------------------------------------------ fechamento: a frase final assenta

const FechamentoHero = ({ scene, u, at, theme, duration }: HeroProps<"fechamento">) => {
  const p = PALETTE[theme];
  // Cada frase começa numa linha nova (nunca "aberta. Link na / bio."); a frase da ênfase fica laranja.
  const target = norm(scene.enfase ?? "");
  const groups = sentencesOf(scene.linha).map((s) => ({ key: Boolean(target) && norm(s).includes(target), lines: wrap(s, 18) }));
  const lines = groups.flatMap((g) => g.lines);
  const keyLine = groups.flatMap((g) => g.lines.map(() => g.key));
  const lit = prog(u, at.enfase ?? (at.linha ?? 0) + 0.25 + lines.length * 0.2, 0.35);
  const size = fitSerif(lines, 120, 900);
  const lh = Math.round(size * 1.08);
  const top = 900 - (lines.length * lh) / 2;
  let k0 = 0;
  const under = prog(u, (at.linha ?? 0) + 0.6, 0.6, Easing.inOut(Easing.cubic));
  // A frase sai antes de a assinatura ("a." → "adremai.") entrar por cima.
  const leave = interpolate(u, [duration - 1.0, duration - 0.5], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) });
  return (
    <div style={{ position: "absolute", inset: 0, opacity: 1 - leave, scale: lerp(1, 0.94, leave), filter: leave > 0 ? `blur(${leave * 12}px)` : undefined }}>
      <div style={{ position: "absolute", left: 0, right: 0, top, textAlign: "center", fontFamily: SERIF, fontSize: size, lineHeight: `${lh}px`, color: p.ink }}>
        {lines.map((l, i) => (
          <div key={i} style={{ whiteSpace: "nowrap", scale: keyLine[i] ? 1 + 0.08 * Math.sin(Math.PI * lit) : 1 }}>
            {l.split(" ").map((w, j) => {
              const k = pop(u, (at.linha ?? 0) + k0++ * 0.07, 12);
              const on = keyLine[i] && lit > 0;
              return <span key={j} style={{ display: "inline-block", whiteSpace: "pre", opacity: Math.min(1, k * 2), scale: lerp(1.5, 1, Math.min(1, k)), filter: k < 1 ? `blur(${(1 - Math.min(1, k)) * 8}px)` : undefined, color: on ? ORANGE : undefined, textShadow: on ? GLOW : undefined }}>{on ? w : <Dot text={w} />}{j < l.split(" ").length - 1 ? " " : ""}</span>;
            })}
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 540 - 110, top: top + lines.length * lh + 40, width: 220 * under, height: 12, borderRadius: 6, backgroundColor: ORANGE }} />
    </div>
  );
};

// ------------------------------------------------------------------ escolha: cartões que disputam; o cursor escolhe

const EscolhaHero = ({ scene, u, at, theme, seed }: HeroProps<"escolha">) => {
  const p = PALETTE[theme];
  const n = scene.opcoes.length;
  const r = rand(`${seed}:${scene.titulo}:cin`);
  const jit = scene.opcoes.map(() => [r() - 0.5, r() - 0.5, r()]);
  const cols = 2;
  const gap = 24;
  const cw = (INNER_W - gap) / cols;
  const ch = 200;
  const cardY = HERO_TOP + 30;
  const gridY = cardY + HEADER_H + 6;
  const rows = Math.ceil(n / cols);
  const choose = pop(u, at.escolhe, 11);
  const recede = prog(u, at.recuam, 0.5);
  const cell = (i: number) => ({ x: INNER_X + (i % cols) * (cw + gap), y: gridY + Math.floor(i / cols) * (ch + gap) });
  const target = cell(scene.escolhida);
  const tx = target.x + cw * 0.7;
  const ty = target.y + ch * 0.6;
  const cardH = HEADER_H + 6 + rows * (ch + gap) + 20;
  return (
    <>
      <AppCard theme={theme} u={u} at={at.titulo ?? 0} y={cardY} h={cardH} title={scene.titulo} sub={`${n} opções na mesa`} glyph="◎" right={<Live u={u} theme={theme} text={choose > 0.3 ? "decidido" : "decidindo"} />} />
      {scene.opcoes.map((o, i) => {
        const c = cell(i);
        const k = pop(u, (at.surgem ?? 0) + i * 0.14, 11);
        if (k <= 0) return null;
        const chosen = i === scene.escolhida;
        const fight = interpolate(u, [at.disputa ?? 99, (at.disputa ?? 99) + 0.2, at.organiza ?? 99], [0, 1, 0], clamp);
        const dx = fight * Math.sin((u - (at.disputa ?? 0)) * 9 + i * 1.7) * 26;
        const dy = fight * Math.cos((u - (at.disputa ?? 0)) * 7 + i) * 18;
        const rot = lerp(jit[i][0] * 30, 0, Math.min(1, k)) + fight * jit[i][1] * 10;
        const on = chosen && choose > 0.3;
        const lines = wrap(o, 13);
        return (
          <div key={i} style={{
            position: "absolute", left: c.x, top: c.y, width: cw, height: ch, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 18, padding: "0 24px",
            borderRadius: 26, backgroundColor: on ? "white" : p.faint, border: `${on ? 4 : 2}px solid ${on ? ORANGE : p.border}`, boxShadow: on ? GLOW : undefined,
            translate: `${dx}px ${(1 - Math.min(1, k)) * -360 + dy}px`, rotate: `${rot}deg`, zIndex: chosen ? 5 : 1,
            scale: (1 + (chosen ? choose * 0.07 : 0)) * (chosen ? 1 : lerp(1, 0.94, recede)), opacity: Math.min(1, k * 1.8) * (chosen ? 1 : lerp(1, 0.32, recede)),
            filter: !chosen && recede > 0 ? `blur(${recede * 3}px)` : undefined,
          }}>
            <AppIcon glyph={String.fromCharCode(65 + i)} size={62} tone={on ? "laranja" : "tinta"} />
            <div style={{ fontFamily: SANS, fontSize: fitSans(lines, 44, cw - 130), lineHeight: 1.15, fontWeight: on ? 800 : 700, color: on ? INK : p.ink }}>
              {lines.map((l, j) => <div key={j}>{l}</div>)}
            </div>
          </div>
        );
      })}
      <SelectBox u={u} at={(at.escolhe ?? 99) + 0.1} x={target.x - 14} y={target.y - 14} w={cw + 28} h={ch + 28} fill={false} radius={32} />
      <div style={{ position: "absolute", left: target.x + cw - 190, top: target.y - 46, zIndex: 9 }}>
        <Pill u={u} at={(at.escolhe ?? 99) + 0.2} text="escolhida" size={26} />
      </div>
      <Cursor u={u} keys={[[at.organiza ?? 99, 960, 1460], [(at.escolhe ?? 99) - 0.05, tx, ty], [(at.escolhe ?? 99) + 0.7, tx + 50, ty + 70]]} clicks={[at.escolhe ?? 99]} />
      {scene.motivo && <Notice theme={theme} u={u} at={at.motivo} title="Por quê" text={scene.motivo} y={cardY + cardH + 40} />}
    </>
  );
};

// ------------------------------------------------------------------ experimento: gráfico ilustrativo + checklist

const ExperimentoHero = ({ scene, u, at, theme, seed }: HeroProps<"experimento">) => {
  const p = PALETTE[theme];
  const n = scene.passos.length;
  const r = rand(`${seed}:grafico`);
  const cardY = HERO_TOP + 20;
  const CHART_W = 840;
  const CHART_H = 300;
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const x = 20 + (i / n) * (CHART_W - 60);
    const y = CHART_H - 40 - Math.pow(i / n, 1.4) * (CHART_H - 90) + (i > 0 && i < n ? (r() - 0.5) * 30 : 0);
    return [x, y] as const;
  });
  const times = [at.vira_teste ?? 0, ...scene.passos.map((_, i) => at[`passo${i}`] ?? 99)];
  let reached = 0;
  times.forEach((t, i) => { if (u >= t) reached = i; });
  const seg = reached < n ? prog(u, times[reached], Math.max(0.2, (times[reached + 1] ?? times[reached] + 0.5) - times[reached]) * 0.6) : 0;
  const drawn = Math.min(n, reached + (u >= times[0] ? seg : 0));
  const path = pts.map((q, i) => `${i ? "L" : "M"} ${q[0]} ${q[1]}`).join(" ");
  const area = `${path} L ${pts[n][0]} ${CHART_H} L ${pts[0][0]} ${CHART_H} Z`;
  const cur = pts[Math.min(n, Math.round(drawn))];
  const result = u >= (at.resultado ?? 99);
  const chartTop = cardY + HEADER_H + 6;
  const checkY = cardY + HEADER_H + CHART_H + 120;
  return (
    <>
      <AppCard theme={theme} u={u} at={at.hipotese ?? 0} y={cardY} title="Teste" sub={scene.hipotese.length > 40 ? `${scene.hipotese.slice(0, 38)}…` : scene.hipotese} glyph="T" right={<Live u={u} theme={theme} text={result ? "concluído" : "rodando"} />}>
        <svg width={CHART_W} height={CHART_H} viewBox={`0 0 ${CHART_W} ${CHART_H}`} style={{ display: "block", overflow: "visible" }}>
          {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={0} x2={CHART_W} y1={CHART_H * g} y2={CHART_H * g} stroke={p.faint} strokeWidth={2} strokeDasharray="8 10" />)}
          <clipPath id="cin-area"><rect x={0} y={0} width={pts[0][0] + (drawn / n) * (pts[n][0] - pts[0][0])} height={CHART_H} /></clipPath>
          <path d={area} fill={ORANGE} opacity={0.12} clipPath="url(#cin-area)" />
          <path d={path} fill="none" stroke={ORANGE} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - drawn / n} />
          {pts.map((q, i) => {
            const k = pop(u, times[i] + 0.1, 9);
            return k > 0 ? <circle key={i} cx={q[0]} cy={q[1]} r={12 * Math.min(1.3, k)} fill={p.card} stroke={ORANGE} strokeWidth={6} /> : null;
          })}
        </svg>
        <div style={{ fontFamily: SANS, fontSize: 20, color: p.sub, marginTop: 6 }}>ilustrativo · sem valores</div>
      </AppCard>
      {u >= times[0] && (
        <div style={{ position: "absolute", left: HERO_X + 40 + cur[0] - 60, top: chartTop + cur[1] + (result ? 30 : -86), translate: result ? "-75% 0px" : "-20% 0px" }}>
          <Pill key={result ? "r" : "s"} u={u} at={result ? at.resultado : times[Math.min(reached, n)]} text={result ? scene.resultado.rotulo : reached === 0 ? "início" : `etapa ${reached}`} size={result ? 32 : 24} tone={result ? "laranja" : "tinta"} />
        </div>
      )}
      <Burst u={u} at={at.resultado} x={HERO_X + 40 + pts[n][0]} y={chartTop + pts[n][1]} n={12} r={130} />
      <AppCard theme={theme} u={u} at={(at.vira_teste ?? 0) + 0.1} y={checkY} title="Etapas do teste" sub={`${Math.min(n, scene.passos.filter((_, i) => u >= (at[`passo${i}`] ?? 99)).length)} de ${n}`} glyph="✓" from="direita">
        {scene.passos.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 22, padding: "14px 0", borderTop: i ? `2px solid ${p.faint}` : undefined }}>
            <CheckDot u={u} at={u >= (at[`passo${i}`] ?? 99) ? (at[`passo${i}`] ?? 0) + 0.1 : undefined} theme={theme} size={44} />
            <span style={{ fontFamily: SANS, fontSize: 38, fontWeight: u >= (at[`passo${i}`] ?? 99) ? 800 : 600, color: u >= (at[`passo${i}`] ?? 99) ? p.ink : p.sub }}>{s}</span>
          </div>
        ))}
      </AppCard>
      <Notice theme={theme} u={u} at={(at.resultado ?? 99) + 0.3} title={scene.resultado.rotulo} text={scene.resultado.texto} y={checkY + 60} />
    </>
  );
};

export const CINE_SCENES = {
  gancho: GanchoParede, afirmacao: AfirmacaoGigante, lista: ListaHero, contraste: ContrasteMedidor, conversa: ConversaHero, documento: DocumentoHero,
  passos: PassosEsteira, destaque: DestaqueHero, fechamento: FechamentoHero, escolha: EscolhaHero, experimento: ExperimentoHero,
} as const;

/** Acontecimento principal da cena (a câmera dá um leve "soco" nele). */
export function punchAt(scene: Scene, at: Record<string, number>): number | undefined {
  switch (scene.tipo) {
    case "gancho": case "afirmacao": case "destaque": return at.enfase;
    case "escolha": return at.escolhe;
    case "experimento": return at.resultado;
    case "contraste": return at.descarta;
    case "lista": return at.recapitula;
    case "passos": return at.panorama;
    case "documento": return at.fecha;
    default: return undefined;
  }
}

/** Claro e escuro se alternam; a semente decide por qual começa; o fechamento é sempre claro (assinatura no papel). */
export function themeOf(scene: Scene, index: number, flip: boolean): Theme {
  if (scene.tipo === "fechamento") return "claro";
  return (index % 2 === 0) !== flip ? "claro" : "escuro";
}
