// Peças do vídeo do funil (refeitas em 29/11 a pedido do fundador: as bolinhas precisam ter gravidade e andar
// DENTRO do funil). O funil é uma peça só com três etapas (topo, meio, fundo) e um bico; as bolinhas caem com
// gravidade, as que caem fora da boca passam direto, as de dentro escorregam pelas paredes até o bico, e as que se
// perdem entre as etapas apagam dentro do funil (não atravessam a parede).
import type React from "react";
import { random } from "remotion";
import { Kicker, lerp, prog } from "../kit";
import { C, SANS } from "../theme";
import { STAGES } from "./copy";

export type Geo = { cx: number; top: number; h: number; topW: number; botW: number; spout: number };
export const GEO: Geo = { cx: 1420, top: 190, h: 600, topW: 820, botW: 150, spout: 70 };
/** Funil pequeno à direita, como mapa, nas cenas de cada etapa. */
export const MINI: Geo = { cx: 1690, top: 210, h: 500, topW: 380, botW: 90, spout: 50 };

export const widthAt = (g: Geo, y: number) => lerp(g.topW, g.botW, Math.max(0, Math.min(1, (y - g.top) / g.h)));
/** Etapa i (0 topo, 1 meio, 2 fundo): faixa vertical e larguras. */
export function band(g: Geo, i: number) {
  const y0 = g.top + (g.h * i) / 3;
  const y1 = g.top + (g.h * (i + 1)) / 3;
  return { y0, y1, mid: (y0 + y1) / 2, w0: widthAt(g, y0), w1: widthAt(g, y1) };
}
const wall = (g: Geo) => `M${g.cx - g.topW / 2} ${g.top} L${g.cx - g.botW / 2} ${g.top + g.h} L${g.cx - g.botW / 4} ${g.top + g.h + 10} L${g.cx - g.botW / 4} ${g.top + g.h + g.spout} M${g.cx + g.topW / 2} ${g.top} L${g.cx + g.botW / 2} ${g.top + g.h} L${g.cx + g.botW / 4} ${g.top + g.h + 10} L${g.cx + g.botW / 4} ${g.top + g.h + g.spout}`;

const TINT_LIGHT = ["#ffffff", "#fcf7f2", "#f8eee6"];
const TINT_DARK = ["#1c1d19", "#211f1b", "#26211c"];

export const Funnel = ({ u, at = [0, 0.2, 0.4], g = GEO, dark = false, focus, compact = false, labels = true }: { u: number; at?: number[]; g?: Geo; dark?: boolean; focus?: number; compact?: boolean; labels?: boolean }) => {
  const draw = prog(u, at[0], 0.8);
  return (
    <>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        {STAGES.map((s, i) => {
          const b = band(g, i);
          const k = prog(u, at[i], 0.6);
          const on = focus === i;
          return <path key={s.key} d={`M${g.cx - b.w0 / 2} ${b.y0} L${g.cx + b.w0 / 2} ${b.y0} L${g.cx + b.w1 / 2} ${b.y1} L${g.cx - b.w1 / 2} ${b.y1} Z`} fill={on ? (dark ? "#3a2a22" : C.emberTint) : (dark ? TINT_DARK : TINT_LIGHT)[i]} opacity={k * (focus === undefined || on ? 1 : 0.55)} />;
        })}
        {[1, 2].map((i) => {
          const b = band(g, i);
          return <line key={i} x1={g.cx - b.w0 / 2 + 6} x2={g.cx + b.w0 / 2 - 6} y1={b.y0} y2={b.y0} stroke={dark ? C.darkLine : C.line} strokeWidth={2} strokeDasharray="6 8" opacity={prog(u, at[i], 0.5)} />;
        })}
        <path d={wall(g)} fill="none" stroke={dark ? "#5a5c52" : C.lineStrong} strokeWidth={compact ? 3 : 4} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - draw} />
      </svg>
      {labels
        ? STAGES.map((s, i) => {
            const b = band(g, i);
            const k = prog(u, at[i] + 0.3, 0.4);
            const on = focus === undefined || focus === i;
            return (
              <div key={s.key} style={{ position: "absolute", right: 1920 - (g.cx - widthAt(g, b.mid) / 2) + (compact ? 14 : 24), top: b.mid - (compact ? 10 : 26), textAlign: "right", whiteSpace: "nowrap", opacity: k * (on ? 1 : 0.4) }}>
                <Kicker text={s.label} size={compact ? 13 : 16} color={focus === i ? C.ember : dark ? C.onDarkMuted : C.muted} />
                {compact ? null : <div style={{ fontFamily: SANS, fontSize: 17, fontWeight: 600, color: dark ? C.onDark : C.inkSoft, marginTop: 6 }}>{s.channels.join(" · ")}</div>}
              </div>
            );
          })
        : null}
    </>
  );
};

type Ball = { x: number; y: number; alpha: number; state: "dentro" | "fora" | "perdida" | "saiu" };
const G_ACC = 650;
const MAX_V = 380;
const DT = 1 / 60;

