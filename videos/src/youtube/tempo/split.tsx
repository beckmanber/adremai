// Tela dividida do vídeo "antes e depois de um dia": à esquerda "Sozinho" (cinza cansado), à direita "Com o Adremai"
// (papel claro). `night` (0→1) escurece as duas metades: a esquerda fica fria, a direita fica quente. O relógio do
// topo é compartilhado: o mesmo dia andando nas duas metades.
import type React from "react";
import { Kicker, lerp } from "../kit";
import { C, MONO, SANS } from "../theme";
import { UI } from "./copy";

export const HALF = 960;

const mix = (a: string, b: string, k: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], k))).join(",")})`;
};

export const LEFT_BG = "#e6e4de";
export const RIGHT_BG = C.paper;

export const Split = ({ night = 0, clock, left, right, labels = 1 }: { night?: number; clock: string; left: React.ReactNode; right: React.ReactNode; labels?: number }) => (
  <>
    <div style={{ position: "absolute", left: 0, top: 0, width: HALF, height: 1080, backgroundColor: mix(LEFT_BG, "#141519", night), overflow: "hidden" }}>
      {night > 0 ? <div style={{ position: "absolute", inset: 0, background: "radial-gradient(500px 400px at 50% 60%, rgba(120,150,220,0.12), rgba(0,0,0,0) 70%)", opacity: night }} /> : null}
      {left}
    </div>
    <div style={{ position: "absolute", left: HALF, top: 0, width: HALF, height: 1080, backgroundColor: mix(RIGHT_BG, "#241a14", night), overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(600px 500px at 50% 55%, ${night > 0.5 ? "rgba(228,153,121,0.22)" : "rgba(250,233,224,0.9)"}, rgba(0,0,0,0) 70%)` }} />
      {right}
    </div>
    <div style={{ position: "absolute", left: HALF - 1, top: 0, width: 2, height: 1080, backgroundColor: night > 0.5 ? "#3a3b36" : C.lineStrong }} />
    {[0, 1].map((i) => (
      <div key={i} style={{ position: "absolute", left: i ? HALF + 150 : 80, top: 64, opacity: labels }}>
        <Kicker text={UI.sides[i]} size={20} color={i ? C.ember : night > 0.5 ? "#8a8d96" : C.muted} />
      </div>
    ))}
    <div style={{ position: "absolute", left: HALF - 110, top: 44, width: 220, height: 66, borderRadius: 99, backgroundColor: C.ink, border: `2px solid ${night > 0.5 ? "#3a3b36" : C.ink}`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 34, fontWeight: 700, color: C.onDark, letterSpacing: "-0.02em", opacity: labels, boxShadow: "0 14px 30px rgba(0,0,0,0.2)", zIndex: 10 }}>{clock}</div>
  </>
);

/** "08:00" a partir de minutos desde 00:00. */
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(Math.floor(minutes % 60)).padStart(2, "0")}`;

/** Cartão de uma metade (coordenadas locais da metade). */
export const HalfCard = ({ x = 80, y, w = 800, h, children, dark = false, style }: { x?: number; y: number; w?: number; h?: number; children: React.ReactNode; dark?: boolean; style?: React.CSSProperties }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 18, backgroundColor: dark ? C.darkRaised : "#fff", border: `1.5px solid ${dark ? C.darkLine : C.line}`, boxShadow: dark ? "0 24px 60px rgba(0,0,0,0.4)" : "0 24px 60px rgba(25,27,24,0.08)", padding: 26, overflow: "hidden", fontFamily: SANS, ...style }}>{children}</div>
);
