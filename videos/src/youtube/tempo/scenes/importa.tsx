// Cena 7 (13 s): "Tempo para o que importa." Quatro cartões entram um a um (falar com clientes, pensar o produto,
// jantar em casa, dormir bem); embaixo, a faixa escura mostra o Adremai cuidando da operação. Ponto ember fecha.
import type React from "react";
import { type Cue, DotWipe, LightBg, Mono, Plane, pop, prog, Title, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const AT = [1.4, 2.9, 4.4, 5.9];
const TICK0 = 7.0;
const WIPE = secondsOf("importa") - 0.95;
const ICONS: React.ReactNode[] = [
  <path key="a" d="M8 12 h40 a6 6 0 0 1 6 6 v20 a6 6 0 0 1 -6 6 h-22 l-10 9 v-9 h-8 a6 6 0 0 1 -6 -6 v-20 a6 6 0 0 1 6 -6 z" />,
  <path key="b" d="M30 8 a16 16 0 0 1 10 28 v8 h-20 v-8 a16 16 0 0 1 10 -28 z M22 50 h16" />,
  <path key="c" d="M30 14 a18 18 0 1 1 0 36 a18 18 0 1 1 0 -36 z M8 12 v40 M52 12 v40" />,
  <path key="d" d="M40 10 a22 22 0 1 0 12 30 a17 17 0 0 1 -12 -30 z" />,
];

export const cues: Cue[] = [
  { t: 0.3, sfx: "swell.wav", volume: 0.35 },
  ...AT.map((t, i) => ({ t, sfx: `note-${[2, 4, 6, 7][i]}.wav`, volume: 0.4 })),
  { t: TICK0, sfx: "pop-low.wav", volume: 0.35 },
  { t: WIPE + 0.05, sfx: "boom.wav", volume: 0.45 },
];

export const Importa = () => {
  const u = useT();
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.06, 960, 520], [16, 1.0, 960, 540]]}>
        <Title copy={COPY.importa[0]} u={u} at={0.3} align="center" x={0} y={110} />
        {UI.importa.things.map((t, i) => {
          const k = Math.min(1, pop(u, AT[i], 13));
          const float = Math.sin(u * 1.6 + i) * 6;
          return (
            <div key={t} style={{ position: "absolute", left: 300 + (i % 2) * 680, top: 330 + Math.floor(i / 2) * 250 + float, width: 640, height: 210, borderRadius: 24, backgroundColor: "#fff", border: `1.5px solid ${C.line}`, boxShadow: "0 30px 70px rgba(25,27,24,0.09)", display: "flex", alignItems: "center", gap: 30, padding: "0 40px", opacity: k, scale: 0.9 + 0.1 * k }}>
              <svg width={84} height={84} viewBox="0 0 60 60" style={{ flexShrink: 0 }}><g fill="none" stroke={C.ember} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">{ICONS[i]}</g></svg>
              <span style={{ fontFamily: SANS, fontSize: 44, fontWeight: 700, letterSpacing: "-0.045em", color: C.ink }}>{t}</span>
            </div>
          );
        })}
        <div style={{ position: "absolute", left: 300, top: 860, width: 1320, height: 90, borderRadius: 18, backgroundColor: C.ink, display: "flex", alignItems: "center", gap: 20, padding: "0 30px", opacity: prog(u, TICK0, 0.5), overflow: "hidden" }}>
          <span style={{ width: 12, height: 12, borderRadius: 99, backgroundColor: "#8fb07a", opacity: 0.5 + 0.5 * Math.abs(Math.sin(u * 4)) }} />
          <span style={{ fontFamily: SANS, fontSize: 22, fontWeight: 650, color: C.onDark, whiteSpace: "nowrap" }}>{UI.importa.running}</span>
          <div style={{ flex: 1, overflow: "hidden", whiteSpace: "nowrap" }}>
            <Mono size={19} color={C.onDarkMuted} style={{ display: "inline-block", translate: `${-(Math.max(0, u - TICK0) * 90) % 900}px 0` }}>{[...UI.tarde.log, ...UI.tarde.log].join("   ·   ")}</Mono>
          </div>
        </div>
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.dark} />
    </LightBg>
  );
};
