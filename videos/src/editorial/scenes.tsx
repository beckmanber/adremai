// Biblioteca de cenas do Reel editorial (D42, revisão de ritmo de 04/11/2026). Cada cena é uma
// coreografia: os beats (src/lib/content/beats.ts) distribuem acontecimentos ao longo da cena e cada
// variante muda composição e movimento de verdade. Tempo local `u` em segundos; `at[beat]` = início.
import { Easing, interpolate } from "remotion";
import type { Transition } from "../../../src/lib/content/beats";
import { quoteGroups } from "../../../src/lib/content/beats";
import type { Scene } from "../../../src/lib/content/script";
import { Splash } from "../Paint";
import { clamp, GRAY, INK, ORANGE, SANS, SERIF } from "../reels/kit";
import { Camera, Card, fitSans, fitSerif, Kicker, KineticLine, lerp, Marker, pop, prog, rand, ReadingLine, SAFE_RIGHT, SAFE_X, SUPPORT, TEXT_W, textWidth } from "./motion";

/** Tempo de leitura guiada de um texto (palavras por segundo do celular, com teto). */
const readD = (text: string, max = 2.2) => Math.min(max, Math.max(0.6, text.split(/\s+/).length / 4.2));

export type SceneProps<K extends Scene["tipo"]> = {
  scene: Extract<Scene, { tipo: K }>;
  u: number;
  duration: number;
  at: Record<string, number>;
  variant: string;
  layout: "esquerda" | "centro";
  seed: string;
  /** Transição de entrada (da cena anterior) e de saída (para a próxima). */
  tin: Transition | null;
  tout: Transition | null;
  prev: Scene | null;
};

const CENTER_Y = 920;
const xAlign = (layout: "esquerda" | "centro", w: number) => (layout === "centro" ? (1080 - SAFE_RIGHT + SAFE_X) / 2 - w / 2 : SAFE_X);

/** Linhas de até `max` caracteres sem juntar frases (frase curta fica inteira). */
export function breakLines(text: string, max: number): string[] {
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    let line = "";
    for (const w of sentence.split(" ")) {
      if (line && (line + " " + w).length > max) {
        out.push(line);
        line = w;
      } else line = line ? `${line} ${w}` : w;
    }
    if (line) out.push(line);
  }
  return out;
}

/** Índice da linha que contém a ênfase (ou a última). */
const emphasisLine = (lines: string[], emphasis?: string) => {
  if (!emphasis) return lines.length - 1;
  const i = lines.findIndex((l) => l.toLowerCase().includes(emphasis.toLowerCase().split(" ")[0]));
  return i >= 0 ? i : lines.length - 1;
};

// ---------------------------------------------------------------- gancho
const Gancho = ({ scene, u, at, variant, layout }: SceneProps<"gancho">) => {
  const lines = scene.linhas;
  const size = fitSerif(lines, 136);
  const lh = Math.round(size * 1.08);
  const blockW = Math.max(...lines.map((l) => textWidth(l, size)));
  const left = xAlign(layout, blockW);
  const top = CENTER_Y - (lines.length * lh) / 2;
  const ei = emphasisLine(lines, scene.enfase);
  const emphText = scene.enfase && lines[ei].toLowerCase().includes(scene.enfase.toLowerCase()) ? scene.enfase : lines[ei];
  const push = pop(u, at.enfase, 16);
  // "foco": a primeira linha começa enorme e a câmera recua até mostrar a frase inteira.
  const pull = variant === "foco" ? interpolate(u, [at.linha0 + 0.15, (at.linha1 ?? at.enfase) + 0.2], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) }) : 1;
  // A ampliação inicial nunca deixa a primeira linha passar das bordas (cabe em ~980 px).
  const zoomIn = Math.max(1.15, Math.min(1.9, 980 / textWidth(lines[0], size)));
  const camScale = variant === "foco" ? lerp(zoomIn, 1, pull) * (1 + 0.05 * push) : 1 + 0.06 * push;
  const origin: [number, number] = [(layout === "centro" ? left + (blockW - textWidth(lines[0], size)) / 2 : left) + textWidth(lines[0], size) / 2, top + lh / 2];
  const style = variant === "impacto" ? "slam" : variant === "mascara" ? "mascara" : "subir";
  const emphLeft = (layout === "centro" ? left + (blockW - textWidth(lines[ei], size)) / 2 : left) + Math.max(0, lines[ei].toLowerCase().indexOf(emphText.toLowerCase())) * size * 0.47;
  return (
    <Camera scale={camScale} origin={variant === "foco" ? origin : [left + blockW / 2, top + (lines.length * lh) / 2]}>
      {scene.rotulo && (
        <div style={{ position: "absolute", left, top: top - 70, width: blockW }}>
          <Kicker text={scene.rotulo} u={u} t={at.linha0} center={layout === "centro"} />
        </div>
      )}
      {lines.map((l, i) => {
        const w = textWidth(l, size);
        const lx = layout === "centro" ? left + (blockW - w) / 2 : left;
        // "mascara": uma faixa laranja varre a linha e revela o texto por trás.
        const sweep = variant === "mascara" ? prog(u, at[`linha${i}`], 0.5, Easing.inOut(Easing.cubic)) : 1;
        return (
          <div key={i} style={{ position: "absolute", left: lx, top: top + i * lh }}>
            <div style={{ clipPath: variant === "mascara" ? `inset(0 ${(1 - Math.min(1, sweep * 1.6)) * 100}% 0 0)` : undefined }}>
              <KineticLine text={l} u={u} t={at[`linha${i}`]} style={style} size={size} emphasis={i === ei ? emphText : undefined} dim={i === ei ? 0 : 0.25 * push} />
            </div>
            {variant === "mascara" && sweep > 0 && sweep < 1 && (
              <div style={{ position: "absolute", top: lh * 0.1, height: lh * 0.85, left: w * Math.max(0, sweep * 1.6 - 0.6), width: w * Math.min(0.6, sweep * 1.6, (1 - sweep) * 2), backgroundColor: ORANGE }} />
            )}
          </div>
        );
      })}
      <Marker u={u} t={at.enfase} width={textWidth(emphText, size)} top={top + ei * lh + lh * 0.98} left={emphLeft} thickness={14} />
    </Camera>
  );
};

