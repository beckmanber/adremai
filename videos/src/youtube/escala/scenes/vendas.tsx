// Cena 4 (13 s): fichas de leads entram sem parar e andam pelo funil de vendas (Leads → Contatados → Responderam
// → Reuniões), com contadores subindo; o terminal escuro de prospecção corre embaixo.
import { Easing } from "remotion";
import { type Cue, DotWipe, Kicker, LightBg, lerp, Mono, outro, Panel, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const OUT = secondsOf("vendas") - 1.2;
const WIPE = secondsOf("vendas") - 0.95;
const B = { x: 880, y: 110, w: 940, h: 580 };
const COL_W = (B.w - 3 * 16) / 4;
const colX = (c: number) => B.x + c * (COL_W + 16);
const N = 56;
const L0 = 0.8;
const L_STEP = 0.22;
const LOG0 = 1.4;
const LOG_STEP = 1.8;
const AV = 56;
const PALETTE = [C.beige, C.emberTint, C.oliveTint, C.sunken, "#e2eaf1", "#f6ead0"];
const INITIALS = ["MT", "RO", "BR", "DP", "HD", "CM", "LA", "JS", "PF", "TV", "AN", "GS"];

/** Estágio de cada lead no tempo `u` (−1 = ainda não chegou). */
function stage(i: number, u: number): number {
  const t = L0 + i * L_STEP;
  if (u < t) return -1;
  if (i % 7 === 0 && u >= t + 2.6) return 3;
  if (i % 3 === 0 && u >= t + 1.6) return 2;
  if (u >= t + 0.7) return 1;
  return 0;
}
function since(i: number, s: number): number {
  const t = L0 + i * L_STEP;
  return [t, t + 0.7, t + 1.6, t + 2.6][s];
}

export const cues: Cue[] = [
  { t: 0.4, sfx: "pop-low.wav", volume: 0.4 },
  ...Array.from({ length: N }, (_, i) => ({ t: L0 + i * L_STEP, sfx: "tap-small.wav", volume: 0.12 })),
  ...Array.from({ length: N }, (_, i) => i).filter((i) => i % 3 === 0).map((i) => ({ t: L0 + i * L_STEP + 1.6, sfx: "receive.wav", volume: 0.22 })),
  ...Array.from({ length: N }, (_, i) => i).filter((i) => i % 7 === 0).map((i) => ({ t: L0 + i * L_STEP + 2.6, sfx: "ding.wav", volume: 0.3 })),
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.4 },
];

export const Vendas = () => {
  const u = useT();
  const e = outro(u, OUT);
  const shown = UI.vendas.log.map((l, i) => ({ l, i, at: LOG0 + i * LOG_STEP })).filter((x) => u >= x.at);
  const scroll = Math.max(0, shown.length - 4) * 40;
  const per = [0, 1, 2, 3].map((c) => Array.from({ length: N }, (_, i) => i).filter((i) => stage(i, u) >= c).length);
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.04, 1000, 520], [6, 1.0, 960, 540], [16, 1.04, 1000, 540]]}>
        <Title copy={COPY.vendas[0]} u={u} at={0.3} out={OUT} x={130} y={400} />
        <div style={{ opacity: 1 - e }}>
          {UI.vendas.columns.map((col, c) => (
            <div key={col} style={{ position: "absolute", left: colX(c), top: B.y, width: COL_W, height: B.h, borderRadius: 16, backgroundColor: c === 3 ? C.oliveTint : "#fff", border: `1.5px solid ${C.line}`, padding: 16, opacity: prog(u, 0.4 + c * 0.1, 0.4), translate: `0 ${(1 - prog(u, 0.4 + c * 0.1, 0.4)) * 30}px` }}>
              <Kicker text={col} size={13} />
              <div style={{ fontFamily: SANS, fontSize: 44, fontWeight: 700, letterSpacing: "-0.05em", color: c === 3 ? C.olive : C.ink, marginTop: 4 }}>{per[c]}</div>
            </div>
          ))}
          {Array.from({ length: N }, (_, i) => {
            const s = stage(i, u);
            if (s < 0) return null;
            const here = Array.from({ length: N }, (_, j) => j).filter((j) => stage(j, u) === s);
            const order = here.length - 1 - here.indexOf(i);
            if (order > 11) return null;
            const k = Math.min(1, pop(u, since(i, s), 13));
            const x = colX(s) + 16 + (order % 3) * (AV + 10);
            const y = B.y + 110 + Math.floor(order / 3) * (AV + 12);
            const from = s > 0 ? -90 : -30;
            return (
              <div key={i} style={{ position: "absolute", left: x, top: y, width: AV, height: AV, borderRadius: 99, backgroundColor: PALETTE[i % PALETTE.length], border: `2px solid ${s === 3 ? C.olive : s === 2 ? C.ember : "#fff"}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SANS, fontSize: 17, fontWeight: 700, color: C.inkSoft, translate: `${(1 - k) * from}px 0`, opacity: Math.min(1, k * 2), scale: lerp(0.6, 1, k), boxShadow: "0 6px 14px rgba(25,27,24,0.08)" }}>
                {INITIALS[i % INITIALS.length]}
              </div>
            );
          })}
          <Panel u={u} at={1.0} x={880} y={720} w={940} h={250} dark title={UI.vendas.terminal} pad={22}>
            <div style={{ position: "absolute", inset: "14px 22px", overflow: "hidden" }}>
              <div style={{ translate: `0 ${-scroll}px` }}>
                {shown.map(({ l, i, at }) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", height: 40, opacity: prog(u, at, 0.25, Easing.out(Easing.cubic)) }}>
                    <span style={{ width: 28, color: l.startsWith("Resposta") || l.startsWith("Reunião") ? C.copper : "#8fb07a", fontFamily: SANS, fontSize: 18 }}>{l.startsWith("Resposta") || l.startsWith("Reunião") ? "★" : "✓"}</span>
                    <Mono size={19} color={C.onDark}>{l}</Mono>
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </div>
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
