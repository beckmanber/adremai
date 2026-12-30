// Estilo "interfaces" do Reel (05/11/2026, pedido do fundador: "esbanjar motion", como o Reel C3 "da ideia à
// execução"). Cada cena acontece dentro de uma interface: janelas de app, cursor que clica, checklist que se
// marca, notificação que chega, chave que vira, cartões que caem e se organizam. Os acontecimentos seguem os
// mesmos beats do roteiro (src/lib/content/beats.ts), sincronizados com a narração. Texto entra inteiro e rápido
// (sem leitura palavra a palavra), para a voz e a tela dizerem a mesma coisa ao mesmo tempo.
import { Easing, interpolate } from "remotion";
import { clamp, GRAY, INK, ORANGE, SANS, SERIF } from "../reels/kit";
import { fitSans, fitSerif, KineticLine, lerp, Marker, pop, prog, rand, SAFE_X, SUPPORT, textWidth } from "../editorial/motion";
import { breakLines, type SceneProps } from "../editorial/scenes";

const W = 1080;
const WIN_X = 80;
const WIN_W = W - WIN_X * 2;
const WIN_TOP = 470;
const shadow = "0 40px 90px rgba(10,10,10,0.13), 0 6px 18px rgba(10,10,10,0.06)";

// ------------------------------------------------------------------ primitivas

/** Janela de app: barra com três pontos e título; entra voando com profundidade (3D) e assenta. */
const Window = ({ title, u, at = 0, top = WIN_TOP, height, children, from = "baixo", accent = false, exitAt, duration }: {
  title: string; u: number; at?: number; top?: number; height?: number; children: React.ReactNode; from?: "baixo" | "esquerda" | "direita";
  accent?: boolean; exitAt?: number; duration?: number;
}) => {
  const k = pop(u, at, 14);
  const e = Math.min(1, k);
  const out = exitAt !== undefined && duration !== undefined ? interpolate(u, [exitAt, duration], [0, 1], { ...clamp, easing: Easing.in(Easing.cubic) }) : 0;
  const dx = from === "esquerda" ? -700 : from === "direita" ? 700 : 0;
  const dy = from === "baixo" ? 520 : 60;
  return (
    <div style={{ position: "absolute", left: WIN_X, width: WIN_W, top, perspective: 1800 }}>
      <div style={{
        translate: `${(1 - e) * dx}px ${(1 - e) * dy - out * 40}px`, rotate: `x ${(1 - e) * 24}deg`, scale: lerp(0.86, 1, e) * (1 - out * 0.06),
        opacity: Math.min(1, k * 1.6) * (1 - out), transformOrigin: "50% 100%",
      }}>
        <div style={{ backgroundColor: "white", borderRadius: 40, boxShadow: shadow, border: `${accent ? 4 : 2}px solid ${accent ? ORANGE : "#ECE8E2"}`, overflow: "hidden", height }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "26px 36px", borderBottom: `2px solid ${SUPPORT}` }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i === 0 ? ORANGE : "#E4E0DA", scale: pop(u, at + 0.15 + i * 0.06, 10) }} />)}
            <span style={{ marginLeft: 14, fontFamily: SANS, fontSize: 28, fontWeight: 600, color: GRAY, letterSpacing: "0.02em" }}>{title}</span>
          </div>
          <div style={{ padding: "40px 48px 48px" }}>{children}</div>
        </div>
      </div>
    </div>
  );
};

