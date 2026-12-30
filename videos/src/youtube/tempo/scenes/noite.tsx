// Cena 5 (escura, 10 s): noite, 19:00 → 23:47. Sozinho: ainda respondendo e-mails, a contagem não acaba. Com o
// Adremai: jantar em casa; o Turno da noite assume as rotinas; "Boa noite.". Termina abrindo o claro.
import { Easing } from "remotion";
import { type Cue, DotWipe, LightBg, Plane, pop, prog, track, useT } from "../../kit";
import { C, MONO, SANS } from "../../theme";
import { UI } from "../copy";
import { secondsOf } from "../timeline";
import { HalfCard, hhmm, Split } from "../split";

const D = secondsOf("noite");
const N = UI.noite;
const WIPE = D - 0.95;

export const cues: Cue[] = [
  { t: 0.3, sfx: "note-1.wav", volume: 0.35 },
  { t: 1.2, sfx: "pop.wav", volume: 0.35 },
  { t: 4.4, sfx: "pop-low.wav", volume: 0.4 },
  ...N.routines.map((_, i) => ({ t: 5.2 + i * 0.9, sfx: `note-${3 + i}.wav`, volume: 0.3 })),
  { t: 8.0, sfx: "ding.wav", volume: 0.45 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.35 },
];

export const Noite = () => {
  const u = useT();
  const night = prog(u, 0, 1.2);
  const clock = hhmm(track(u, [[0.5, 19 * 60], [7.5, 23 * 60 + 47]], Easing.inOut(Easing.quad)));
  const left = (
    <>
      <div style={{ position: "absolute", left: 80, top: 200, fontFamily: MONO, fontSize: 130, fontWeight: 700, color: "#c9ccd6", letterSpacing: "-0.04em", opacity: prog(u, 0.5, 0.5) }}>{clock}</div>
      <HalfCard y={420} h={260} dark style={{ opacity: prog(u, 1.0, 0.5), boxShadow: "0 0 120px rgba(120,150,220,0.25)" }}>
        <div style={{ fontSize: 30, fontWeight: 700, color: C.onDark, letterSpacing: "-0.03em" }}>{N.still}</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginTop: 18 }}>
          <span style={{ fontFamily: SANS, fontSize: 90, fontWeight: 700, letterSpacing: "-0.05em", color: "#e0796a" }}>{Math.round(track(u, [[1, 19], [8, 14]]))}</span>
          <span style={{ fontSize: 22, color: "#8a8d96" }}>{N.left}</span>
        </div>
      </HalfCard>
    </>
  );
  const right = (
    <>
      <HalfCard y={200} h={200} style={{ opacity: prog(u, 1.2, 0.5), backgroundColor: "#3a2a20", border: "1.5px solid #5a3f2e", boxShadow: "0 0 140px rgba(228,153,121,0.3)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <svg width={90} height={90} viewBox="0 0 90 90"><circle cx={45} cy={50} r={32} fill="#f3e6d8" /><circle cx={45} cy={50} r={20} fill="#e4c3a5" /><path d="M10 20 L10 70 M80 20 L80 70" stroke="#f3e6d8" strokeWidth={5} strokeLinecap="round" /></svg>
          <div>
            <div style={{ fontFamily: MONO, fontSize: 22, color: "#e4b99c" }}>19:30</div>
            <div style={{ fontSize: 34, fontWeight: 700, color: "#fbefe4", letterSpacing: "-0.03em" }}>{N.dinner}</div>
          </div>
        </div>
      </HalfCard>
      <HalfCard y={430} h={300} dark style={{ opacity: prog(u, 4.4, 0.5) }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <svg width={40} height={40} viewBox="0 0 40 40"><circle cx={20} cy={20} r={15} fill="#e9e4d6" /><circle cx={28} cy={14} r={13} fill={C.darkRaised} /></svg>
          <span style={{ fontSize: 28, fontWeight: 700, color: C.onDark }}>{N.night}</span>
        </div>
        <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          {N.routines.map((r, i) => (
            <div key={r} style={{ display: "flex", alignItems: "center", gap: 12, opacity: prog(u, 5.2 + i * 0.9, 0.3) }}>
              <span style={{ width: 28, height: 28, borderRadius: 99, backgroundColor: "#3c4a31", border: "1.5px solid #7ea068", color: "#cfe3c2", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, scale: Math.min(1.1, pop(u, 5.2 + i * 0.9, 10)) }}>✓</span>
              <span style={{ fontSize: 22, color: C.onDark }}>{r}</span>
            </div>
          ))}
        </div>
      </HalfCard>
      <div style={{ position: "absolute", left: 80, top: 790, fontFamily: SANS, fontSize: 56, fontWeight: 700, letterSpacing: "-0.05em", color: "#fbefe4", opacity: prog(u, 8.0, 0.5) }}>{N.goodnight}</div>
    </>
  );
  return (
    <LightBg>
      <Plane u={u} keys={[[0, 1.0, 960, 540], [D, 1.05, 1040, 560]]}>
        <Split night={night} clock={clock} left={left} right={right} />
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </LightBg>
  );
};
