// Cena 6 (escura, 8 s): o relógio corre de 23:00 a 07:00 enquanto as seis trilhas contam entregas; de manhã o
// sino com o resumo; o ponto ember abre o claro.
import { Easing } from "remotion";
import { Badge, type Cue, countUp, DarkBg, DotWipe, Mono, Panel, Plane, pop, prog, Title, track, useT } from "../../kit";
import { C, SANS } from "../../theme";
import { COPY, LANES, UI } from "../copy";
import { secondsOf } from "../timeline";

const C0 = 0.6;
const C1 = 4.8;
const BELL = 5.0;
const WIPE = secondsOf("noite") - 0.95;
const TOTALS = [3, 4, 2, 1, 2, 2];

export const cues: Cue[] = [
  { t: 0.3, sfx: "note-1.wav", volume: 0.35 },
  ...LANES.map((_, i) => ({ t: 1.2 + i * 0.5, sfx: `note-${(i % 5) + 2}.wav`, volume: 0.28 })),
  { t: BELL, sfx: "ding.wav", volume: 0.65 },
  { t: BELL + 0.25, sfx: "receive.wav", volume: 0.45 },
  { t: WIPE + 0.05, sfx: "swell.wav", volume: 0.3 },
];

export const Noite = () => {
  const u = useT();
  const minutes = track(u, [[C0, 23 * 60], [C1, 31 * 60]], Easing.inOut(Easing.quad));
  const hh = Math.floor(minutes / 60) % 24;
  const mm = Math.floor(minutes % 60);
  const dawn = prog(u, C1 - 0.4, 1.2);
  const bell = u >= BELL ? Math.sin((u - BELL) * 22) * 18 * Math.exp(-(u - BELL) * 3) : 0;
  const nk = Math.min(1, pop(u, BELL + 0.1, 15));
  return (
    <DarkBg glow={0.4}>
      <div style={{ position: "absolute", inset: 0, opacity: dawn * 0.9, background: "radial-gradient(1400px 800px at 85% 110%, #5b3424 0%, rgba(18,19,16,0) 70%)" }} />
      <Plane u={u} keys={[[0, 1.05, 960, 540], [8, 1.0, 960, 540]]}>
        <Title copy={COPY.noite[0]} u={u} at={0.2} dark x={130} y={200} stagger={0.08} />
        <Mono size={120} color={C.onDark} style={{ position: "absolute", left: 130, top: 610, fontWeight: 600, letterSpacing: "-0.04em", opacity: prog(u, 0.4, 0.4) }}>{`${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`}</Mono>
        {LANES.map((lane, i) => (
          <Panel key={lane} u={u} at={0.4 + i * 0.08} x={1060 + (i % 2) * 380} y={330 + Math.floor(i / 2) * 200} w={360} h={176} dark pad={24} from="direita">
            <div style={{ fontFamily: SANS, fontSize: 20, fontWeight: 650, color: C.onDarkMuted }}>{lane}</div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 8 }}>
              <span style={{ fontFamily: SANS, fontSize: 64, fontWeight: 700, letterSpacing: "-0.05em", color: C.onDark }}>{countUp(u, 1.0 + i * 0.25, 5.2, TOTALS[i])}</span>
              <span style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: "#8fb07a", opacity: 0.4 + 0.6 * Math.abs(Math.sin(u * 4 + i)) }} />
            </div>
          </Panel>
        ))}
        {u >= BELL ? (
          <div style={{ position: "absolute", left: 1060, top: 160, width: 740, opacity: nk, translate: `0 ${(1 - nk) * -40}px` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "22px 26px", borderRadius: 16, backgroundColor: C.card, boxShadow: "0 30px 70px rgba(0,0,0,0.45)" }}>
              <svg width={34} height={36} viewBox="0 0 34 36" style={{ rotate: `${bell}deg`, transformOrigin: "50% 10%" }}><path d="M17 3 C 9 3, 7 10, 7 16 L 7 23 L 3 28 L 31 28 L 27 23 L 27 16 C 27 10, 25 3, 17 3 Z" fill={C.ember} /><circle cx={17} cy={31.5} r={3.5} fill={C.ember} /></svg>
              <span style={{ fontFamily: SANS, fontSize: 26, fontWeight: 650, color: C.ink, letterSpacing: "-0.02em" }}>{UI.noite.morning}</span>
              <Badge label="07:00" tone="muted" size={15} style={{ marginLeft: "auto" }} />
            </div>
          </div>
        ) : null}
      </Plane>
      <DotWipe u={u} at={WIPE} x={960} y={540} to={C.paper} />
    </DarkBg>
  );
};