/** Cursor com clique (anel que se expande). Posição por quadros-chave [t, x, y], com aceleração natural. */
const Cursor = ({ u, keys, clicks = [] }: { u: number; keys: [number, number, number][]; clicks?: number[] }) => {
  if (!keys.length || u < keys[0][0] - 0.05) return null;
  let x = keys[0][1];
  let y = keys[0][2];
  for (let i = 1; i < keys.length; i++) {
    const [t0, x0, y0] = keys[i - 1];
    const [t1, x1, y1] = keys[i];
    if (u >= t0) {
      const p = interpolate(u, [t0, t1], [0, 1], { ...clamp, easing: Easing.inOut(Easing.cubic) });
      x = lerp(x0, x1, p);
      y = lerp(y0, y1, p) - Math.sin(Math.PI * p) * 40;
    }
  }
  const press = clicks.reduce((m, c) => Math.max(m, interpolate(u, [c - 0.08, c, c + 0.12], [0, 1, 0], clamp)), 0);
  const appear = interpolate(u, [keys[0][0] - 0.05, keys[0][0] + 0.2], [0, 1], clamp);
  return (
    <>
      {clicks.map((c, i) => {
        const r = interpolate(u, [c, c + 0.45], [0, 1], clamp);
        return r > 0 && r < 1 ? <div key={i} style={{ position: "absolute", left: x - 70 * r, top: y - 70 * r, width: 140 * r, height: 140 * r, borderRadius: "50%", border: `5px solid ${ORANGE}`, opacity: 1 - r }} /> : null;
      })}
      <svg width={64} height={64} viewBox="0 0 24 24" style={{ position: "absolute", left: x - 8, top: y - 6, opacity: appear, scale: 1 - press * 0.15, filter: "drop-shadow(0 6px 10px rgba(0,0,0,0.25))", zIndex: 50 }}>
        <path d="M5 3 L19 12.5 L12.5 13.6 L9.6 20 Z" fill={INK} stroke="white" strokeWidth={1.4} strokeLinejoin="round" />
      </svg>
    </>
  );
};

/** Notificação que desce do topo e assenta. */
const Toast = ({ u, at, title, text, top = 1260, icon = "check" }: { u: number; at: number | undefined; title: string; text: string; top?: number; icon?: "check" | "dot" }) => {
  if (at === undefined || u < at) return null;
  const k = pop(u, at, 12);
  return (
    <div style={{ position: "absolute", left: WIN_X + 30, right: WIN_X + 30, top, translate: `0px ${(1 - Math.min(1, k)) * -260}px`, opacity: Math.min(1, k * 1.8), scale: lerp(0.9, 1, Math.min(1, k)) }}>
      <div style={{ display: "flex", gap: 26, alignItems: "center", padding: "30px 36px", borderRadius: 34, backgroundColor: INK, boxShadow: shadow }}>
        <div style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: ORANGE, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, scale: pop(u, at + 0.12, 9) }}>
          {icon === "check"
            ? <svg width={36} height={36} viewBox="0 0 34 34"><path d="M 7 18 L 14 25 L 27 10" fill="none" stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" /></svg>
            : <span style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: "white" }} />}
        </div>
        <div>
          <div style={{ fontFamily: SANS, fontSize: 30, fontWeight: 700, color: "white", letterSpacing: "0.04em", textTransform: "uppercase" }}>{title}</div>
          <div style={{ fontFamily: SANS, fontSize: 38, lineHeight: 1.3, color: "rgba(255,255,255,0.88)", marginTop: 4 }}>{text}</div>
        </div>
      </div>
    </div>
  );
};