// ---------------------------------------------------------------- afirmacao
const Afirmacao = ({ scene, u, at, variant, layout }: SceneProps<"afirmacao">) => {
  const lines = scene.linhas;
  const size = fitSerif(lines, 108);
  const lh = Math.round(size * 1.1);
  const blockW = Math.max(...lines.map((l) => textWidth(l, size)));
  const left = xAlign(layout, blockW);
  const ei = emphasisLine(lines, scene.enfase);
  const emph = pop(u, at.enfase, 15);
  const apoio = prog(u, at.apoio, 0.55);
  // "empilhar": cada linha nova entra embaixo e o bloco sobe para continuar centrado (reenquadramento).
  const shown = lines.reduce((n, _, i) => n + pop(u, at[`linha${i}`], 18), 0);
  const stackShift = variant === "empilhar" ? -(Math.max(1, shown) - 1) * lh * 0.5 : -((lines.length - 1) * lh) / 2;
  const baseTop = variant === "dividir" ? 470 : CENTER_Y - lh / 2 + stackShift - apoio * 90;
  const zoom = variant === "destacar"
    ? interpolate(u, [at.enfase, at.enfase + 0.55, at.apoio ?? 99, (at.apoio ?? 99) + 0.5], [1, 1.2, 1.2, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) })
    : 1 + 0.04 * emph;
  const focus: [number, number] = [left + textWidth(lines[ei], size) / 2, baseTop + ei * lh + lh / 2];
  return (
    <>
      <Camera scale={zoom} origin={focus}>
        <div style={{ position: "absolute", left, top: baseTop - 80, width: blockW }}>
          <Kicker text={scene.rotulo} u={u} t={at.rotulo} center={layout === "centro"} />
        </div>
        {lines.map((l, i) => {
          const w = textWidth(l, size);
          const lx = layout === "centro" ? left + (blockW - w) / 2 : left;
          const dim = variant === "destacar" && i !== ei ? 0.65 * prog(u, at.enfase, 0.5) * (1 - prog(u, at.apoio, 0.5)) : 0;
          return (
            <div key={i} style={{ position: "absolute", left: lx, top: baseTop + i * lh, opacity: 1 - dim, filter: `blur(${dim * 4}px)`, scale: i === ei ? 1 + 0.05 * emph : 1, transformOrigin: "0% 50%" }}>
              <KineticLine text={l} u={u} t={at[`linha${i}`]} style={variant === "dividir" ? "mascara" : "subir"} size={size} />
            </div>
          );
        })}
        <Marker u={u} t={at.enfase} width={textWidth(lines[ei], size)} top={baseTop + ei * lh + lh * 0.96} left={layout === "centro" ? left + (blockW - textWidth(lines[ei], size)) / 2 : left} />
      </Camera>
      {variant === "dividir" && <div style={{ position: "absolute", left: SAFE_X, top: baseTop + lines.length * lh + 50, height: 4, width: TEXT_W * prog(u, at.enfase, 0.6), backgroundColor: INK }} />}
      {scene.apoio && (
        variant === "dividir" ? (
          <div style={{ position: "absolute", left: SAFE_X, right: SAFE_RIGHT, top: lerp(1900, baseTop + lines.length * lh + 120, apoio) }}>
            <Card style={{ padding: "44px 48px", backgroundColor: SUPPORT, boxShadow: "none" }}>
              <ReadingLine text={scene.apoio} u={u} t={at.apoio} d={readD(scene.apoio)} size={44} />
            </Card>
          </div>
        ) : (
          <div style={{ position: "absolute", left: SAFE_X, right: SAFE_RIGHT, top: baseTop + lines.length * lh + 40, textAlign: layout === "centro" ? "center" : "left" }}>
            <ReadingLine text={scene.apoio} u={u} t={at.apoio} d={readD(scene.apoio)} size={44} color="#3A3A3A" />
          </div>
        )
      )}
    </>
  );
};