/** Simula uma bolinha do nascimento até `age` segundos (determinístico, passo de 1/60 s). */
function simulate(g: Geo, j: number, age: number, spread: number, lossy: boolean, r: number): Ball {
  const off = (random(`off-${j}`) - 0.5) * spread;
  let x = g.cx + off * g.topW;
  let y = g.top - 150 - random(`y-${j}`) * 60;
  let vy = 80;
  let vx = (random(`vx-${j}`) - 0.5) * 40;
  const outside = Math.abs(x - g.cx) > g.topW / 2 - r;
  const roll = random(`loss-${j}`);
  const loseAt = !lossy ? 99 : roll < 0.4 ? 1 : roll < 0.7 ? 2 : roll < 0.85 ? 3 : 99;
  let lostSince = -1;
  let doneSince = -1;
  for (let t = 0; t < age; t += DT) {
    vy = Math.min(MAX_V, vy + G_ACC * DT);
    y += vy * DT;
    x += vx * DT;
    if (!outside && y >= g.top && y <= g.top + g.h) {
      const half = widthAt(g, y) / 2 - r;
      if (Math.abs(x - g.cx) > half) {
        x = g.cx + Math.sign(x - g.cx) * half;
        vx = 0;
        vy *= 0.97;
      }
      const stage = Math.floor(((y - g.top) / g.h) * 3) + 1;
      if (lostSince < 0 && stage >= loseAt && stage <= 3 && (y - g.top) / g.h > (loseAt - 1) / 3 + 0.12) lostSince = t;
    }
    if (!outside && y > g.top + g.h) {
      x = lerp(x, g.cx, 0.25);
      if (doneSince < 0 && y > g.top + g.h + g.spout) doneSince = t;
    }
    if (lostSince >= 0) vy *= 0.9;
  }
  if (outside) return { x, y, alpha: 1 - Math.max(0, (y - g.top - g.h) / 200), state: "fora" };
  if (lostSince >= 0) return { x, y, alpha: Math.max(0, 1 - (age - lostSince) / 0.5), state: "perdida" };
  if (doneSince >= 0) return { x, y, alpha: Math.max(0, 1 - (age - doneSince) / 0.4), state: "saiu" };
  return { x, y, alpha: 1, state: "dentro" };
}

/**
 * Bolinhas caindo no funil a partir de `from`, `rate` por segundo. `spread` = largura da chuva em relação à boca
 * (acima de 1, parte cai fora e passa direto). `lossy`: parte se perde entre as etapas (apaga dentro do funil).
 */
export const Drops = ({ u, from, rate, g = GEO, until = 999, dark = false, spread = 0.8, lossy = true, size = 18 }: { u: number; from: number; rate: number; g?: Geo; until?: number; dark?: boolean; spread?: number; lossy?: boolean; size?: number }) => {
  const life = 4.4;
  const first = Math.max(0, Math.ceil((u - life - from) * rate));
  const last = Math.floor((Math.min(u, until) - from) * rate);
  const out: React.ReactNode[] = [];
  for (let j = first; j <= last; j++) {
    const age = u - (from + j / rate);
    if (age < 0 || age > life) continue;
    const b = simulate(g, j, age, spread, lossy, size / 2);
    if (b.alpha <= 0) continue;
    const color = b.state === "perdida" ? (dark ? "#55574e" : C.lineStrong) : b.state === "saiu" ? C.olive : dark ? C.copper : C.ember;
    out.push(<span key={j} style={{ position: "absolute", left: b.x - size / 2, top: b.y - size / 2, width: size, height: size, borderRadius: 99, backgroundColor: color, opacity: b.alpha * (b.state === "fora" ? 0.55 : 1), boxShadow: b.state === "saiu" ? "0 0 0 6px rgba(70,82,56,0.18)" : "none" }} />);
  }
  return <>{out}</>;
};

/** Pontos que saem de um cartão (a) e voam até a boca do funil (b), um a cada `every` segundos. */
export const Stream = ({ u, from, until, a, b, every = 0.5, color = C.ember }: { u: number; from: number; until: number; a: [number, number]; b: [number, number]; every?: number; color?: string }) => {
  const out: React.ReactNode[] = [];
  const d = 0.9;
  for (let t0 = from; t0 <= Math.min(u, until); t0 += every) {
    const f = (u - t0) / d;
    if (f < 0 || f > 1) continue;
    const e = 1 - (1 - f) * (1 - f);
    const x = lerp(a[0], b[0], e);
    const y = lerp(a[1], b[1], e) - Math.sin(f * Math.PI) * 70;
    out.push(<span key={t0.toFixed(2)} style={{ position: "absolute", left: x - 8, top: y - 8, width: 16, height: 16, borderRadius: 99, backgroundColor: color, opacity: Math.min(1, f * 4) * (1 - Math.max(0, f - 0.85) * 6) }} />);
  }
  return <>{out}</>;
};