/** Caixa de seleção que se marca (traço desenhado). */
const CheckBox = ({ u, at, size = 52 }: { u: number; at: number | undefined; size?: number }) => {
  const k = at === undefined ? 0 : prog(u, at, 0.3);
  const fill = at === undefined ? 0 : pop(u, at, 11);
  return (
    <div style={{ width: size, height: size, borderRadius: 14, border: `4px solid ${k > 0 ? ORANGE : "#D8D3CC"}`, backgroundColor: k > 0 ? ORANGE : "white", scale: 1 + 0.18 * Math.sin(Math.PI * Math.min(1, fill)), flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width={size * 0.66} height={size * 0.66} viewBox="0 0 34 34"><path d="M 7 18 L 14 25 L 27 10" fill="none" stroke="white" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={40} strokeDashoffset={40 * (1 - k)} /></svg>
    </div>
  );
};

/** Texto digitado com cursor piscando. */
const Typed = ({ text, u, at, cps = 38, style }: { text: string; u: number; at: number | undefined; cps?: number; style?: React.CSSProperties }) => {
  const n = at === undefined ? 0 : Math.max(0, Math.floor((u - at) * cps));
  const done = n >= text.length;
  return (
    <span style={style}>
      {text.slice(0, n)}
      {at !== undefined && u >= at && (!done || Math.floor(u * 2.4) % 2 === 0) && <span style={{ display: "inline-block", width: 4, height: "0.9em", backgroundColor: ORANGE, marginLeft: 4, verticalAlign: "-0.1em" }} />}
    </span>
  );
};

/** Fundo vivo: grade de pontos que deriva devagar (movimento contínuo atrás das janelas). */
export const DotGrid = ({ t }: { t: number }) => (
  <div style={{
    position: "absolute", inset: -80, backgroundImage: "radial-gradient(#E6E1DA 2.4px, transparent 2.6px)", backgroundSize: "56px 56px",
    translate: `${(t * 14) % 56}px ${(t * 22) % 56}px`, opacity: 0.85,
  }} />
);

// ------------------------------------------------------------------ cenas

/** Afirmação: janela de anotação; a frase entra, o grifo marca o ponto, o apoio chega como notificação. */
const AfirmacaoUI = ({ scene, u, at, duration }: SceneProps<"afirmacao">) => {
  const size = fitSerif(scene.linhas, 92, WIN_WIDTH_TEXT);
  const lh = size * 1.12;
  const ei = scene.enfase ? scene.linhas.findIndex((l) => l.includes(scene.enfase!)) : -1;
  const e = scene.enfase && ei >= 0 ? scene.enfase : "";
  const off = ei >= 0 ? textWidth(scene.linhas[ei].slice(0, scene.linhas[ei].indexOf(e)), size) : 0;
  return (
    <>
      <Window title={scene.rotulo} u={u} at={0} duration={duration} exitAt={duration - 0.3}>
        <div style={{ position: "relative", height: scene.linhas.length * lh + 20 }}>
          {scene.linhas.map((l, i) => (
            <div key={i} style={{ position: "absolute", top: i * lh }}>
              <KineticLine text={l} u={u} t={(at[`linha${i}`] ?? 0) + 0.1} style="subir" size={size} stagger={0.03} />
            </div>
          ))}
          {ei >= 0 && <Marker u={u} t={at.enfase} width={textWidth(e, size)} left={off} top={ei * lh + size * 1.0} thickness={14} />}
        </div>
      </Window>
      {scene.apoio && <Toast u={u} at={at.apoio} title="Na prática" text={scene.apoio} top={WIN_TOP + scene.linhas.length * lh + 240} icon="dot" />}
    </>
  );
};
const WIN_WIDTH_TEXT = WIN_W - 96;

/** Escolha: quadro com cartões que caem em grade; o cursor escolhe um, que cresce e ganha o check. */
const EscolhaUI = ({ scene, u, at, duration, seed }: SceneProps<"escolha">) => {
  const n = scene.opcoes.length;
  const r = rand(`${seed}:${scene.titulo}:ui`);
  const cols = 2;
  const cw = (WIN_WIDTH_TEXT - 24) / cols;
  const ch = 150;
  const gridTop = 160;
  const cellOf = (i: number) => ({ x: (i % cols) * (cw + 24), y: gridTop + Math.floor(i / cols) * (ch + 24) });
  const rows = Math.ceil(n / cols);
  const winH = gridTop + rows * (ch + 24) + 240;
  const choose = pop(u, at.escolhe, 12);
  const recede = prog(u, at.recuam, 0.5);
  const target = cellOf(scene.escolhida);
  // Coordenadas na tela (janela + padding) para o cursor.
  const sx = (x: number) => WIN_X + 50 + x;
  const sy = (y: number) => WIN_TOP + 110 + y;
  const tx = sx(target.x + cw * 0.62);
  const ty = sy(target.y + ch * 0.55);
  return (
    <>
      <Window title={scene.titulo} u={u} at={0} height={winH} duration={duration} exitAt={duration - 0.3}>
        <div style={{ fontFamily: SERIF, fontSize: 64, color: INK, opacity: prog(u, at.titulo, 0.4) }}>{scene.titulo}</div>
        {scene.opcoes.map((o, i) => {
          const c = cellOf(i);
          const k = pop(u, at.surgem + i * 0.16, 11);
          if (k <= 0) return null;
          const chosen = i === scene.escolhida;
          const wob = interpolate(u, [at.disputa, at.disputa + 0.25, at.organiza], [0, 1, 0], clamp) * Math.sin((u - at.disputa) * 14 + i) * 10;
          const rot = lerp((r() - 0.5) * 30, 0, Math.min(1, k)) + wob * 0.6;
          const lift = chosen ? choose : 0;
          return (
            <div key={i} style={{
              position: "absolute", left: 48 + c.x, top: 40 + 72 + c.y, width: cw, height: ch, translate: `0px ${(1 - Math.min(1, k)) * -420}px`,
              rotate: `${rot}deg`, scale: (1 + lift * 0.08) * (chosen ? 1 : lerp(1, 0.92, recede)), opacity: chosen ? 1 : lerp(1, 0.3, recede), zIndex: chosen ? 5 : 1,
              borderRadius: 26, backgroundColor: chosen && choose > 0.3 ? "#FFF7F3" : "#FAF8F5", border: `${chosen && choose > 0.3 ? 5 : 3}px solid ${chosen && choose > 0.3 ? ORANGE : "#E9E4DD"}`,
              boxShadow: chosen && choose > 0.3 ? "0 24px 50px rgba(217,119,87,0.25)" : "0 8px 20px rgba(0,0,0,0.05)", display: "flex", alignItems: "center", gap: 18, padding: "0 28px",
            }}>
              <CheckBox u={u} at={chosen ? at.escolhe : undefined} size={46} />
              <span style={{ fontFamily: SANS, fontSize: fitSans([o], 40, cw - 130), fontWeight: chosen && choose > 0.3 ? 700 : 500, color: INK }}>{o}</span>
            </div>
          );
        })}
        {scene.motivo && (
          <div style={{ position: "absolute", left: 48, right: 48, top: 40 + 72 + gridTop + rows * (ch + 24) + 10, opacity: prog(u, at.motivo, 0.35), translate: `0px ${(1 - prog(u, at.motivo, 0.4)) * 20}px`, fontFamily: SANS, fontSize: 36, lineHeight: 1.35, color: "#3A3A3A" }}>
            <span style={{ color: ORANGE, fontWeight: 700 }}>Por quê: </span>{scene.motivo}
          </div>
        )}
      </Window>
      <Cursor u={u} keys={[[at.organiza, 980, 1700], [at.escolhe - 0.05, tx, ty], [at.escolhe + 0.6, tx + 40, ty + 60]]} clicks={[at.escolhe]} />
    </>
  );
};

/** Experimento: checklist que se marca sozinho, barra de progresso e notificação de resultado. */
const ExperimentoUI = ({ scene, u, at, duration }: SceneProps<"experimento">) => {
  const n = scene.passos.length;
  const done = scene.passos.reduce((c, _, i) => (u >= at[`passo${i}`] + 0.15 ? c + 1 : c), 0);
  const bar = interpolate(u, [at[`passo0`] ?? 0, (at[`passo${n - 1}`] ?? 0) + 0.3], [0, 1], clamp) * (done / n > 0 ? 1 : 0);
  const hSize = fitSerif(breakLines(scene.hipotese, 26), 58, WIN_WIDTH_TEXT);
  return (
    <>
      <Window title="Teste" u={u} at={0} duration={duration} exitAt={duration - 0.3}>
        <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 700, letterSpacing: "0.12em", color: ORANGE, textTransform: "uppercase", opacity: prog(u, at.hipotese, 0.3) }}>Hipótese</div>
        <div style={{ fontFamily: SERIF, fontSize: hSize, lineHeight: 1.12, color: INK, marginTop: 10, opacity: prog(u, at.hipotese, 0.4), translate: `0px ${(1 - prog(u, at.hipotese, 0.5)) * 24}px` }}>{scene.hipotese}</div>
        <div style={{ height: 8, borderRadius: 4, backgroundColor: SUPPORT, marginTop: 34, overflow: "hidden" }}>
          <div style={{ width: `${Math.max(bar, done / n) * 100}%`, height: "100%", backgroundColor: ORANGE, borderRadius: 4 }} />
        </div>
        <div style={{ marginTop: 18 }}>
          {scene.passos.map((p, i) => {
            const t = at[`passo${i}`];
            const k = pop(u, (at.vira_teste ?? 0) + i * 0.08, 13);
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 26, padding: "22px 0", borderBottom: i < n - 1 ? `2px solid ${SUPPORT}` : undefined, opacity: Math.min(1, k * 1.5), translate: `${(1 - Math.min(1, k)) * 80}px 0px` }}>
                <CheckBox u={u} at={u >= t ? t : undefined} />
                <span style={{ fontFamily: SANS, fontSize: 42, fontWeight: u >= t ? 600 : 400, color: u >= t ? INK : GRAY }}>{p}</span>
              </div>
            );
          })}
        </div>
      </Window>
      <Toast u={u} at={at.resultado} title={scene.resultado.rotulo} text={scene.resultado.texto} top={1330} />
    </>
  );
};

