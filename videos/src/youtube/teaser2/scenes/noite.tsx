// Cena 6 (escura, 9 s): 23:41, um pedido rápido; o relógio corre; 07:00, a resposta: "Feito. Nova versão no ar.".
// "Você pede à noite. Está pronto de manhã." Termina abrindo o claro.
import { Easing } from "remotion";
import { OfficialSymbol } from "../../../editorial/marks";
import { type Cue, DarkBg, DotWipe, Mono, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, UI } from "../copy";
import { secondsOf } from "../timeline";

const ASK = 0.8;
const DONE = 4.8;
const WIPE = secondsOf("noite") - 0.95;

export const cues: Cue[] = [
  { t: ASK, sfx: "send.wav", volume: 0.45 },
  { t: 2.0, sfx: "note-1.wav", volume: 0.3 },
  { t: DONE, sfx: "receive.wav", volume: 0.5 },
  { t: DONE + 0.3, sfx: "ding.wav", volume: 0.45 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.3 },
];

export const Noite = () => {
  const u = useT();
  const m = track(u, [[1.8, 23 * 60 + 41], [DONE - 0.2, 31 * 60]], Easing.inOut(Easing.quad));
  const clock = `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
  const dawn = prog(u, DONE - 0.6, 1.2);
  const a = Math.min(1, pop(u, ASK, 13));
  const d = Math.min(1, pop(u, DONE, 13));
  return (
    <DarkBg glow={0.4}>
      <div style={{ position: "absolute", inset: 0, opacity: dawn * 0.9, background: "radial-gradient(1400px 800px at 85% 110%, #5b3424 0%, rgba(18,19,16,0) 70%)" }} />
      <Plane u={u} keys={[[0, 1.04, 960, 540], [9, 1.0, 960, 540]]}>
        <Mono size={120} color={C.onDark} style={{ position: "absolute", left: 1180, top: 150, fontWeight: 700, letterSpacing: "-0.04em", opacity: prog(u, 0.3, 0.4) }}>{u < 1.8 ? UI.noite.askTime : clock}</Mono>
        <div style={{ position: "absolute", left: 1000, top: 360, width: 760, display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ alignSelf: "flex-end", maxWidth: 560, padding: "16px 22px", borderRadius: "20px 20px 6px 20px", backgroundColor: "#3a2a22", border: "1.5px solid #5a3f2e", color: "#fbefe4", fontFamily: SANS, fontSize: 28, fontWeight: 560, opacity: a, translate: `0 ${(1 - a) * 24}px` }}>
            <Mono size={16} color="#e4b99c">{UI.noite.askTime}</Mono>
            <div>{UI.noite.ask}</div>
          </div>
          {u >= DONE ? (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 12, opacity: d, translate: `0 ${(1 - d) * 24}px` }}>
              <span style={{ width: 48, height: 48, borderRadius: 99, backgroundColor: "#121310", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}><OfficialSymbol width={62} /></span>
              <div style={{ padding: "16px 22px", borderRadius: "20px 20px 20px 6px", backgroundColor: C.card, color: C.ink, fontFamily: SANS, fontSize: 28, fontWeight: 600 }}>
                <Mono size={16} color={C.muted}>{UI.noite.doneTime}</Mono>
                <div>✓ {UI.noite.done}</div>
              </div>
            </div>
          ) : null}
        </div>
        <Title copy={COPY.noite[0]} u={u} at={0.4} dark x={130} y={330} stagger={0.07} />
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
