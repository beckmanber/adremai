// Cena 1 (9 s): o painel inicial pergunta "O que devemos construir?"; o cursor clica em "Não tenho ideia", o
// dado rola e revela a ideia da Sondo.
import { Easing } from "remotion";
import { COPY, UI } from "../copy";
import { Badge, type Cue, Cursor, Kicker, LightBg, lerp, outro, Panel, pop, prog, Title, track, useT } from "../kit";
import { C, SANS, TRACK } from "../theme";

const P = { x: 860, y: 230, w: 920, h: 600 };
const BTN_Y = [P.y + 210, P.y + 316, P.y + 422];
const CLICK = 2.7;
const ROLL = 3.1;
const REVEAL = 4.6;
const OUT = 8.35;

export const cues: Cue[] = [
  { t: 0.35, sfx: "pop-low.wav", volume: 0.5 },
  { t: CLICK, sfx: "click.wav", volume: 0.8 },
  { t: ROLL, sfx: "fwip.wav", volume: 0.4 },
  { t: ROLL + 0.5, sfx: "tap-small.wav", volume: 0.5 },
  { t: ROLL + 0.95, sfx: "tap-small.wav", volume: 0.45 },
  { t: REVEAL, sfx: "ding.wav", volume: 0.55 },
  { t: OUT, sfx: "fwip.wav", volume: 0.3 },
];

const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.28, 0.28], [0.72, 0.72]],
  3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]],
  4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  5: [[0.26, 0.26], [0.74, 0.26], [0.5, 0.5], [0.26, 0.74], [0.74, 0.74]],
  6: [[0.28, 0.24], [0.72, 0.24], [0.28, 0.5], [0.72, 0.5], [0.28, 0.76], [0.72, 0.76]],
};

const Die = ({ u }: { u: number }) => {
  const k = prog(u, ROLL, 1.3, Easing.out(Easing.cubic));
  const face = k >= 1 ? 6 : 1 + (Math.floor(u * 11) % 6);
  const size = 150;
  const bounce = Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k) * 60;
  return (
    <div style={{ width: size, height: size, translate: `0 ${-bounce}px`, rotate: `${lerp(-540, 0, k)}deg`, scale: pop(u, ROLL, 11), borderRadius: 34, backgroundColor: C.ember, boxShadow: "0 24px 50px rgba(189,98,70,0.35)", position: "relative" }}>
      {PIPS[face].map(([x, y], i) => (
        <span key={i} style={{ position: "absolute", left: x * size - 12, top: y * size - 12, width: 24, height: 24, borderRadius: 99, backgroundColor: C.card }} />
      ))}
    </div>
  );
};

export const Ideia = () => {
  const u = useT();
  const ask = 1 - outro(u, ROLL - 0.15, 0.3);
  const rolling = u >= ROLL - 0.1 && u < REVEAL + 0.3;
  const rollFade = prog(u, ROLL - 0.1, 0.3) * (1 - outro(u, REVEAL - 0.2, 0.3));
  const r = prog(u, REVEAL, 0.8);
  const hover = track(u, [[2.2, 0], [2.45, 1]]);
  return (
    <LightBg>
      <Title copy={COPY.ideia[0]} u={u} at={0.25} out={OUT} x={130} y={385} />
      <Panel u={u} at={0.35} out={OUT} x={P.x} y={P.y} w={P.w} h={P.h} pad={56}>
        <div style={{ opacity: ask, translate: `0 ${(1 - ask) * -30}px` }}>
          <Kicker text="Começar um negócio" />
          <div style={{ fontFamily: SANS, fontSize: 58, fontWeight: 640, letterSpacing: TRACK, color: C.ink, marginTop: 14 }}>{UI.ideia.question}</div>
          {UI.ideia.options.map((label, i) => {
            const chosen = i === 1;
            const on = chosen ? Math.max(hover * 0.4, u >= CLICK ? 1 : 0) : 0;
            return (
              <div
                key={label}
                style={{
                  position: "absolute", left: 56, right: 56, top: BTN_Y[i] - P.y, height: 86, borderRadius: 16,
                  border: `1.5px solid ${on ? C.ember : C.line}`, backgroundColor: on >= 1 ? C.ember : on > 0 ? C.emberTint : C.paper,
                  display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 28px",
                  fontFamily: SANS, fontSize: 29, fontWeight: 600, color: on >= 1 ? C.card : C.ink,
                  opacity: prog(u, 0.7 + i * 0.12, 0.4), translate: `0 ${(1 - prog(u, 0.7 + i * 0.12, 0.5)) * 24}px`,
                  scale: chosen && u >= CLICK && u < CLICK + 0.15 ? 0.98 : 1,
                }}
              >
                {label}
                <span style={{ fontSize: 26, opacity: 0.7 }}>→</span>
              </div>
            );
          })}
        </div>
        {rolling ? (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 36, opacity: rollFade }}>
            <Die u={u} />
            <div style={{ fontFamily: SANS, fontSize: 26, fontWeight: 550, color: C.muted }}>{UI.ideia.rolling}</div>
          </div>
        ) : null}
        {u >= REVEAL ? (
          <div style={{ position: "absolute", inset: 56, display: "flex", flexDirection: "column", justifyContent: "center", opacity: r, translate: `0 ${(1 - r) * 30}px` }}>
            <Badge label={UI.ideia.kicker} tone="ember" size={18} style={{ alignSelf: "flex-start" }} />
            <div style={{ fontFamily: SANS, fontSize: 132, fontWeight: 680, letterSpacing: "-0.065em", color: C.ink, marginTop: 26, lineHeight: 1 }}>
              {UI.ideia.idea}
              <span style={{ color: C.ember }}>.</span>
            </div>
            <div style={{ fontFamily: SANS, fontSize: 32, fontWeight: 450, color: C.inkSoft, marginTop: 22, maxWidth: 700, lineHeight: 1.3 }}>{UI.ideia.ideaLine}</div>
            <div style={{ display: "flex", gap: 10, marginTop: 34 }}>
              {["SaaS", "B2B", "Pesquisa"].map((tag, i) => (
                <span key={tag} style={{ fontFamily: SANS, fontSize: 18, fontWeight: 600, color: C.inkSoft, padding: "8px 16px", borderRadius: 99, border: `1.5px solid ${C.line}`, opacity: prog(u, REVEAL + 0.5 + i * 0.1, 0.4) }}>{tag}</span>
              ))}
            </div>
          </div>
        ) : null}
      </Panel>
      <Cursor u={u} path={[[1.5, 1620, 990], [2.45, 1180, BTN_Y[1] + 56 + 44], [3.4, 1200, BTN_Y[1] + 56 + 54], [4.4, 1760, 1000]]} clicks={[CLICK]} />
    </LightBg>
  );
};