/** Contraste: chave liga/desliga; o cursor vira a chave e o cartão gira do "antes" para o "depois". */
const ContrasteUI = ({ scene, u, at, duration }: SceneProps<"contraste">) => {
  const flip = prog(u, at.descarta, 0.55, Easing.inOut(Easing.cubic));
  const showBack = flip >= 0.5;
  const side = showBack ? scene.depois : scene.antes;
  const knob = flip;
  const tSize = fitSerif(breakLines(side.texto, 24), 62, WIN_WIDTH_TEXT - 40);
  const swX = WIN_X + 50 + WIN_WIDTH_TEXT / 2;
  const swY = WIN_TOP + 110 + 120 + 50;
  return (
    <>
      <Window title={scene.titulo} u={u} at={0} duration={duration} exitAt={duration - 0.3}>
        <div style={{ fontFamily: SERIF, fontSize: 62, color: INK, opacity: prog(u, at.titulo, 0.4) }}>{scene.titulo}</div>
        {/* Seletor de dois estados */}
        <div style={{ position: "relative", marginTop: 34, height: 100, borderRadius: 50, backgroundColor: SUPPORT, display: "flex", alignItems: "center" }}>
          <div style={{ position: "absolute", top: 8, left: `calc(${knob * 50}% + 8px)`, width: "calc(50% - 16px)", height: 84, borderRadius: 42, backgroundColor: knob > 0.5 ? ORANGE : INK, boxShadow: "0 10px 24px rgba(0,0,0,0.18)" }} />
          {[scene.antes.rotulo, scene.depois.rotulo].map((l, i) => (
            <div key={i} style={{ position: "relative", flex: 1, textAlign: "center", fontFamily: SANS, fontSize: 34, fontWeight: 700, color: (i === 0) === knob <= 0.5 ? "white" : GRAY }}>{l}</div>
          ))}
        </div>
        <div style={{ perspective: 1600, marginTop: 40 }}>
          <div style={{ rotate: `y ${showBack ? (1 - flip) * -180 + 0 : flip * 180}deg`, padding: "40px 44px", borderRadius: 30, backgroundColor: showBack ? "#FFF7F3" : "#FAF8F5", border: `3px solid ${showBack ? ORANGE : "#E9E4DD"}`, minHeight: 260, opacity: prog(u, at.antes, 0.4) }}>
            <div style={{ fontFamily: SANS, fontSize: 28, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: showBack ? ORANGE : GRAY }}>{side.rotulo}</div>
            <div style={{ position: "relative", fontFamily: SERIF, fontSize: tSize, lineHeight: 1.15, color: INK, marginTop: 14, textDecoration: !showBack && u > at.descarta - 0.1 ? "line-through" : undefined, textDecorationColor: "rgba(10,10,10,0.5)" }}>{side.texto}</div>
          </div>
        </div>
      </Window>
      <Cursor u={u} keys={[[at.antes + 0.2, 900, 1600], [at.descarta - 0.08, swX + 160, swY], [at.descarta + 0.7, swX + 210, swY + 120]]} clicks={[at.descarta]} />
    </>
  );
};

