// Cena 6 (escura, 9 s): o relógio corre de 23:00 a 07:00 enquanto as rotinas acendem; de manhã o sino toca com
// o resumo. Termina com o ponto ember abrindo o claro.
import { Easing } from "remotion";
import { COPY, UI } from "../copy";
import { Badge, type Cue, DarkBg, DotWipe, Mono, Panel, pop, prog, Title, track, useT } from "../kit";
import { secondsOf } from "../timeline";
import { C, SANS } from "../theme";

const CLOCK0 = 0.9;
const CLOCK1 = 5.4;
const DONE = [2.0, 3.2, 4.4];
const BELL = 5.7;
const WIPE = secondsOf("noite") - 0.95;

export const cues: Cue[] = [
  { t: 0.3, sfx: "note-1.wav", volume: 0.35 },
  ...DONE.map((t, i) => ({ t, sfx: `note-${3 + i}.wav`, volume: 0.4 })),
  { t: BELL, sfx: "ding.wav", volume: 0.7 },
  { t: BELL + 0.25, sfx: "receive.wav", volume: 0.5 },
  { t: WIPE + 0.1, sfx: "swell.wav", volume: 0.3 },
];

const Moon = ({ u }: { u: number }) => {
  const sun = prog(u, CLOCK1 - 0.4, 0.8);
  return (
    <svg width={88} height={88} viewBox="0 0 88 88">
      <circle cx={44} cy={44} r={30} fill={sun > 0.5 ? "#f2c38f" : "#e9e4d6"} opacity={1} />
      <circle cx={44 + 18 + sun * 40} cy={34 - sun * 20} r={28} fill={C.dark} opacity={1 - sun} />
    </svg>
  );
};

export const Noite = () => {
  const u = useT();
  const minutes = track(u, [[CLOCK0, 23 * 60], [CLOCK1, 31 * 60]], Easing.inOut(Easing.quad));
  const hh = Math.floor(minutes / 60) % 24;
  const mm = Math.floor(minutes % 60);
  const dawn = prog(u, CLOCK1 - 0.3, 1.2);
  const bell = u >= BELL ? Math.sin((u - BELL) * 22) * 18 * Math.exp(-(u - BELL) * 3) : 0;
  const nk = Math.min(1, pop(u, BELL + 0.15, 15));
  return (
    <DarkBg glow={0.4}>
      <div style={{ position: "absolute", inset: 0, opacity: dawn * 0.9, background: "radial-gradient(1400px 800px at 85% 110%, #5b3424 0%, rgba(18,19,16,0) 70%)" }} />
      <Title copy={COPY.noite[0]} u={u} at={0.25} dark x={130} y={200} stagger={0.08} />
      <div style={{ position: "absolute", left: 130, top: 610, display: "flex", alignItems: "center", gap: 30, opacity: prog(u, 0.6, 0.5) }}>
        <Moon u={u} />
        <Mono size={124} color={C.onDark} style={{ fontWeight: 600, letterSpacing: "-0.04em" }}>{`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`}</Mono>
      </div>
      {UI.noite.routines.map((r, i) => {
        const on = u >= DONE[i];
        return (
          <Panel key={r} u={u} at={0.5 + i * 0.12} x={1080} y={330 + i * 168} w={700} h={140} dark pad={28} from="direita">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: "100%" }}>
              <div>
                <div style={{ fontFamily: SANS, fontSize: 28, fontWeight: 650, color: C.onDark, letterSpacing: "-0.03em" }}>{r}</div>
                <div style={{ fontFamily: SANS, fontSize: 19, color: on ? "#9fbf8a" : C.onDarkMuted, marginTop: 6 }}>{on ? UI.noite.routineDone[i] : UI.noite.running}</div>
              </div>
              <span style={{ width: 46, height: 46, borderRadius: 99, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${on ? "#7ea068" : C.darkLine}`, backgroundColor: on ? "#3c4a31" : "transparent", color: "#cfe3c2", fontSize: 22, scale: on ? Math.min(1.12, pop(u, DONE[i], 9)) : 1 }}>
                {on ? "✓" : <span style={{ width: 14, height: 14, borderRadius: 99, border: `2.5px solid ${C.onDarkMuted}`, borderTopColor: C.copper, rotate: `${u * 540}deg` }} />}
              </span>
            </div>
          </Panel>
        );
      })}
      {u >= BELL ? (
        <div style={{ position: "absolute", left: 1080, top: 150, width: 700, opacity: nk, translate: `0 ${(1 - nk) * -40}px` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "22px 26px", borderRadius: 16, backgroundColor: C.card, boxShadow: "0 30px 70px rgba(0,0,0,0.45)" }}>
            <span style={{ fontSize: 34, rotate: `${bell}deg`, transformOrigin: "50% 10%", display: "inline-block" }}><svg width={34} height={36} viewBox="0 0 34 36"><path d="M17 3 C 9 3, 7 10, 7 16 L 7 23 L 3 28 L 31 28 L 27 23 L 27 16 C 27 10, 25 3, 17 3 Z" fill={C.ember} /><circle cx={17} cy={31.5} r={3.5} fill={C.ember} /></svg></span>
            <span style={{ fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em" }}>{UI.noite.morning}</span>
            <Badge label="07:00" tone="muted" size={15} style={{ marginLeft: "auto" }} />
          </div>
        </div>
      ) : null}
      <DotWipe u={u} at={WIPE} x={1430} y={200} to={C.paper} />
    </DarkBg>
  );
};