// ---------------------------------------------------------------- lista
const Lista = ({ scene, u, at, variant }: SceneProps<"lista">) => {
  const n = scene.itens.length;
  const titleIn = pop(u, at.titulo, 16);
  const titleUp = pop(u, at.item0, 16);
  const recap = pop(u, at.recapitula, 16);
  const tSize = fitSerif([scene.titulo], 92);
  // Pilha compacta logo abaixo do título; o item em foco aparece grande mais embaixo (sem sobrepor a pilha).
  const slotTop = 520;
  const slotGap = Math.min(165, 640 / n);
  const focusY = slotTop + n * slotGap + 120;
  const current = scene.itens.reduce((c, _, i) => (u >= at[`item${i}`] ? i : c), -1);
  return (
    <>
      <div style={{ position: "absolute", left: SAFE_X, top: lerp(800, 380, titleUp), opacity: titleIn, scale: lerp(1, 0.72, titleUp), transformOrigin: "0% 50%" }}>
        <KineticLine text={scene.titulo} u={u} t={at.titulo} style="subir" size={tSize} />
      </div>
      {variant === "contagem" && current >= 0 && recap < 0.98 && (
        <div style={{ position: "absolute", right: SAFE_RIGHT, top: focusY - 330, opacity: 1 - recap, overflow: "hidden", height: 300, width: 400, textAlign: "right" }}>
          {scene.itens.map((_, i) => {
            const k = prog(u, at[`item${i}`], 0.5, Easing.out(Easing.cubic));
            const out = prog(u, at[`item${i + 1}`], 0.5, Easing.in(Easing.cubic));
            if (k <= 0 || out >= 1) return null;
            return <div key={i} style={{ position: "absolute", fontFamily: SERIF, fontSize: 300, lineHeight: "300px", color: ORANGE, translate: `0px ${(1 - k) * 100 - out * 100}%` }}>{String(i + 1).padStart(2, "0")}</div>;
          })}
        </div>
      )}
      {scene.itens.map((it, i) => {
        const appear = pop(u, at[`item${i}`], 14);
        if (appear <= 0) return null;
        const settle = pop(u, at[`item${i + 1}`] ?? at.recapitula, 16);
        const slotY = slotTop + i * slotGap;
        let x = SAFE_X;
        let y = slotY;
        let scale = 1;
        let rot = 0;
        if (variant === "foco") {
          // Entra grande no centro; quando o próximo chega, vai para o seu lugar na lista.
          y = lerp(focusY, slotY, settle);
          scale = lerp(1.12, 0.86, settle);
        } else if (variant === "cartas") {
          // Distribuídas a partir do topo em arco, em leque; na recapitulação, alinham.
          const r = rand(`${scene.titulo}:${i}`);
          const fanX = SAFE_X + 30 + i * 60;
          const fanY = 640 + i * 190;
          const fly = Math.min(1, appear);
          x = lerp(540, lerp(fanX, SAFE_X, recap), fly);
          y = lerp(-200, lerp(fanY, slotY, recap), fly) - Math.sin(Math.PI * fly) * 120;
          rot = lerp((r() - 0.5) * 50, lerp((i - 1) * 5, 0, recap), fly);
        } else {
          // "contagem": o item entra ao lado do número grande e depois desce para a pilha.
          y = lerp(focusY, slotY, Math.min(1, settle + recap));
          scale = lerp(1.15, 0.86, Math.min(1, settle + recap));
        }
        const isFocus = i === current && recap < 0.5;
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, opacity: Math.min(1, appear * 1.5), scale: scale * lerp(0.6, 1, Math.min(1, appear)), rotate: `${rot}deg`, transformOrigin: "0% 50%", width: TEXT_W / Math.max(1, scale) }}>
            <div style={{ display: "flex", gap: 30, alignItems: "flex-start", paddingTop: 22, borderTop: `3px solid ${isFocus ? ORANGE : SUPPORT}`, backgroundColor: variant === "cartas" ? "white" : undefined, borderRadius: variant === "cartas" ? 24 : 0, padding: variant === "cartas" ? "26px 30px" : undefined, boxShadow: variant === "cartas" ? "0 20px 60px rgba(0,0,0,0.08)" : undefined }}>
              <div style={{ fontFamily: SERIF, fontSize: 76, lineHeight: "76px", color: ORANGE, width: 110, flexShrink: 0 }}>{String(i + 1).padStart(2, "0")}</div>
              <div>
                <div style={{ fontFamily: SANS, fontSize: fitSans([it.rotulo], 52, 650), fontWeight: 600, color: INK, lineHeight: "62px" }}>{it.rotulo}</div>
                {it.detalhe && <ReadingLine text={it.detalhe} u={u} t={at[`item${i}`] + 0.3} d={readD(it.detalhe, 1.6)} size={36} color="#3A3A3A" style={{ marginTop: 8, maxWidth: 640 }} />}
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
};

// ---------------------------------------------------------------- contraste
const Contraste = ({ scene, u, at, variant }: SceneProps<"contraste">) => {
  const tSize = fitSerif([scene.titulo], 80);
  const a = pop(u, at.antes, 14);
  const drop = pop(u, at.descarta, 16);
  const d = pop(u, at.depois, 13);
  const emph = pop(u, at.enfase, 15);
  const strike = prog(u, at.descarta, 0.4, Easing.inOut(Easing.cubic));
  const swap = variant === "trocar";
  return (
    <>
      <div style={{ position: "absolute", left: SAFE_X, top: 380 }}>
        <KineticLine text={scene.titulo} u={u} t={at.titulo} style="subir" size={tSize} />
      </div>
      {/* Antes: entra grande; ao ser descartado, é riscado (ou empurrado para trás) e recua em profundidade. */}
      <div style={{
        position: "absolute", left: SAFE_X, width: TEXT_W,
        top: lerp(lerp(900, 640, Math.min(1, a)), swap ? 1220 : 540, drop),
        opacity: Math.min(1, a * 1.5) * lerp(1, 0.32, drop), scale: lerp(0.9, 1, Math.min(1, a)) * lerp(1, swap ? 0.82 : 0.74, drop),
        filter: `blur(${drop * 2.5}px)`, transformOrigin: "50% 0%", zIndex: swap && drop < 0.5 ? 2 : 1,
      }}>
        <Card style={{ padding: "44px 48px", backgroundColor: "#FAFAF8", boxShadow: "none", border: `3px solid ${SUPPORT}` }}>
          <div style={{ fontFamily: SANS, fontSize: 28, letterSpacing: "0.12em", color: GRAY, textTransform: "uppercase" }}>{scene.antes.rotulo}</div>
          <div style={{ position: "relative", fontFamily: SANS, fontSize: 46, lineHeight: "60px", color: "#5A5A5A", marginTop: 14 }}>
            <ReadingLine text={scene.antes.texto} u={u} t={at.antes + 0.2} d={readD(scene.antes.texto, 1.8)} size={46} color="#3A3A3A" />
            {variant === "riscar" && strike > 0 && <div style={{ position: "absolute", left: 0, top: "48%", height: 6, width: `${strike * 100}%`, backgroundColor: INK, borderRadius: 3 }} />}
          </div>
        </Card>
      </div>
      {/* Depois: sobe para o centro, maior, com o ponto laranja; na ênfase, aproxima e sublinha. */}
      <div style={{
        position: "absolute", left: SAFE_X, width: TEXT_W,
        // Entrada curta (até ~250 px): com a mola, percursos longos em poucos quadros viram cópias no desfoque.
        top: swap ? lerp(560, 780, Math.min(1, d)) : lerp(1060, 820, Math.min(1, d)), opacity: Math.min(1, d * 1.4),
        scale: lerp(swap ? 0.82 : 0.85, 1.04, Math.min(1, d)) * (1 + 0.04 * emph), filter: swap ? `blur(${(1 - Math.min(1, d)) * 4}px)` : undefined,
        transformOrigin: "50% 50%", zIndex: 3,
      }}>
        <Card style={{ padding: "48px 50px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: ORANGE, scale: pop(u, at.depois + 0.2, 10) }} />
            <div style={{ fontFamily: SANS, fontSize: 28, letterSpacing: "0.12em", color: INK, textTransform: "uppercase" }}>{scene.depois.rotulo}</div>
          </div>
          <ReadingLine text={scene.depois.texto} u={u} t={at.depois + 0.2} d={readD(scene.depois.texto, 1.8)} size={fitSerif(breakLines(scene.depois.texto, 26), 62, 720)} font={SERIF} style={{ marginTop: 18 }} />
          <div style={{ height: 10, marginTop: 18, width: `${prog(u, at.enfase, 0.55, Easing.inOut(Easing.cubic)) * 100}%`, backgroundColor: ORANGE, borderRadius: 5 }} />
        </Card>
      </div>
    </>
  );
};

// ---------------------------------------------------------------- conversa
const typed = (text: string, u: number, t: number | undefined, cps = 45) => (t === undefined ? "" : text.slice(0, Math.max(0, Math.floor((u - t) * cps))));

const Conversa = ({ scene, u, at }: SceneProps<"conversa">) => {
  const heights = scene.mensagens.map((m) => 80 + Math.ceil((m.texto.length * 0.52 * 44) / 620) * 58);
  const tops = heights.reduce<number[]>((acc, _, i) => [...acc, i === 0 ? 0 : acc[i - 1] + heights[i - 1] + 34], []);
  // A conversa rola: a mensagem mais recente fica perto do centro (reenquadramento).
  const latest = scene.mensagens.reduce((c, _, i) => (u >= at[`msg${i}`] ? i : c), 0);
  const targetY = CENTER_Y - (tops[latest] + heights[latest] / 2);
  const prevY = latest > 0 ? CENTER_Y - (tops[latest - 1] + heights[latest - 1] / 2) : targetY;
  const scroll = lerp(prevY, targetY, Math.min(1, pop(u, at[`msg${latest}`], 18)));
  return (
    <div style={{ position: "absolute", left: SAFE_X, right: SAFE_RIGHT, top: scroll }}>
      {scene.mensagens.map((m, i) => {
        const t = at[`msg${i}`];
        const p = pop(u, t, 13);
        if (p <= 0) return null;
        const founder = m.de === "fundador";
        const dots = !founder && u < t + 0.45;
        return (
          <div key={i} style={{ position: "absolute", top: tops[i], left: 0, right: 0, display: "flex", justifyContent: founder ? "flex-start" : "flex-end" }}>
            <div style={{
              maxWidth: 680, padding: "30px 38px", fontFamily: SANS, fontSize: 44, lineHeight: "58px",
              borderRadius: founder ? "40px 40px 40px 10px" : "40px 40px 10px 40px", backgroundColor: founder ? INK : ORANGE, color: "white", fontWeight: founder ? 400 : 600,
              scale: p, opacity: Math.min(1, p * 2), transformOrigin: founder ? "0% 100%" : "100% 100%",
            }}>
              {dots ? (
                <span style={{ letterSpacing: 8 }}>{[0, 1, 2].map((k) => <span key={k} style={{ opacity: 0.4 + 0.6 * Math.abs(Math.sin((u - t) * 9 + k)) }}>●</span>)}</span>
              ) : typed(m.texto, u, founder ? t + 0.1 : t + 0.45) || " "}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ---------------------------------------------------------------- documento
const Documento = ({ scene, u, at, variant }: SceneProps<"documento">) => {
  const card = pop(u, at.cartao, 15);
  const done = pop(u, at.fecha, 10);
  const current = scene.linhas.reduce((c, _, i) => (u >= at[`linha${i}`] ? i : c), -1);
  // A câmera acompanha a linha que está sendo preenchida (reenquadramento) e solta no fechamento.
  const rowY = (i: number) => 520 + 330 + i * 96;
  const follow = current >= 0 ? lerp(rowY(Math.max(0, current - 1)), rowY(current), prog(u, at[`linha${current}`], 0.5)) : rowY(0);
  const engaged = prog(u, at.linha0, 0.6) * (1 - prog(u, at.fecha, 0.6));
  const zoom = 1 + (variant === "zoom" ? 0.22 : 0.1) * engaged;
  const shiftY = (CENTER_Y - follow) * 0.6 * engaged;
  return (
    <Camera scale={zoom} origin={[540, follow]} y={shiftY}>
      <div style={{ position: "absolute", left: SAFE_X - 20, width: TEXT_W + 40, top: 520, opacity: Math.min(1, card * 1.5), scale: lerp(0.85, 1, Math.min(1, card)), translate: `0px ${(1 - Math.min(1, card)) * 120}px` }}>
        <Card style={{ padding: "54px 56px", position: "relative" }}>
          <div style={{ fontFamily: SANS, fontSize: 26, letterSpacing: "0.12em", color: GRAY, textTransform: "uppercase" }}>{scene.rotulo}</div>
          <div style={{ fontFamily: SERIF, fontSize: fitSerif([scene.titulo], 104, 760), lineHeight: 1.1, color: INK, marginTop: 8, minHeight: 120 }}>
            {typed(scene.titulo, u, at.titulo, 12)}
            <span style={{ display: "inline-block", width: 6, height: "0.9em", marginLeft: 4, verticalAlign: "-0.1em", backgroundColor: ORANGE, opacity: u < (at.linha0 ?? 99) ? (Math.floor(u * 3) % 2 ? 1 : 0.2) : 0 }} />
          </div>
          <div style={{ marginTop: 22, borderTop: `2px solid ${SUPPORT}` }}>
            {scene.linhas.map((l, i) => {
              const p = prog(u, at[`linha${i}`], 0.45);
              return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "24px 0", borderBottom: `2px solid ${SUPPORT}`, opacity: p, translate: `${(1 - p) * -40}px 0px`, backgroundColor: i === current && variant === "zoom" ? "#FBF6F3" : undefined }}>
                  <span style={{ fontFamily: SANS, fontSize: 34, fontWeight: 600, color: INK }}>{l.chave}</span>
                  <span style={{ fontFamily: SANS, fontSize: 34, color: INK, textAlign: "right" }}>{typed(l.valor, u, at[`linha${i}`] + 0.1, 60)}</span>
                </div>
              );
            })}
          </div>
          <div style={{ position: "absolute", right: 40, top: 40, width: 76, height: 76, borderRadius: 38, backgroundColor: ORANGE, scale: done, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={38} height={38} viewBox="0 0 34 34"><path d="M 7 18 L 14 25 L 27 10" fill="none" stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
        </Card>
      </div>
    </Camera>
  );
};

// ---------------------------------------------------------------- passos
const Passos = ({ scene, u, at, variant }: SceneProps<"passos">) => {
  const n = scene.passos.length;
  const stair = variant === "escada";
  const gap = Math.min(210, 820 / Math.max(1, n - 1));
  // Escada centrada na tela; o rótulo fica à DIREITA de cada degrau (a linha sobe pela esquerda, sem cruzar o texto).
  const stairBase = CENTER_Y + ((n - 1) * 210) / 2 + 60;
  const node = (i: number): [number, number] => (stair ? [SAFE_X + 40 + i * 120, stairBase - i * 210] : [SAFE_X + 40, 600 + i * gap]);
  // A gota percorre os passos: cada chegada é um beat.
  const reached = scene.passos.reduce((c, _, i) => (u >= at[`passo${i}`] ? i : c), -1);
  const hop = reached >= 0 ? prog(u, at[`passo${reached}`], 0.5, Easing.inOut(Easing.quad)) : 0;
  const from = node(Math.max(0, reached - 1));
  const to = node(Math.max(0, reached));
  const dot: [number, number] = [lerp(from[0], to[0], hop), lerp(from[1], to[1], hop) - Math.sin(Math.PI * hop) * (stair ? 140 : 40)];
  const panorama = prog(u, at.panorama, 0.6, Easing.inOut(Easing.cubic));
  const camY = (stair ? 0 : -Math.max(0, dot[1] - 1150) * 0.6) * (1 - panorama);
  return (
    <>
      <div style={{ position: "absolute", left: SAFE_X, top: 380 }}>
        <KineticLine text={scene.titulo} u={u} t={at.titulo} style="subir" size={fitSerif([scene.titulo], 84)} />
      </div>
      <Camera y={camY} scale={lerp(1, 0.96, panorama)}>
        <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
          {scene.passos.map((_, i) => {
            if (i === 0) return null;
            const [x0, y0] = node(i - 1);
            const [x1, y1] = node(i);
            const p = prog(u, at[`passo${i}`], 0.5, Easing.inOut(Easing.quad));
            return (
              <g key={i}>
                <line x1={x0} y1={y0} x2={x1} y2={y1} stroke={INK} strokeWidth={4} opacity={0.15 * prog(u, at.passo0, 0.4)} strokeLinecap="round" />
                {p > 0.01 && <line x1={x0} y1={y0} x2={lerp(x0, x1, p)} y2={lerp(y0, y1, p)} stroke={ORANGE} strokeWidth={7} strokeLinecap="round" />}
              </g>
            );
          })}
          {reached >= 0 && <circle cx={dot[0]} cy={dot[1]} r={24} fill={ORANGE} />}
        </svg>
        {scene.passos.map((p, i) => {
          const k = pop(u, at[`passo${i}`] + 0.25, 13);
          const [x, y] = node(i);
          return (
            <div key={i} style={{ position: "absolute", left: x + (stair ? 54 : 60), top: y - 34, opacity: Math.min(1, k * 1.5), scale: lerp(0.6, 1, Math.min(1, k)), transformOrigin: "0% 50%" }}>
              <div style={{ fontFamily: SANS, fontSize: 46, lineHeight: "60px", fontWeight: i === reached ? 600 : 400, color: i <= reached ? INK : GRAY, whiteSpace: "nowrap" }}>{p}</div>
            </div>
          );
        })}
      </Camera>
    </>
  );
};

// ---------------------------------------------------------------- destaque
const Destaque = ({ scene, u, at, variant }: SceneProps<"destaque">) => {
  const groups = quoteGroups(scene.citacao);
  const lines = breakLines(scene.citacao, 20);
  const size = fitSerif(lines, 92);
  const lh = size * 1.12;
  const top = CENTER_Y - (lines.length * lh) / 2;
  const drop = pop(u, at.abre, 9);
  const emph = pop(u, at.enfase, 15);
  // Momento de cada palavra: o do grupo em que ela está.
  const wordAt: number[] = [];
  groups.forEach((g, gi) => g.split(" ").forEach(() => wordAt.push(at[`trecho${gi}`])));
  let w = 0;
  return (
    <Camera scale={1 + 0.05 * emph} origin={[540, top + lines.length * lh]}>
      <div style={{ position: "absolute", left: SAFE_X - 10, top: lerp(-300, top - 230, Math.min(1, drop)), fontFamily: SERIF, fontSize: 280, lineHeight: "280px", color: ORANGE, scale: `${lerp(1.2, 1, Math.min(1, drop))} ${lerp(0.8, 1, Math.min(1, drop))}` }}>“</div>
      {lines.map((l, i) => (
        <div key={i} style={{ position: "absolute", left: SAFE_X, top: top + i * lh, fontFamily: SERIF, fontSize: size, lineHeight: `${lh}px`, color: INK, whiteSpace: "nowrap" }}>
          {l.split(" ").map((word, k) => {
            const t = wordAt[w++] ?? 0;
            const p = variant === "palavra" ? prog(u, t + k * 0.04, 0.45) : prog(u, at.trecho0 + i * 0.25, 0.5);
            return <span key={k} style={{ display: "inline-block", opacity: p, translate: `0px ${(1 - p) * 0.4}em`, filter: `blur(${(1 - p) * 5}px)`, whiteSpace: "pre" }}>{word + " "}</span>;
          })}
        </div>
      ))}
      <Marker u={u} t={at.enfase} width={textWidth(lines[lines.length - 1], size)} left={SAFE_X} top={top + lines.length * lh + 6} />
      {scene.autoria && <div style={{ position: "absolute", left: SAFE_X, top: top + lines.length * lh + 50, fontFamily: SANS, fontSize: 36, color: GRAY, opacity: prog(u, at.autoria, 0.4) }}>{scene.autoria}</div>}
    </Camera>
  );
};

// ---------------------------------------------------------------- fechamento
const Fechamento = ({ scene, u, at }: SceneProps<"fechamento">) => {
  const lines = breakLines(scene.linha.replace(/\.$/, ""), 24);
  const size = fitSerif(lines, 104);
  const lh = size * 1.1;
  const top = CENTER_Y - (lines.length * lh) / 2;
  const lastW = textWidth(lines[lines.length - 1], size);
  // O ponto final se solta, cresce e salta para fora do quadro: é a gota que cai na assinatura "a.".
  const leave = prog(u, at.ponte, 0.55, Easing.in(Easing.quad));
  const textOut = prog(u, at.ponte + 0.15, 0.4);
  // Largura medida (canvas): o ponto encosta na última palavra, como um ponto final de verdade.
  const dotX = 540 + lastW / 2 + size * 0.06;
  const dotY = top + (lines.length - 1) * lh + lh * 0.72;
  const r = lerp(size * 0.1, 35, leave);
  return (
    <>
      {lines.map((l, i) => (
        <div key={i} style={{ position: "absolute", left: 0, right: 0, top: top + i * lh, display: "flex", justifyContent: "center", opacity: 1 - textOut, filter: `blur(${textOut * 8}px)` }}>
          <KineticLine text={l} u={u} t={at.linha + i * 0.25} style="slam" size={size} />
        </div>
      ))}
      <div style={{
        position: "absolute", width: r * 2, height: r * 2, borderRadius: "50%", backgroundColor: ORANGE,
        left: dotX - r, top: lerp(dotY, -200, leave) - Math.sin(Math.PI * leave) * 160,
        opacity: prog(u, at.linha + (lines.length - 1) * 0.25 + 0.3, 0.3), scale: `${1 / (1 + leave * 0.5)} ${1 + leave * 0.6}`,
      }} />
    </>
  );
};

// ---------------------------------------------------------------- escolha
/** Posição final da opção escolhida (usada também pela transição "transformar"). */
const CHOSEN_Y = 860;

const Escolha = ({ scene, u, at, variant, tout, seed, duration }: SceneProps<"escolha">) => {
  const n = scene.opcoes.length;
  const size = fitSans(scene.opcoes, 44, 640);
  const r = rand(`${seed}:${scene.titulo}`);
  // Nuvem sem sobreposição: uma opção por faixa vertical, alternando esquerda e direita dentro da área útil,
  // entrando de perto (atravessar a tela em poucos quadros vira rastro e cópias com o desfoque de movimento).
  const availW = 1080 - SAFE_RIGHT - SAFE_X;
  const band = Math.min(190, 820 / n);
  const scatter = scene.opcoes.map((o, i) => {
    const w = Math.min(availW, textWidth(o, size, false) + 140);
    const room = Math.max(0, availW - w);
    const x = SAFE_X + room * (i % 2 ? 0.65 + r() * 0.35 : r() * 0.35);
    const y = 540 + i * band + (r() - 0.5) * band * 0.25;
    return { x, y, rot: (r() - 0.5) * 14, s: 0.9 + r() * 0.2, fromX: x + (i % 2 ? 240 : -240), fromY: y + (r() - 0.5) * 200 };
  });
  const colTop = CENTER_Y - ((n - 1) * 128) / 2;
  const organize = pop(u, at.organiza, 15);
  const choose = pop(u, at.escolhe, 13);
  const recede = pop(u, at.recuam, 16);
  const motivo = prog(u, at.motivo, 0.5);
  const exiting = interpolate(u, [duration - 0.45, duration], [0, 1], clamp);
  return (
    <>
      <div style={{ position: "absolute", left: SAFE_X, top: 360, opacity: 1 - recede * 0.6 }}>
        <KineticLine text={scene.titulo} u={u} t={at.titulo} style="subir" size={fitSerif([scene.titulo], 80)} />
      </div>
      {scene.opcoes.map((o, i) => {
        const chosen = i === scene.escolhida;
        const sc = scatter[i];
        const enter = pop(u, at.surgem + i * 0.22, 12);
        if (enter <= 0) return null;
        // Disputa: o excesso se empurra (oscilação curta e forte), depois se organiza em coluna.
        const jostle = interpolate(u, [at.disputa, at.disputa + 0.2, at.disputa + 0.8, at.organiza], [0, 1, 1, 0], clamp);
        const wob = Math.sin((u - at.disputa) * 11 + i * 1.7) * 26 * jostle;
        let x: number;
        let y: number;
        if (variant === "pilha") {
          const shuffle = Math.sin((u - at.disputa) * 6 + i) * 260 * jostle * (i % 2 ? 1 : -1);
          x = lerp(lerp(sc.fromX, SAFE_X + 40 + i * 10, Math.min(1, enter)) + shuffle, SAFE_X, organize);
          y = lerp(lerp(560 + i * 12, 820 + i * 12, Math.min(1, enter)), colTop + i * 128, organize);
        } else {
          x = lerp(lerp(sc.fromX, sc.x, Math.min(1, enter)) + wob, SAFE_X, organize);
          y = lerp(lerp(sc.fromY, sc.y, Math.min(1, enter)) + wob * 0.6, colTop + i * 128, organize);
        }
        const rot = lerp(variant === "pilha" ? (i - n / 2) * 3 : sc.rot + wob * 0.2, 0, organize);
        let scale = lerp(sc.s, 1, organize);
        let opacity = Math.min(1, enter * 1.5);
        let blur = 0;
        if (chosen) {
          x = lerp(x, 540 - (o.length * size * 0.55 + 140) / 2, choose);
          y = lerp(y, CHOSEN_Y, choose);
          scale *= lerp(1, 1.3, choose);
        } else {
          // As outras recuam: menores, apagadas, para trás.
          scale *= lerp(1, 0.78, recede);
          opacity *= lerp(1, 0.22, recede) * (tout === "transformar" ? 1 - exiting : 1);
          blur = recede * 3;
          y = lerp(y, y < CHOSEN_Y ? y - 160 : y + 160, recede);
        }
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, rotate: `${rot}deg`, scale, opacity, filter: `blur(${blur}px)`, transformOrigin: "0% 50%", zIndex: chosen ? 5 : 1 }}>
            <div style={{
              display: "flex", alignItems: "center", gap: 18, padding: "24px 36px", borderRadius: 60, backgroundColor: "white", whiteSpace: "nowrap",
              border: `${chosen ? lerp(3, 6, choose) : 3}px solid ${chosen && choose > 0.3 ? ORANGE : "#E2DED7"}`, boxShadow: "0 18px 50px rgba(0,0,0,0.08)",
              fontFamily: SANS, fontSize: size, fontWeight: chosen && choose > 0.3 ? 600 : 500, color: INK,
            }}>
              {chosen && <span style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: ORANGE, scale: choose }} />}
              {o}
            </div>
          </div>
        );
      })}
      {scene.motivo && (
        <div style={{ position: "absolute", left: SAFE_X, right: SAFE_RIGHT, top: CHOSEN_Y + 170, textAlign: "center", opacity: (motivo > 0 ? 1 : 0) * (tout === "transformar" ? 1 - exiting : 1) }}>
          <ReadingLine text={scene.motivo} u={u} t={at.motivo} d={readD(scene.motivo)} size={42} color="#3A3A3A" />
        </div>
      )}
    </>
  );
};

// ---------------------------------------------------------------- experimento
const Experimento = ({ scene, u, at, variant, tin, prev }: SceneProps<"experimento">) => {
  const n = scene.passos.length;
  const card = pop(u, at.hipotese, 15);
  const up = pop(u, at.vira_teste, 15);
  const res = pop(u, at.resultado, 11);
  const circuit = variant === "circuito";
  // A escada e o resultado terminam acima da faixa da legenda da narração (y > ~1560).
  const stepGap = Math.min(150, 520 / Math.max(1, n - 1));
  const nodePos = (i: number): [number, number] => {
    if (circuit) {
      const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
      return [540, 1130].map((c, k) => c + (k === 0 ? Math.cos(a) : Math.sin(a)) * 270) as [number, number];
    }
    return [SAFE_X + 40, 700 + i * stepGap];
  };
  const reached = scene.passos.reduce((c, _, i) => (u >= at[`passo${i}`] ? i : c), -1);
  const hop = reached >= 0 ? prog(u, at[`passo${reached}`], 0.5, Easing.inOut(Easing.quad)) : 0;
  const pa = nodePos(Math.max(0, reached - 1));
  const pb = nodePos(Math.max(0, reached));
  const dot = [lerp(pa[0], pb[0], hop), lerp(pa[1], pb[1], hop)];
  const resultPos: [number, number] = circuit ? [540, 1130] : [SAFE_X + 40, 700 + n * stepGap];
  // Continuidade com "escolha": a opção vencedora (mesmo lugar e tamanho) vira o cartão da hipótese.
  const fromChip = tin === "transformar" && prev?.tipo === "escolha" ? 1 - prog(u, 0, 0.6) : 0;
  const chipText = prev?.tipo === "escolha" ? prev.opcoes[prev.escolhida] : "";
  const hSize = fitSerif(breakLines(scene.hipotese, 24), 64, 760);
  const cardIn = tin === "transformar" ? 1 - fromChip : Math.min(1, card);
  return (
    <>
      {fromChip > 0 && (
        <div style={{ position: "absolute", left: 540, top: CHOSEN_Y, translate: "-50% 0%", opacity: fromChip, scale: 1.3 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "24px 36px", borderRadius: 60, backgroundColor: "white", border: `6px solid ${ORANGE}`, fontFamily: SANS, fontSize: 44, fontWeight: 600, whiteSpace: "nowrap" }}>
            <span style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: ORANGE }} />
            {chipText}
          </div>
        </div>
      )}
      <div style={{
        position: "absolute", left: SAFE_X - 20, width: TEXT_W + 40, top: lerp(CHOSEN_Y - 60, 360, up),
        opacity: Math.min(1, cardIn * 1.4), scale: lerp(1.05, 0.86, up) * lerp(0.9, 1, cardIn), transformOrigin: "50% 0%",
      }}>
        <Card style={{ padding: "40px 48px", border: `4px solid ${up > 0.5 ? SUPPORT : ORANGE}` }}>
          <div style={{ fontFamily: SANS, fontSize: 26, letterSpacing: "0.12em", color: GRAY, textTransform: "uppercase" }}>{up > 0.5 ? "Teste" : "Hipótese"}</div>
          <div style={{ fontFamily: SERIF, fontSize: hSize, lineHeight: 1.12, color: INK, marginTop: 10 }}>{scene.hipotese}</div>
        </Card>
      </div>
      <svg width={1080} height={1920} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        {scene.passos.map((_, i) => {
          const [x1, y1] = nodePos(i);
          const [x0, y0] = i === 0 ? (circuit ? nodePos(n - 1) : [x1, y1 - 110]) : nodePos(i - 1);
          const p = prog(u, at[`passo${i}`], 0.5, Easing.inOut(Easing.quad));
          // Linha de comprimento zero com ponta redonda vira um ponto solto: só desenha depois de começar.
          return p > 0.01 ? <line key={i} x1={x0} y1={y0} x2={lerp(x0, x1, p)} y2={lerp(y0, y1, p)} stroke={ORANGE} strokeWidth={7} strokeLinecap="round" /> : null;
        })}
        {scene.passos.map((_, i) => {
          const [x, y] = nodePos(i);
          const k = pop(u, at[`passo${i}`] + 0.3, 11);
          return <circle key={`n${i}`} cx={x} cy={y} r={18 * k} fill={i <= reached ? ORANGE : "white"} stroke={ORANGE} strokeWidth={5} />;
        })}
        {reached >= 0 && res < 0.5 && <circle cx={dot[0]} cy={dot[1]} r={26} fill={ORANGE} />}
      </svg>
      {scene.passos.map((p, i) => {
        const [x, y] = nodePos(i);
        const k = pop(u, at[`passo${i}`] + 0.3, 13);
        const leftSide = circuit && x < 540;
        return (
          <div key={i} style={{ position: "absolute", left: circuit ? (leftSide ? x - 40 : x + 40) : x + 56, top: y - 30, translate: leftSide ? "-100% 0%" : undefined, opacity: Math.min(1, k * 1.5), fontFamily: SANS, fontSize: 42, lineHeight: "56px", color: i <= reached ? INK : GRAY, fontWeight: i === reached ? 600 : 400, whiteSpace: "nowrap" }}>
            {p}
          </div>
        );
      })}
      {/* Resultado: o ponto vira um selo laranja, com respingo. */}
      <div style={{ position: "absolute", left: circuit ? 180 : SAFE_X, width: circuit ? 720 : TEXT_W, top: resultPos[1] - (circuit ? 110 : 20), opacity: Math.min(1, res * 1.5), scale: lerp(0.6, 1, Math.min(1, res)), transformOrigin: circuit ? "50% 50%" : "0% 50%", textAlign: circuit ? "center" : "left" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 18, padding: "16px 28px", borderRadius: 40, backgroundColor: ORANGE, color: "white", fontFamily: SANS, fontSize: 30, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>
          <svg width={30} height={30} viewBox="0 0 34 34"><path d="M 7 18 L 14 25 L 27 10" fill="none" stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" /></svg>
          {scene.resultado.rotulo}
        </div>
        <ReadingLine text={scene.resultado.texto} u={u} t={(at.resultado ?? 0) + 0.25} d={readD(scene.resultado.texto, 1.6)} size={fitSerif(breakLines(scene.resultado.texto, 24), 66, 720)} font={SERIF} style={{ marginTop: 18 }} />
      </div>
      {at.resultado !== undefined && u >= at.resultado && (
        <div style={{ position: "absolute", left: 0, top: resultPos[1] - 20, width: 1080, height: 0, opacity: interpolate(u, [at.resultado + 0.5, at.resultado + 1.2], [1, 0], clamp) }}>
          <Splash spec={{ at: at.resultado, x: resultPos[0] + (circuit ? 0 : 40), y: -10, count: 10, seed: 900 + n, speed: [700, 1700], angle: [25, 80], radius: [4, 9] }} t={u} />
        </div>
      )}
    </>
  );
};

/** Ponto de onde a cena "sai" e onde a próxima "chega" (a gota viaja entre eles). */
export function anchorOf(scene: Scene, layout: "esquerda" | "centro"): [number, number] {
  switch (scene.tipo) {
    case "escolha":
    case "experimento": return [540, CHOSEN_Y + 40];
    case "conversa": return [880, CENTER_Y];
    case "fechamento": return [540, CENTER_Y];
    case "lista":
    case "passos": return [SAFE_X + 60, 640];
    default: return [layout === "centro" ? 540 : SAFE_X + 80, CENTER_Y];
  }
}

export const SCENES = { gancho: Gancho, afirmacao: Afirmacao, lista: Lista, contraste: Contraste, conversa: Conversa, documento: Documento, passos: Passos, destaque: Destaque, fechamento: Fechamento, escolha: Escolha, experimento: Experimento };