/** Passos: app de etapas; cada passo entra com número, a linha liga as etapas e um contador avança. */
const PassosUI = ({ scene, u, at, duration }: SceneProps<"passos">) => {
  const n = scene.passos.length;
  const reached = scene.passos.reduce((c, _, i) => (u >= at[`passo${i}`] ? i : c), -1);
  const rowH = 128;
  return (
    <Window title={`${Math.max(0, reached + 1)}/${n} etapas`} u={u} at={0} duration={duration} exitAt={duration - 0.3}>
      <div style={{ fontFamily: SERIF, fontSize: fitSerif([scene.titulo], 66, WIN_WIDTH_TEXT), color: INK, opacity: prog(u, at.titulo, 0.4) }}>{scene.titulo}</div>
      <div style={{ position: "relative", marginTop: 30, height: n * rowH }}>
        <div style={{ position: "absolute", left: 35, top: 40, width: 6, height: Math.max(0, (n - 1) * rowH * interpolate(u, [at.passo0 ?? 0, (at[`passo${n - 1}`] ?? 0) + 0.3], [0, 1], clamp)), backgroundColor: ORANGE, borderRadius: 3 }} />
        {scene.passos.map((p, i) => {
          const k = pop(u, at[`passo${i}`], 11);
          const on = i <= reached;
          return (
            <div key={i} style={{ position: "absolute", top: i * rowH, left: 0, right: 0, display: "flex", alignItems: "center", gap: 34, opacity: Math.min(1, k * 1.6 + 0.25), translate: `${(1 - Math.min(1, k)) * 120}px 0px` }}>
              <div style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: on ? ORANGE : "white", border: `4px solid ${on ? ORANGE : "#DDD8D1"}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: 40, color: on ? "white" : GRAY, scale: 1 + 0.2 * Math.sin(Math.PI * Math.min(1, k)), flexShrink: 0 }}>{i + 1}</div>
              <span style={{ fontFamily: SANS, fontSize: 44, fontWeight: on ? 600 : 400, color: on ? INK : GRAY }}>{p}</span>
            </div>
          );
        })}
      </div>
    </Window>
  );
};

/** Lista: baralho de cartões que chegam de lados alternados e, no fim, se alinham com check. */
const ListaUI = ({ scene, u, at, duration }: SceneProps<"lista">) => {
  const recap = prog(u, at.recapitula, 0.6, Easing.inOut(Easing.cubic));
  return (
    <>
      <div style={{ position: "absolute", left: SAFE_X, right: SAFE_X, top: 420, opacity: prog(u, at.titulo, 0.4) }}>
        <KineticLine text={scene.titulo} u={u} t={at.titulo} style="slam" size={fitSerif([scene.titulo], 76, 860)} />
      </div>
      {scene.itens.map((it, i) => {
        const k = pop(u, at[`item${i}`], 12);
        if (k <= 0) return null;
        const fromLeft = i % 2 === 0;
        const y = 580 + i * 200;
        const rot = lerp(fromLeft ? -7 : 7, 0, Math.max(Math.min(1, k) * 0.4, recap));
        return (
          <div key={i} style={{
            position: "absolute", left: WIN_X, width: WIN_W, top: y, translate: `${(1 - Math.min(1, k)) * (fromLeft ? -900 : 900)}px 0px`, rotate: `${rot}deg`,
            display: "flex", gap: 28, alignItems: "center", padding: "30px 38px", borderRadius: 32, backgroundColor: "white", boxShadow: shadow, border: "2px solid #ECE8E2",
          }}>
            <CheckBox u={u} at={recap > 0 ? at.recapitula + i * 0.08 : undefined} size={50} />
            <div>
              <div style={{ fontFamily: SANS, fontSize: 40, fontWeight: 700, color: INK }}>{it.rotulo}</div>
              {it.detalhe && <div style={{ fontFamily: SANS, fontSize: 32, lineHeight: 1.3, color: "#6B6B6B", marginTop: 4 }}>{it.detalhe}</div>}
            </div>
          </div>
        );
      })}
      <div style={{ display: "none" }}>{duration}</div>
    </>
  );
};

/** Destaque: post de rede social do próprio Adremai, com curtida e salvamento que estalam. */
const DestaqueUI = ({ scene, u, at, duration }: SceneProps<"destaque">) => {
  const size = fitSerif(breakLines(scene.citacao, 22), 72, WIN_WIDTH_TEXT);
  const like = pop(u, at.enfase, 8);
  return (
    <Window title="@adremai" u={u} at={0} duration={duration} exitAt={duration - 0.3}>
      <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
        <div style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: INK, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: 44, color: "white" }}>a<span style={{ color: ORANGE }}>.</span></div>
        <div>
          <div style={{ fontFamily: SANS, fontSize: 32, fontWeight: 700, color: INK }}>adremai</div>
          <div style={{ fontFamily: SANS, fontSize: 26, color: GRAY }}>{scene.autoria ?? "seu cofundador de IA"}</div>
        </div>
      </div>
      <div style={{ fontFamily: SERIF, fontSize: size, lineHeight: 1.12, color: INK, marginTop: 34 }}>
        {breakLines(scene.citacao, 22).map((l, i) => <div key={i} style={{ opacity: prog(u, (at.trecho0 ?? 0) + i * 0.12, 0.35), translate: `0px ${(1 - prog(u, (at.trecho0 ?? 0) + i * 0.12, 0.45)) * 30}px` }}>{l}</div>)}
      </div>
      <div style={{ display: "flex", gap: 34, marginTop: 40, alignItems: "center" }}>
        <svg width={64} height={64} viewBox="0 0 24 24" style={{ scale: 1 + 0.35 * Math.sin(Math.PI * Math.min(1, like)) }}>
          <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={like > 0.2 ? ORANGE : "none"} stroke={like > 0.2 ? ORANGE : INK} strokeWidth={1.8} />
        </svg>
        <svg width={60} height={60} viewBox="0 0 24 24" style={{ scale: 1 + 0.3 * Math.sin(Math.PI * Math.min(1, pop(u, (at.enfase ?? 0) + 0.25, 8))) }}>
          <path d="M6 3h12v18l-6-4-6 4z" fill={u > (at.enfase ?? 99) + 0.3 ? INK : "none"} stroke={INK} strokeWidth={1.8} strokeLinejoin="round" />
        </svg>
        <span style={{ fontFamily: SANS, fontSize: 30, color: GRAY, opacity: prog(u, (at.enfase ?? 0) + 0.3, 0.3) }}>Salvo para revisar</span>
      </div>
    </Window>
  );
};

/** Conversa: app de mensagens com cabeçalho, indicador de digitação e balões que sobem. */
const ConversaUI = ({ scene, u, at, duration }: SceneProps<"conversa">) => (
  <Window title="Conversa · Adremai" u={u} at={0} duration={duration} exitAt={duration - 0.3}>
    <div style={{ display: "flex", flexDirection: "column", gap: 24, minHeight: 520 }}>
      {scene.mensagens.map((m, i) => {
        const t = at[`msg${i}`];
        const k = pop(u, t, 13);
        if (k <= 0) return null;
        const founder = m.de === "fundador";
        const dots = !founder && u < t + 0.4;
        return (
          <div key={i} style={{ display: "flex", justifyContent: founder ? "flex-end" : "flex-start", scale: Math.min(1, k), transformOrigin: founder ? "100% 100%" : "0% 100%", opacity: Math.min(1, k * 2) }}>
            <div style={{ maxWidth: 700, padding: "26px 34px", borderRadius: founder ? "34px 34px 10px 34px" : "34px 34px 34px 10px", backgroundColor: founder ? INK : ORANGE, color: "white", fontFamily: SANS, fontSize: 38, lineHeight: 1.35, fontWeight: founder ? 400 : 600 }}>
              {dots ? <span style={{ letterSpacing: 8 }}>{[0, 1, 2].map((d) => <span key={d} style={{ opacity: 0.4 + 0.6 * Math.abs(Math.sin((u - t) * 9 + d)) }}>●</span>)}</span>
                : founder ? <Typed text={m.texto} u={u} at={t} cps={60} /> : m.texto}
            </div>
          </div>
        );
      })}
    </div>
  </Window>
);

/** Documento: o título é digitado e as linhas entram com check, como um plano que se preenche. */
const DocumentoUI = ({ scene, u, at, duration }: SceneProps<"documento">) => (
  <Window title={scene.rotulo} u={u} at={at.cartao ?? 0} duration={duration} exitAt={duration - 0.3}>
    <div style={{ fontFamily: SERIF, fontSize: fitSerif([scene.titulo], 84, WIN_WIDTH_TEXT), color: INK, minHeight: 100 }}>
      <Typed text={scene.titulo} u={u} at={at.titulo} cps={18} />
    </div>
    <div style={{ marginTop: 20 }}>
      {scene.linhas.map((l, i) => {
        const t = at[`linha${i}`];
        const k = pop(u, t, 12);
        return (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "24px 0", borderBottom: `2px solid ${SUPPORT}`, opacity: Math.min(1, k * 1.5), translate: `${(1 - Math.min(1, k)) * -60}px 0px` }}>
            <span style={{ fontFamily: SANS, fontSize: 34, fontWeight: 700, color: INK }}>{l.chave}</span>
            <span style={{ fontFamily: SANS, fontSize: 34, color: "#4A4A4A", textAlign: "right" }}>{l.valor}</span>
          </div>
        );
      })}
    </div>
  </Window>
);

export const UI_SCENES = {
  afirmacao: AfirmacaoUI, escolha: EscolhaUI, experimento: ExperimentoUI, contraste: ContrasteUI, passos: PassosUI,
  lista: ListaUI, destaque: DestaqueUI, conversa: ConversaUI, documento: DocumentoUI,
} as const;

/** Ícone de cada cena na bandeja do topo (como o Reel C3: a bandeja enche a cada etapa). */
export const TRAY_ICON: Record<string, string> = {
  gancho: "?", afirmacao: "!", escolha: "◎", experimento: "✓", contraste: "⇄", passos: "→", lista: "≡", destaque: "❝", conversa: "…", documento: "¶", fechamento: "•",
};
